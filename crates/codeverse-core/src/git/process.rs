use crate::checkpoint;
use std::{
    io::{Read, Write},
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

fn capture(mut reader: impl Read, cap: usize, overflow: &AtomicBool) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    reader
        .by_ref()
        .take(cap as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > cap {
        overflow.store(true, Ordering::Relaxed);
        return Err("Local process output exceeds the analysis budget".into());
    }
    Ok(bytes)
}

/// Fixed Git builtins only. Drain both pipes concurrently, bound output and wall time,
/// and kill on cancellation. No shell, pager, filters, hooks or network commands.
pub(super) fn run(
    command: Command,
    input: Vec<u8>,
    cap: usize,
    cancel: &AtomicBool,
) -> Result<Vec<u8>, String> {
    run_as(command, input, cap, cancel, "Git")
}

pub(crate) fn run_as(
    mut command: Command,
    input: Vec<u8>,
    cap: usize,
    cancel: &AtomicBool,
    label: &str,
) -> Result<Vec<u8>, String> {
    checkpoint(cancel)?;
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("Cannot start installed {label}: {e}"))?;
    let stdout = child.stdout.take().ok_or("Process stdout unavailable")?;
    let stderr = child.stderr.take().ok_or("Process stderr unavailable")?;
    let mut stdin = child.stdin.take().ok_or("Process stdin unavailable")?;
    let overflow = AtomicBool::new(false);
    thread::scope(|scope| {
        let output = scope.spawn(|| capture(stdout, cap, &overflow));
        let errors = scope.spawn(|| capture(stderr, 65_536, &overflow));
        let writer = scope.spawn(move || stdin.write_all(&input));
        let start = Instant::now();
        let status = loop {
            if cancel.load(Ordering::Relaxed)
                || overflow.load(Ordering::Relaxed)
                || start.elapsed() > Duration::from_secs(20)
            {
                let _ = child.kill();
                let _ = child.wait();
                break Err(if cancel.load(Ordering::Relaxed) {
                    "Scan cancelled"
                } else {
                    "Local process exceeded its time/output budget"
                }
                .to_string());
            }
            match child.try_wait() {
                Ok(Some(status)) => break Ok(status),
                Ok(None) => thread::sleep(Duration::from_millis(10)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err(error.to_string());
                }
            }
        };
        let output = output.join().map_err(|_| "Git reader failed")?;
        let errors = errors.join().map_err(|_| "Git error reader failed")?;
        let writer = writer.join().map_err(|_| "Git writer failed")?;
        let status = status?;
        let output = output?;
        let errors = errors?;
        if !status.success() {
            return Err(format!(
                "{label} could not complete the local operation: {}",
                String::from_utf8_lossy(&errors).trim()
            ));
        }
        writer.map_err(|e| format!("Cannot send Git object request: {e}"))?;
        checkpoint(cancel)?;
        Ok(output)
    })
}
