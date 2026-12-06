use codeverse_core::{
    audit::{self, Options},
    git::LocalGit,
    semantic::development_runtime,
    Language, Repository,
};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::atomic::AtomicBool};
fn run() -> Result<(Value, String), String> {
    let mut args = std::env::args().skip(1);
    let root=args.next().ok_or("Usage: codeverse-audit <directory> (--baseline FULL_REVIEWED_COMMIT_ID | --current) [--file-only] [--value-only] [--languages js,ts,py,rs] [--config relative.json] [--runtime trusted-directory] [--format json|md]")?;
    let mut baseline = None;
    let mut current = false;
    let mut file_only = false;
    let mut include_type_only = true;
    let mut languages = vec![];
    let mut config = "codeverse.rules.json".to_string();
    let mut runtime = development_runtime();
    let mut format = "json".to_string();
    let mut seen = std::collections::BTreeSet::new();
    while let Some(flag) = args.next() {
        if !seen.insert(flag.clone()) {
            return Err("Duplicate audit option".into());
        }
        match flag.as_str() {
            "--current" => current = true,
            "--file-only" => file_only = true,
            "--value-only" => include_type_only = false,
            "--languages" => {
                languages = Language::parse_codes(&args.next().ok_or("Expected language list")?)?
            }
            "--baseline" => baseline = Some(args.next().ok_or("Expected baseline commit")?),
            "--config" => config = args.next().ok_or("Expected policy path")?,
            "--runtime" => {
                runtime = PathBuf::from(args.next().ok_or("Expected trusted runtime directory")?)
            }
            "--format" => format = args.next().ok_or("Expected report format")?,
            _ => return Err("Unknown audit option".into()),
        }
    }
    if !matches!(format.as_str(), "json" | "md") || current == baseline.is_some() {
        return Err(
            "Choose exactly one reviewed baseline or --current; format must be json or md".into(),
        );
    }
    if let Some(commit) = &baseline {
        if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Inspect a baseline and pass its full reviewed commit ID".into());
        }
    }
    let cancel = AtomicBool::new(false);
    let options = Options {
        config: &config,
        runtime: if file_only { None } else { Some(&runtime) },
        include_type_only,
    };
    let report = if let Some(commit) = baseline {
        let git = LocalGit::open(&root, &cancel)?;
        let candidate = git.inspect(&commit, &cancel)?;
        let review = git.compare_scoped(&candidate, &languages, &cancel, |_| {})?;
        audit::evaluate_review(&review, options, &cancel)?
    } else {
        audit::evaluate(
            None,
            &Repository::scan_scoped(root, &languages, &cancel, |_| {})?,
            None,
            &json!({"paths":[],"totalPaths":0,"truncated":false}),
            0,
            options,
            &cancel,
        )?
    };
    audit::validate_report_size(&report)?;
    Ok((report, format))
}
fn main() {
    match run() {
        Ok((report, format)) => {
            if format == "md" {
                print!("{}", audit::markdown(&report));
            } else {
                println!("{}", serde_json::to_string_pretty(&report).unwrap());
            }
            std::process::exit(report["exitCode"].as_i64().unwrap_or(2) as i32);
        }
        Err(error) => {
            println!(
                "{}",
                json!({"schemaVersion":1,"status":"invalid","error":error,"exitCode":2})
            );
            std::process::exit(2);
        }
    }
}
