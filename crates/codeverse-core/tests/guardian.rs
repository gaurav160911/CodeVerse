use codeverse_core::{guardian::Ruleset, Repository};
use serde_json::json;
use std::{fs, process::Command, sync::atomic::AtomicBool};
fn fixture() -> tempfile::TempDir {
    let root = tempfile::tempdir().unwrap();
    fs::create_dir(root.path().join("src")).unwrap();
    root
}
fn write(root: &tempfile::TempDir, path: &str, source: &str) {
    fs::write(root.path().join(path), source).unwrap();
}
fn rules(rules: serde_json::Value) -> Ruleset {
    Ruleset::parse(&json!({"schemaVersion":1,"rules":rules}).to_string()).unwrap()
}
fn run(root: &tempfile::TempDir, rules: &Ruleset) -> codeverse_core::guardian::GuardianReport {
    rules
        .evaluate(
            &Repository::scan(root.path()).unwrap().graph,
            None,
            &AtomicBool::new(false),
        )
        .unwrap()
}

#[test]
fn boundaries_and_specifiers_report_exact_lines_and_honor_type_only_policy() {
    let root = fixture();
    write(&root,"src/app.ts","import type { T } from './core';\nimport { value } from './core';\nimport fs from 'node:fs';\n");
    write(
        &root,
        "src/core.ts",
        "export type T = number; export const value=1;",
    );
    let policy = rules(
        json!([{"id":"boundary","kind":"forbid-dependency","from":["src/app.ts"],"to":["src/core.ts"],"includeTypeOnly":false},{"id":"no-node","kind":"forbid-specifiers","from":["src/**"],"specifiers":["node:*"]}]),
    );
    let report = run(&root, &policy);
    assert_eq!(report.status, "failed");
    assert_eq!(report.exit_code(), 1);
    assert_eq!(report.error_count, 2);
    assert_eq!(report.findings[0].line, Some(2));
    assert_eq!(report.findings[1].line, Some(3));
    write(&root, "src/app.ts", "import type { T } from './core';");
    assert_eq!(run(&root, &policy).error_count, 0);
}

#[test]
fn cycles_can_check_all_or_only_new_groups_with_a_required_baseline() {
    let root = fixture();
    write(&root, "src/a.ts", "import './b';");
    write(&root, "src/b.ts", "export const b=1;");
    let baseline = Repository::scan(root.path()).unwrap().graph;
    write(&root, "src/b.ts", "import './a';");
    let current = Repository::scan(root.path()).unwrap().graph;
    let policy = rules(json!([{"id":"new-cycles","kind":"no-cycles","newOnly":true}]));
    let missing = policy
        .evaluate(&current, None, &AtomicBool::new(false))
        .unwrap();
    assert_eq!(missing.status, "incomplete");
    assert_eq!(missing.exit_code(), 2);
    assert_eq!(missing.coverage.unevaluated_rules, vec!["new-cycles"]);
    assert_eq!(
        policy
            .evaluate(&current, Some(&baseline), &AtomicBool::new(false))
            .unwrap()
            .error_count,
        1
    );
    assert_eq!(
        policy
            .evaluate(&current, Some(&current), &AtomicBool::new(false))
            .unwrap()
            .error_count,
        0
    );
    let all = rules(json!([{"id":"all-cycles","kind":"no-cycles"}]));
    assert_eq!(run(&root, &all).findings[0].cycle_files.len(), 2);
}

#[test]
fn type_only_cycle_policy_recomputes_the_actual_group() {
    let root = fixture();
    write(
        &root,
        "src/a.ts",
        "import type { B } from './b'; export type A=number;",
    );
    write(
        &root,
        "src/b.ts",
        "import type { A } from './a'; export type B=number;",
    );
    let policy = rules(json!([{"id":"value-cycles","kind":"no-cycles","includeTypeOnly":false}]));
    assert_eq!(run(&root, &policy).total_findings, 0);
    let all = rules(json!([{"id":"cycles","kind":"no-cycles"}]));
    assert_eq!(run(&root, &all).total_findings, 1);
}

#[test]
fn fanout_counts_distinct_internal_targets_and_warnings_are_advisory() {
    let root = fixture();
    write(
        &root,
        "src/app.ts",
        "import { one } from './core'; import { two } from './core.ts'; import pkg from 'package';",
    );
    write(&root, "src/core.ts", "export const one=1,two=2;");
    let policy = rules(
        json!([{"id":"fanout","kind":"max-fanout","from":["src/**"],"max":0,"severity":"warning"}]),
    );
    let report = run(&root, &policy);
    assert_eq!(report.warning_count, 1);
    assert_eq!(report.status, "passed");
    assert_eq!(report.exit_code(), 0);
    assert!(report.findings[0].message.contains("1 distinct"));
}

