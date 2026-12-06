use codeverse_core::{
    audit::{self, Options},
    Repository,
};
use serde_json::{json, Value};
use std::{fs, path::Path, process::Command, sync::atomic::AtomicBool};
fn write(root: &Path, file: &str, text: &str) {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}
const POLICY: &str = r#"{"schemaVersion":1,"rules":[{"id":"boundary","kind":"forbid-dependency","from":["src/*"],"to":["src/target.ts"]}]}"#;
#[test]
fn actual_git_baseline_cli_keeps_index_and_worktree_unchanged() {
    let dir = repo(
        &[("src/target.ts", "export {};"), ("src/a.ts", "export {};")],
        POLICY,
    );
    let git = |args: &[&str]| {
        let out = Command::new("git")
            .args([
                "-c",
                "user.name=CodeVerse Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "-c",
                "commit.gpgSign=false",
                "-c",
                "core.hooksPath=/nonexistent-codeverse-hooks",
            ])
            .args(args)
            .current_dir(dir.path())
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    };
    git(&["init", "-q"]);
    git(&["add", "."]);
    git(&["commit", "-qm", "baseline"]);
    let commit = git(&["rev-parse", "HEAD"]);
    write(dir.path(), "src/a.ts", "import './target';");
    let status = git(&["status", "--porcelain"]);
    let index = git(&["write-tree"]);
    let out = Command::new(env!("CARGO_BIN_EXE_codeverse-audit"))
        .arg(dir.path())
        .args(["--baseline", &commit, "--file-only"])
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(1));
    let report: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(report["baselineCommit"], commit);
    assert_eq!(report["policy"]["changed"], false);
    assert_eq!(report["changes"]["totalAddedDependencies"], 1);
    assert_eq!(git(&["write-tree"]), index);
    assert_eq!(git(&["status", "--porcelain"]), status);
    assert_eq!(
        fs::read_to_string(dir.path().join("src/a.ts")).unwrap(),
        "import './target';"
    );
}
fn repo(files: &[(&str, &str)], policy: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (file, text) in files {
        write(dir.path(), file, text);
    }
    write(dir.path(), "codeverse.rules.json", policy);
    dir
}
fn evaluate(a: &Path, b: &Path) -> Value {
    audit::evaluate(
        Some(&Repository::scan(a).unwrap()),
        &Repository::scan(b).unwrap(),
        Some("0123456789012345678901234567890123456789"),
        &json!({"paths":[]}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: None,
            include_type_only: true,
        },
        &AtomicBool::new(false),
    )
    .unwrap()
}
#[test]
fn finding_deltas_preserve_existing_new_and_resolved_source_snapshots() {
    let old = repo(
        &[
            ("src/target.ts", "export const t=1;"),
            ("src/old.ts", "import './target';"),
            ("src/stable.ts", "import './target';"),
        ],
        POLICY,
    );
    let new = repo(
        &[
            ("src/target.ts", "export const t=1;"),
            ("src/old.ts", "export {};"),
            ("src/stable.ts", "\nimport './target';"),
            ("src/new.ts", "import './target';"),
        ],
        POLICY,
    );
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["status"], "failed");
    assert_eq!(r["exitCode"], 1);
    let findings = r["findings"].as_array().unwrap();
    assert!(findings
        .iter()
        .any(|f| f["state"] == "existing" && f["finding"]["file"] == "src/stable.ts"));
    assert!(findings
        .iter()
        .any(|f| f["state"] == "resolved" && f["snapshot"] == "baseline"));
    assert!(findings
        .iter()
        .any(|f| f["state"] == "new" && f["finding"]["file"] == "src/new.ts"));
    assert_eq!(r, evaluate(old.path(), new.path()));
    assert!(!r
        .to_string()
        .contains(&new.path().to_string_lossy().to_string()));
}
#[test]
fn weakened_policy_cannot_hide_reviewed_rules_and_acknowledgement_changes_need_review() {
    let old = repo(
        &[("src/target.ts", "export {};"), ("src/a.ts", "export {};")],
        POLICY,
    );
    let new = repo(
        &[
            ("src/target.ts", "export {};"),
            ("src/a.ts", "import './target';"),
        ],
        r#"{"schemaVersion":1,"rules":[{"id":"cycles","kind":"no-cycles"}]}"#,
    );
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["policy"]["changed"], true);
    assert_eq!(r["status"], "failed");
    assert!(r["findings"]
        .as_array()
        .unwrap()
        .iter()
        .any(|f| f["state"] == "review-policy"));
    write(new.path(), "src/a.ts", "export {};");
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["status"], "incomplete");
    assert_eq!(r["exitCode"], 2);
    let mut policy: Value = serde_json::from_str(POLICY).unwrap();
    policy["allowUnresolved"] = json!(["**/*.css"]);
    write(new.path(), "codeverse.rules.json", &policy.to_string());
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["policy"]["changed"], true);
    assert_eq!(r["status"], "incomplete");
    assert_ne!(
        r["policy"]["currentAcknowledgements"],
        r["policy"]["baselineAcknowledgements"]
    );
}

