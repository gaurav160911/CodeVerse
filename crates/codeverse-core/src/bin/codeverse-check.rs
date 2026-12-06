use codeverse_core::{
    git::LocalGit,
    guardian::{GuardianReport, Ruleset},
    Language, Repository,
};
use std::sync::atomic::AtomicBool;

struct Options {
    root: String,
    config: String,
    languages: Vec<Language>,
    baseline: Option<String>,
    format: String,
}
fn options() -> Result<Options, String> {
    let mut args = std::env::args().skip(1);
    let root=args.next().ok_or("Usage: codeverse-check <directory> [--config relative.json] [--languages js,ts,py,rs] [--baseline FULL_REVIEWED_COMMIT_ID] [--format json|md]")?;
    let mut value = Options {
        root,
        config: "codeverse.rules.json".into(),
        baseline: None,
        languages: vec![],
        format: "json".into(),
    };
    while let Some(flag) = args.next() {
        let argument = args.next().ok_or("Expected a value after a check option")?;
        match flag.as_str() {
            "--config" => value.config = argument,
            "--languages" if value.languages.is_empty() => {
                value.languages = Language::parse_codes(&argument)?
            }
            "--baseline" => value.baseline = Some(argument),
            "--format" if matches!(argument.as_str(), "json" | "md") => value.format = argument,
            _ => return Err("Unknown check option or unsupported format".into()),
        }
    }
    if let Some(commit) = &value.baseline {
        if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Inspect the baseline with codeverse-review first, then pass its full reviewed commit ID".into());
        }
    }
    Ok(value)
}
fn check(options: &Options) -> Result<GuardianReport, String> {
    let cancel = AtomicBool::new(false);
    let rules = Ruleset::read(&options.root, &options.config)?;
    if let Some(commit) = &options.baseline {
        let git = LocalGit::open(&options.root, &cancel)?;
        let candidate = git.inspect(commit, &cancel)?;
        let review = git.compare_scoped(&candidate, &options.languages, &cancel, |_| {})?;
        let mut report = rules.evaluate(
            &review.current.graph,
            Some(&review.baseline.repository.graph),
            &cancel,
        )?;
        report.baseline_commit = Some(candidate.commit);
        if !review.warnings.is_empty() {
            report.coverage.scan_warnings += review.warnings.len();
            if report.status == "passed" {
                report.status = "incomplete".into();
            }
        }
        Ok(report)
    } else {
        rules.evaluate(
            &Repository::scan_scoped(&options.root, &options.languages, &cancel, |_| {})?.graph,
            None,
            &cancel,
        )
    }
}
fn main() {
    let result = options().and_then(|options| check(&options).map(|report| (options, report)));
    match result {
        Ok((options, report)) => {
            if options.format == "md" {
                print!("{}", report.markdown());
            } else {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&report).expect("Serializable report")
                );
            }
            std::process::exit(report.exit_code());
        }
        Err(error) => {
            println!(
                "{}",
                serde_json::json!({"schemaVersion":1,"report":"CodeVerse Architecture Guardian","status":"invalid","error":error})
            );
            std::process::exit(2);
        }
    }
}