#[test]
fn unresolved_imports_and_scan_warnings_prevent_false_passes_with_explicit_asset_exceptions() {
    let root = fixture();
    write(
        &root,
        "src/app.ts",
        "import './theme.css'; import './data.json';",
    );
    let policy = rules(json!([{"id":"cycles","kind":"no-cycles"}]));
    let report = run(&root, &policy);
    assert_eq!(report.status, "incomplete");
    assert_eq!(report.coverage.unresolved_imports, 2);
    let policy=Ruleset::parse(&json!({"schemaVersion":1,"allowUnresolved":["**/*.css","**/*.json"],"rules":[{"id":"cycles","kind":"no-cycles"}]}).to_string()).unwrap();
    let report = run(&root, &policy);
    assert_eq!(report.status, "passed");
    assert_eq!(report.coverage.acknowledged_unresolved, 2);
    let mut graph = Repository::scan(root.path()).unwrap().graph;
    graph.warnings.push("Partial scan".into());
    assert_eq!(
        policy
            .evaluate(&graph, None, &AtomicBool::new(false))
            .unwrap()
            .status,
        "incomplete"
    );
}

#[test]
fn config_rejects_unknown_duplicate_invalid_or_incompatible_policy() {
    for value in [
        json!({"schemaVersion":2,"rules":[]}),
        json!({"schemaVersion":1,"rules":[],"unknown":true}),
        json!({"schemaVersion":1,"rules":[{"id":"a","kind":"no-cycles","from":["src/**"]}]}),
        json!({"schemaVersion":1,"rules":[{"id":"a","kind":"no-cycles"},{"id":"a","kind":"no-cycles"}]}),
        json!({"schemaVersion":1,"rules":[{"id":"a","kind":"forbid-dependency","from":["../escape"],"to":["src/**"]}]}),
        json!({"schemaVersion":1,"rules":[{"id":"a","kind":"max-fanout","from":["src/**"],"max":2001}]}),
        json!({"schemaVersion":1,"rules":[{"id":"a","kind":"no-cycles","typo":true}]}),
    ] {
        assert!(Ruleset::parse(&value.to_string()).is_err(), "{value}");
    }
    assert!(Ruleset::parse(&" ".repeat(65_537)).is_err());
    let root = fixture();
    assert!(Ruleset::read(root.path(), "../outside.json").is_err());
    assert!(Ruleset::read(root.path(), "missing.json").is_err());
}

#[test]
fn reports_are_bounded_keep_totals_escape_markdown_and_omit_absolute_roots() {
    let root = fixture();
    let mut graph = Repository::scan(root.path()).unwrap().graph;
    graph.name = "<script>repo</script>".into();
    graph.root = "private-absolute-root".into();
    graph.warnings.push("private-warning".into());
    graph.dependencies = (0..1100)
        .map(|i| codeverse_core::Dependency {
            source: format!("src/{i}.ts"),
            target: None,
            specifier: "node:fs".into(),
            kind: codeverse_core::DependencyKind::External,
            type_only: false,
            evidence: vec![],
            occurrences: 1,
            evidence_truncated: false,
        })
        .collect();
    let policy = rules(
        json!([{"id":"blocked","kind":"forbid-specifiers","from":["src/**"],"specifiers":["node:*"]}]),
    );
    let report = policy
        .evaluate(&graph, None, &AtomicBool::new(false))
        .unwrap();
    assert_eq!(report.total_findings, 1100);
    assert_eq!(report.findings.len(), 1000);
    assert!(report.findings_truncated);
    assert_eq!(report.error_count, 1100);
    let json = serde_json::to_string(&report).unwrap();
    assert!(!json.contains("private-absolute-root"));
    assert!(!json.contains("private-warning"));
    let md = report.markdown();
    assert!(!md.contains("<script>"));
    assert!(md.contains("&lt;script&gt;"));
    assert!(md.contains("1100"));
    assert_eq!(
        policy
            .evaluate(&graph, None, &AtomicBool::new(true))
            .err()
            .unwrap(),
        "Scan cancelled"
    );
}

#[test]
fn headless_cli_returns_machine_readable_pass_failure_and_invalid_exit_codes() {
    let root = fixture();
    write(&root, "src/app.ts", "import x from 'node:fs';");
    let config=json!({"schemaVersion":1,"rules":[{"id":"blocked","kind":"forbid-specifiers","from":["src/**"],"specifiers":["node:*"]}]}).to_string();
    write(&root, "codeverse.rules.json", &config);
    let invoke = || {
        Command::new(env!("CARGO_BIN_EXE_codeverse-check"))
            .arg(root.path())
            .output()
            .unwrap()
    };
    let failed = invoke();
    assert_eq!(failed.status.code(), Some(1));
    let report: serde_json::Value = serde_json::from_slice(&failed.stdout).unwrap();
    assert_eq!(report["status"], "failed");
    write(&root, "src/app.ts", "export const safe=1;");
    assert_eq!(invoke().status.code(), Some(0));
    write(&root, "codeverse.rules.json", "{invalid");
    let invalid = invoke();
    assert_eq!(invalid.status.code(), Some(2));
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&invalid.stdout).unwrap()["status"],
        "invalid"
    );
}