#[test]
fn oversized_dependency_scope_fails_before_attempting_audit() {
    let dir = repo(&[("a.ts", "import './b';"), ("b.ts", "export {};")], POLICY);
    let mut repo = Repository::scan(dir.path()).unwrap();
    let edge = repo.graph.dependencies[0].clone();
    repo.graph.dependencies = vec![edge; 100001];
    assert!(audit::evaluate(
        None,
        &repo,
        None,
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: None,
            include_type_only: true
        },
        &AtomicBool::new(false)
    )
    .unwrap_err()
    .contains("100,000"));
}
#[test]
fn deletion_and_modified_caller_keep_baseline_import_proof_and_test_candidates() {
    let policy = r#"{"schemaVersion":1,"rules":[{"id":"cycles","kind":"no-cycles"}]}"#;
    let old = repo(
        &[
            ("src/deleted.ts", "export const value=1;"),
            ("src/caller.ts", "import './deleted';"),
            ("tests/caller.test.ts", "import '../src/caller';"),
        ],
        policy,
    );
    let new = repo(
        &[
            ("src/caller.ts", "export {};"),
            ("tests/caller.test.ts", "import '../src/caller';"),
        ],
        policy,
    );
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["status"], "passed");
    let rows = r["impact"]["deleted"]["rows"].as_array().unwrap();
    assert!(rows
        .iter()
        .any(|f| f["file"] == "src/caller.ts" && f["path"][0]["line"] == 1));
    assert!(r["testCandidates"]
        .as_array()
        .unwrap()
        .iter()
        .any(|f| f["file"] == "tests/caller.test.ts" && f["executed"] == false));
    assert_eq!(r["testsExecuted"], false);
}
#[test]
fn config_only_retargeting_seeds_impact_and_partial_coverage_never_passes() {
    let old = repo(
        &[
            ("src/a.ts", "import value from '@/value';"),
            ("src/one.ts", "export default 1;"),
            ("src/two.ts", "export default 2;"),
            ("tests/a.test.ts", "import '../src/a';"),
        ],
        POLICY,
    );
    write(
        old.path(),
        "tsconfig.json",
        r#"{"compilerOptions":{"paths":{"@/value":["src/one.ts"]}}}"#,
    );
    let new = repo(
        &[
            ("src/a.ts", "import value from '@/value';"),
            ("src/one.ts", "export default 1;"),
            ("src/two.ts", "export default 2;"),
            ("tests/a.test.ts", "import '../src/a';"),
        ],
        POLICY,
    );
    write(
        new.path(),
        "tsconfig.json",
        r#"{"compilerOptions":{"paths":{"@/value":["src/two.ts"]}}}"#,
    );
    let r = evaluate(old.path(), new.path());
    assert_eq!(r["changes"]["totalFiles"], 0);
    assert_eq!(r["changes"]["totalAddedDependencies"], 1);
    assert_eq!(r["impact"]["current"]["totalAffected"], 1);
    write(new.path(), "src/a.ts", "import './missing';");
    assert_eq!(evaluate(old.path(), new.path())["status"], "incomplete");
}
#[test]
fn missing_requested_compiler_is_incomplete_while_explicit_file_scope_is_preserved() {
    let dir = repo(&[("a.ts", "export const value=1;")], POLICY);
    let repo = Repository::scan(dir.path()).unwrap();
    let r = audit::evaluate(
        None,
        &repo,
        None,
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: Some(Path::new("missing-codeverse-runtime")),
            include_type_only: true,
        },
        &AtomicBool::new(false),
    )
    .unwrap();
    assert_eq!(r["status"], "incomplete");
    assert_eq!(r["semantic"]["status"], "unavailable");
    assert!(audit::evaluate(
        None,
        &repo,
        None,
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: None,
            include_type_only: true
        },
        &AtomicBool::new(true)
    )
    .unwrap_err()
    .contains("cancelled"));
}

