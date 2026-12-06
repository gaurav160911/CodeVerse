//! Offline compiler worker, fed only bounded manifest-authorized source/config data.
use crate::{checkpoint, content_hash, git::process::run_as, read_bounded, Repository};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::AtomicBool,
};

pub fn development_runtime() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../semantic-runtime")
}

fn verify_runtime(runtime: &Path, cancel: &AtomicBool) -> Result<&'static str, String> {
    use sha2::{Digest, Sha256};
    const UNAVAILABLE: &str = "Offline compiler resources are missing or unreadable. Use a complete CodeVerse package or regenerate the development runtime.";
    const MIB: u64 = 1_048_576;
    // Official Node executables differ considerably by platform and architecture.
    const MAX_EXECUTABLE_BYTES: u64 = 256 * MIB;
    const MAX_OTHER_RESOURCE_BYTES: u64 = 16 * MIB;
    const MAX_RUNTIME_BYTES: u64 = 320 * MIB;
    let manifest = read_bounded(&runtime.join("runtime.json")).map_err(|_| UNAVAILABLE)?;
    let metadata: Value =
        serde_json::from_str(&manifest).map_err(|_| "Invalid compiler runtime manifest")?;
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        os => os,
    };
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "ia32",
        arch => arch,
    };
    let executable = if cfg!(windows) { "node.exe" } else { "node" };
    if metadata["schemaVersion"] != 2
        || metadata["typescript"] != "5.9.3"
        || metadata["node"] != "25.8.1"
        || metadata["architecture"] != arch
        || metadata["platform"] != platform
        || metadata["runtime"] != executable
    {
        return Err("Unsupported offline compiler runtime version or platform".into());
    }
    let hashes = metadata["hashes"]
        .as_object()
        .ok_or("Missing compiler integrity manifest")?;
    for name in [
        executable,
        "worker.cjs",
        "typescript.cjs",
        "lib/lib.d.ts",
        "NODE-LICENSE.txt",
        "TYPESCRIPT-LICENSE.txt",
    ] {
        if !hashes.contains_key(name) {
            return Err("Incomplete compiler integrity manifest".into());
        }
    }
    if hashes.len() > 180 {
        return Err("Compiler resource count exceeds its budget".into());
    }
    let mut runtime_bytes = 0;
    let mut buffer = [0u8; 64 * 1024];
    for (name, expected) in hashes {
        checkpoint(cancel)?;
        let valid_library = name.strip_prefix("lib/").is_some_and(|file| {
            file.starts_with("lib")
                && file.ends_with(".d.ts")
                && file
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_'))
        });
        if !valid_library
            && ![
                executable,
                "worker.cjs",
                "typescript.cjs",
                "NODE-LICENSE.txt",
                "TYPESCRIPT-LICENSE.txt",
            ]
            .contains(&name.as_str())
        {
            return Err("Invalid compiler resource path".into());
        }
        let path = runtime.join(name);
        let canonical = path.canonicalize().map_err(|_| UNAVAILABLE)?;
        if !canonical.starts_with(runtime) {
            return Err("Compiler resource escaped the runtime directory".into());
        }
        let limit = if name == executable {
            MAX_EXECUTABLE_BYTES
        } else {
            MAX_OTHER_RESOURCE_BYTES
        };
        let size = fs::metadata(&canonical)
            .map_err(|_| UNAVAILABLE)
            .and_then(|metadata| {
                if metadata.is_file() && metadata.len() <= limit {
                    Ok(metadata.len())
                } else {
                    Err("Compiler resource has an invalid type or exceeds its size budget")
                }
            })?;
        if runtime_bytes + size > MAX_RUNTIME_BYTES {
            return Err("Compiler runtime exceeds its aggregate size budget".into());
        }
        let mut file = File::open(&canonical).map_err(|_| UNAVAILABLE)?;
        let mut digest = Sha256::new();
        let mut read = 0;
        loop {
            let count = file.read(&mut buffer).map_err(|_| UNAVAILABLE)?;
            if count == 0 {
                break;
            }
            read += count as u64;
            runtime_bytes += count as u64;
            if read > limit || runtime_bytes > MAX_RUNTIME_BYTES {
                return Err("Compiler resource grew beyond its size budget".into());
            }
            checkpoint(cancel)?;
            digest.update(&buffer[..count]);
        }
        let fingerprint = digest
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        if expected.as_str() != Some(&fingerprint) {
            return Err("Offline compiler resource failed its integrity check".into());
        }
    }
    Ok(executable)
}

