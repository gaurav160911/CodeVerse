use codeverse_core::{
    git::LocalGit,
    semantic::{api_diff, development_runtime},
    Repository,
};
use std::{path::PathBuf, sync::atomic::AtomicBool};
fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let result = (|| {
        if args.is_empty() || args.len() % 2 == 0 {
            return Err("Usage: codeverse-semantic <directory> [--runtime trusted-runtime-directory] [--baseline FULL_REVIEWED_COMMIT_ID]".into());
        }
        let mut runtime = development_runtime();
        let mut baseline = None;
        let mut seen = std::collections::BTreeSet::new();
        for pair in args[1..].chunks(2) {
            if !seen.insert(pair[0].clone()) {
                return Err("Duplicate semantic option".into());
            }
            match pair[0].to_str() {
                Some("--runtime") => runtime = PathBuf::from(&pair[1]),
                Some("--baseline") => baseline = pair[1].to_str().map(str::to_owned),
                _ => return Err("Unknown semantic option".into()),
            }
        }
        let cancel = AtomicBool::new(false);
        if let Some(commit) = baseline {
            if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("Pass a full reviewed commit ID".into());
            }
            let git = LocalGit::open(&args[0], &cancel)?;
            let candidate = git.inspect(&commit, &cancel)?;
            let review = git.compare(&candidate, &cancel, |_| {})?;
            let before = review.baseline.repository.semantics(&runtime, &cancel)?;
            let current = review.current.semantics(&runtime, &cancel)?;
            let status = if before["status"] == "complete"
                && current["status"] == "complete"
                && review.warnings.is_empty()
            {
                "complete"
            } else {
                "incomplete"
            };
            Ok(
                serde_json::json!({"schemaVersion":1,"status":status,"baselineCommit":candidate.commit,"apiDiff":api_diff(&before,&current),"current":current,"baseline":before,"reviewWarnings":review.warnings.len()}),
            )
        } else {
            Repository::scan(&args[0])?.semantics(&runtime, &cancel)
        }
    })();
    match result {
        Ok(report) => {
            println!("{}", serde_json::to_string_pretty(&report).unwrap());
            if report["status"] != "complete" {
                std::process::exit(2);
            }
        }
        Err(error) => {
            println!(
                "{}",
                serde_json::json!({"schemaVersion":1,"status":"unavailable","error":error})
            );
            std::process::exit(2);
        }
    }
}