#[test]
fn error_precedence_is_preserved_when_retained_findings_are_all_advisories() {
    let policy = r#"{"schemaVersion":1,"rules":[{"id":"warnings","kind":"max-fanout","from":["src/*"],"max":0,"severity":"warning"},{"id":"error","kind":"forbid-dependency","from":["src/f0000.ts"],"to":["src/target.ts"]}]}"#;
    let dir = repo(&[("src/target.ts", "export {};")], policy);
    for i in 0..1001 {
        write(dir.path(), &format!("src/f{i:04}.ts"), "import './target';");
    }
    let r = audit::evaluate(
        None,
        &Repository::scan(dir.path()).unwrap(),
        None,
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: None,
            include_type_only: true,
        },
        &AtomicBool::new(false),
    )
    .unwrap();
    assert_eq!(r["exitCode"], 1);
    assert_eq!(r["currentPolicyErrors"], 1);
    assert_eq!(r["blockingFindingsTruncated"], true);
    assert_eq!(r["coverage"]["incomplete"], true);
}

#[test]
fn bounded_impact_preserves_counts_paths_types_and_markdown_safety() {
    let dir = repo(&[("src/root.ts", "export interface Root {}")], POLICY);
    for i in 0..300 {
        write(
            dir.path(),
            &format!("tests/f{i:04}.test.ts"),
            "import type {Root} from '../src/root';",
        );
    }
    let graph = Repository::scan(dir.path()).unwrap().graph;
    let seeds = ["src/root.ts".to_string()].into_iter().collect();
    let cancel = AtomicBool::new(false);
    let full = audit::impact(&graph, &seeds, true, &cancel).unwrap();
    assert_eq!(full["totalAffected"], 300);
    assert_eq!(full["rows"].as_array().unwrap().len(), 250);
    assert_eq!(full["totalCandidateTests"], 300);
    assert_eq!(full["candidateTestsTruncated"], true);
    assert_eq!(
        audit::impact(&graph, &seeds, false, &cancel).unwrap()["totalAffected"],
        0
    );
    let md = audit::markdown(
        &json!({"status":"incomplete","findings":[{"state":"new","finding":{"file":"[x](https://example.invalid)\n<script>","message":"**unsafe**"}}]}),
    );
    assert!(!md.contains("<script>"));
    assert!(!md.contains("[x]("));
    assert!(!md.contains("**unsafe**"));
}

