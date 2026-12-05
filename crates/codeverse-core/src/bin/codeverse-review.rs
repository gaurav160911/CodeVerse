use codeverse_core::git::LocalGit;
use std::sync::atomic::AtomicBool;

fn run() -> Result<String, String> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.len() != 3 || !matches!(args[1].as_str(), "--inspect" | "--commit") {
        return Err("Usage: codeverse-review <directory> --inspect <local-ref> | --commit <reviewed-full-commit-id>".into());
    }
    let cancel = AtomicBool::new(false);
    let git = LocalGit::open(&args[0], &cancel)?;
    if args[1] == "--commit"
        && (!matches!(args[2].len(), 40 | 64) || !args[2].bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err(
            "Use --inspect first, then pass the reviewed full commit ID to --commit".into(),
        );
    }
    let candidate = git.inspect(&args[2], &cancel)?;
    if args[1] == "--inspect" {
        return serde_json::to_string_pretty(&candidate).map_err(|e| e.to_string());
    }
    let review = git.compare(&candidate, &cancel, |_| {})?;
    serde_json::to_string_pretty(&review.graph("headless-review".into())).map_err(|e| e.to_string())
}
fn main() {
    match run() {
        Ok(json) => println!("{json}"),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    }
}