impl Repository {
    pub fn semantic_input(&self, cancel: &AtomicBool) -> Result<Value, String> {
        let mut files = Vec::new();
        let mut configs = BTreeMap::new();
        let mut pending = BTreeSet::new();
        for file in &self.graph.files {
            checkpoint(cancel)?;
            if !crate::adapters::Language::for_path(Path::new(&file.id))
                .is_some_and(crate::adapters::Language::has_compiler)
            {
                continue;
            }
            let preview = self.preview_checked(&file.id)?;
            if preview.changed_since_scan {
                return Err(
                    "Source changed since scanning; rescan before semantic analysis".into(),
                );
            }
            files.push(json!({"id":file.id,"content":preview.content}));
            let mut parent = Path::new(&file.id).parent();
            while let Some(dir) = parent {
                for name in ["tsconfig.json", "jsconfig.json"] {
                    let relative = dir.join(name);
                    if self.root.join(&relative).is_file() {
                        pending.insert(relative);
                    }
                }
                parent = dir.parent();
            }
        }
        while let Some(relative) = pending.pop_first() {
            checkpoint(cancel)?;
            let full = self.root.join(&relative);
            let canonical = full.canonicalize().map_err(|e| e.to_string())?;
            if !canonical.starts_with(&self.root)
                || fs::symlink_metadata(&full)
                    .map_err(|e| e.to_string())?
                    .file_type()
                    .is_symlink()
            {
                return Err("Semantic config leaves the selected repository".into());
            }
            let id = canonical
                .strip_prefix(&self.root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if configs.contains_key(&id) {
                continue;
            }
            if configs.len() >= 128 {
                return Err("Semantic config manifest limit reached".into());
            }
            if fs::metadata(&canonical).map_err(|e| e.to_string())?.len() > 65536 {
                return Err("Semantic config exceeds 64 KiB".into());
            }
            let text = read_bounded(&canonical)?;
            if text.len() > 65536 {
                return Err("Semantic config exceeds 64 KiB".into());
            }
            if let Ok(config) = json5::from_str::<Value>(&text) {
                let extends = config.get("extends");
                let bases: Vec<&str> = match extends {
                    Some(Value::String(s)) => vec![s],
                    Some(Value::Array(values)) => values.iter().filter_map(Value::as_str).collect(),
                    _ => vec![],
                };
                for base in bases {
                    if base.starts_with('.') && !base.contains(['\\', ':']) {
                        let mut target = relative.parent().unwrap_or(Path::new("")).join(base);
                        if !self.root.join(&target).is_file() {
                            target = target.with_extension("json");
                        }
                        if self.root.join(&target).is_file() {
                            pending.insert(target);
                        }
                    }
                }
            }
            configs.insert(id, text);
        }
        Ok(
            json!({"schemaVersion":1,"snapshotId":self.graph.snapshot_id,"files":files,"configs":configs}),
        )
    }

    pub fn semantics(&self, runtime: &Path, cancel: &AtomicBool) -> Result<Value, String> {
        let input = self.semantic_input(cancel)?;
        let runtime = runtime.canonicalize().map_err(|_| {
            "Offline compiler resources are unavailable. File analysis remains available."
        })?;
        let executable = verify_runtime(&runtime, cancel)?;
        // Node's module loader does not accept Windows verbatim path prefixes.
        let display = runtime.to_string_lossy();
        let loader_runtime = match display.strip_prefix(r"\\?\UNC\") {
            Some(unc) => PathBuf::from(format!(r"\\{unc}")),
            None => PathBuf::from(display.strip_prefix(r"\\?\").unwrap_or(&display)),
        };
        let mut command = Command::new(runtime.join(executable));
        for (name, _) in std::env::vars_os() {
            if name
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("NODE_")
            {
                command.env_remove(name);
            }
        }
        command
            .current_dir(&runtime)
            .arg("--permission")
            .arg(format!("--allow-fs-read={}", loader_runtime.display()))
            .arg("--max-old-space-size=256")
            .arg(loader_runtime.join("worker.cjs"));
        let bytes = run_as(
            command,
            serde_json::to_vec(&input).map_err(|e| e.to_string())?,
            8 * 1024 * 1024,
            cancel,
            "semantic worker",
        )?;
        let mut result: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        if result["schemaVersion"] != 1
            || result["snapshotId"] != self.graph.snapshot_id
            || result["engine"]["version"] != "5.9.3"
        {
            return Err("Invalid semantic worker response".into());
        }
        let ids: BTreeSet<_> = input["files"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|file| file["id"].as_str())
            .collect();
        for (key, cap) in [
            ("symbols", 10000),
            ("relations", 50000),
            ("modules", 50000),
            ("exports", 10000),
            ("diagnostics", 200),
        ] {
            let rows = result[key]
                .as_array()
                .ok_or("Invalid semantic result collection")?;
            if rows.len() > cap {
                return Err("Semantic result budget exceeded".into());
            }
            for row in rows {
                if let Some(file) = row["file"].as_str() {
                    if !ids.contains(file) {
                        return Err("Semantic evidence leaves approved manifest".into());
                    }
                }
            }
        }
        result["sourceWarnings"] = json!(self.graph.warnings.len());
        result["languageCoverage"] = json!(self.graph.languages);
        result["filesOutsideCompilerScope"] = json!(self
            .graph
            .files
            .iter()
            .filter(
                |file| !crate::adapters::Language::for_path(Path::new(&file.id))
                    .is_some_and(crate::adapters::Language::has_compiler)
            )
            .count());
        if !self.graph.warnings.is_empty() {
            result["status"] = json!("incomplete");
        }
        result["inputFingerprint"] = json!(content_hash(
            &serde_json::to_string(&input).map_err(|e| e.to_string())?
        ));
        checkpoint(cancel)?;
        Ok(result)
    }
}

/// Public export/signature candidates, with each snapshot's own evidence.
pub fn api_diff(before: &Value, after: &Value) -> Value {
    let index = |report: &Value| -> BTreeMap<(String, String), Value> {
        report["exports"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|row| {
                Some((
                    (
                        row["exportFile"].as_str()?.into(),
                        row["name"].as_str()?.into(),
                    ),
                    row.clone(),
                ))
            })
            .collect()
    };
    let old = index(before);
    let new = index(after);
    let keys: BTreeSet<_> = old.keys().chain(new.keys()).cloned().collect();
    let mut changes = Vec::new();
    let mut total = 0;
    for key in keys {
        let a = old.get(&key);
        let b = new.get(&key);
        let kind = match (a, b) {
            (None, Some(_)) => Some("added"),
            (Some(_), None) => Some("removed"),
            (Some(a), Some(b)) if a["signature"] != b["signature"] => Some("signature-changed"),
            _ => None,
        };
        if let Some(kind) = kind {
            total += 1;
            if changes.len() < 250 {
                changes.push(json!({"kind":kind,"file":key.0,"name":key.1,"before":a,"after":b,"compatibility":"candidate-review"}));
            }
        }
    }
    json!({"schemaVersion":1,"baselineSnapshotId":before["snapshotId"],"currentSnapshotId":after["snapshotId"],"baselineStatus":before["status"],"currentStatus":after["status"],"totalChanges":total,"truncated":total>changes.len(),"changes":changes})
}