#[test]
#[ignore = "Requires prepared pinned offline semantic runtime"]
fn audit_includes_real_compiler_api_differences_with_both_snapshot_ids() {
    let old = repo(
        &[("a.ts", "export function api(x:number){return x;}")],
        POLICY,
    );
    let new = repo(
        &[(
            "a.ts",
            "export function api(x:string){return x;} export const added=1;",
        )],
        POLICY,
    );
    let runtime = codeverse_core::semantic::development_runtime();
    let before = Repository::scan(old.path()).unwrap();
    let current = Repository::scan(new.path()).unwrap();
    let r = audit::evaluate(
        Some(&before),
        &current,
        Some("0123456789012345678901234567890123456789"),
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: Some(&runtime),
            include_type_only: true,
        },
        &AtomicBool::new(false),
    )
    .unwrap();
    assert_eq!(r["semantic"]["status"], "complete");
    assert_eq!(r["semantic"]["apiDiff"]["totalChanges"], 2);
    assert_eq!(
        r["semantic"]["apiDiff"]["baselineSnapshotId"],
        before.graph.snapshot_id
    );
    assert_eq!(
        r["semantic"]["apiDiff"]["currentSnapshotId"],
        current.graph.snapshot_id
    );
}
#[test]
fn cli_validates_scope_and_emits_real_pass_fail_incomplete_contracts() {
    let dir = repo(
        &[("src/target.ts", "export {};"), ("src/a.ts", "export {};")],
        POLICY,
    );
    let run = |args: &[&str]| {
        let out = Command::new(env!("CARGO_BIN_EXE_codeverse-audit"))
            .arg(dir.path())
            .args(args)
            .output()
            .unwrap();
        let json: Value = serde_json::from_slice(&out.stdout).unwrap();
        (out.status.code().unwrap(), json)
    };
    assert_eq!(run(&["--current", "--file-only"]).0, 0);
    write(dir.path(), "src/a.ts", "import './target';");
    let fail = run(&["--current", "--file-only"]);
    assert_eq!(fail.0, 1);
    assert_eq!(fail.1["mode"], "current-snapshot");
    let invalid = run(&["--baseline", "HEAD"]);
    assert_eq!(invalid.0, 2);
    assert_eq!(invalid.1["status"], "invalid");
    assert_eq!(run(&["--current", "--current"]).0, 2);
}

#[test]
#[ignore = "Requires prepared pinned offline semantic runtime"]
fn compiler_trace_keeps_deleted_baseline_evidence_and_candidates() {
    let old = repo(
        &[("lib.ts", "export function removed() { return 1; }"),
          ("tests/use.test.ts", "import { removed } from '../lib';\nexport function testUse() { return removed(); }")],
        POLICY,
    );
    let new = repo(
        &[(
            "tests/use.test.ts",
            "export function testUse() { return 2; }",
        )],
        POLICY,
    );
    let baseline = Repository::scan(old.path()).unwrap();
    let current = Repository::scan(new.path()).unwrap();
    let result = audit::evaluate(
        Some(&baseline),
        &current,
        None,
        &json!({}),
        0,
        Options {
            config: "codeverse.rules.json",
            runtime: Some(&codeverse_core::semantic::development_runtime()),
            include_type_only: true,
        },
        &AtomicBool::new(false),
    )
    .unwrap();
    let deleted = &result["semantic"]["symbolImpact"]["deleted"];
    assert_eq!(deleted["snapshotId"], baseline.graph.snapshot_id);
    let rows = deleted["rows"].as_array().unwrap();
    assert!(
        rows.iter().any(|row| row["file"] == "tests/use.test.ts"
            && row["path"]
                .as_array()
                .unwrap()
                .iter()
                .any(|link| link["line"] == 2
                    && link["targetSymbol"] == "removed"
                    && link["confidence"] == "compiler-resolved")),
        "No deleted-call evidence: {deleted}"
    );
    assert!(result["testCandidates"]
        .as_array()
        .unwrap()
        .iter()
        .any(|row| row["file"] == "tests/use.test.ts"
            && row["snapshot"] == "baseline-deleted"
            && row["executed"] == false));
}
