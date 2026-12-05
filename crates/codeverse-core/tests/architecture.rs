use codeverse_core::{DependencyKind, Repository};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use tempfile::TempDir;
fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

#[test]
fn shared_unsupported_package_config_is_reported_once_without_hiding_coverage() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"extends":"unavailable-package"}"#,
    );
    write(dir.path(), "a.ts", "import './b';");
    write(dir.path(), "b.ts", "import './c';");
    write(dir.path(), "c.ts", "export const c = 1;");
    let graph = Repository::scan(dir.path()).unwrap().graph;
    assert_eq!(
        graph
            .dependencies
            .iter()
            .filter(|e| e.kind == DependencyKind::Internal)
            .count(),
        2
    );
    assert_eq!(graph.warnings.len(), 1);
    assert!(graph.warnings[0].contains("package/absolute config extends is unsupported"));
}

#[test]
fn aliases_support_comments_inheritance_exact_patterns_fallbacks_and_specificity() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "config/base.json",
        r#"{ // shared config
      "compilerOptions":{"baseUrl":"..","paths":{"@/*":["missing/*","src/*"],"@/lib/*":["special/*"],"exact":["src/types"]}},
    }"#,
    );
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"extends":"./config/base.json"}"#,
    );
    write(dir.path(),"src/main.ts","import '@/thing'; import '@/lib/name'; import 'exact'; import 'src/types'; import '@/gone';");
    for path in [
        "src/thing.ts",
        "src/types.ts",
        "special/name.ts",
        "src/lib/name.ts",
    ] {
        write(dir.path(), path, "export {};");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    let target = |s: &str| {
        repo.graph
            .dependencies
            .iter()
            .find(|d| d.specifier == s)
            .unwrap()
            .target
            .as_deref()
    };
    assert_eq!(target("@/thing"), Some("src/thing.ts"));
    assert_eq!(target("@/lib/name"), Some("special/name.ts"));
    assert_eq!(target("exact"), Some("src/types.ts"));
    assert_eq!(target("src/types"), Some("src/types.ts"));
    assert_eq!(
        repo.graph
            .dependencies
            .iter()
            .find(|d| d.specifier == "@/gone")
            .unwrap()
            .kind,
        DependencyKind::Unresolved
    );
    assert!(repo.graph.warnings.is_empty(), "{:?}", repo.graph.warnings);
}

#[test]
fn nearest_config_overrides_paths_and_paths_work_without_baseurl() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"compilerOptions":{"paths":{"@/*":["shared/*"]}}}"#,
    );
    write(
        dir.path(),
        "packages/app/jsconfig.json",
        r#"{"compilerOptions":{"paths":{"@/*":["src/*"]}}}"#,
    );
    write(dir.path(), "main.ts", "import '@/x';");
    write(dir.path(), "packages/app/main.ts", "import '@/x';");
    write(dir.path(), "shared/x.ts", "export {};");
    write(dir.path(), "packages/app/src/x.ts", "export {};");
    let repo = Repository::scan(dir.path()).unwrap();
    assert!(repo
        .graph
        .dependencies
        .iter()
        .any(|d| d.source == "main.ts" && d.target.as_deref() == Some("shared/x.ts")));
    assert!(repo
        .graph
        .dependencies
        .iter()
        .any(|d| d.source == "packages/app/main.ts"
            && d.target.as_deref() == Some("packages/app/src/x.ts")));
}

#[test]
fn inherited_paths_keep_declaration_origin_and_child_can_override_baseurl() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "config/base.json",
        r#"{"compilerOptions":{"paths":{"@/*":["src/*"]}}}"#,
    );
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"extends":"./config/base.json"}"#,
    );
    write(dir.path(), "main.ts", "import '@/x';");
    write(dir.path(), "config/src/x.ts", "export {};");
    assert_eq!(
        Repository::scan(dir.path()).unwrap().graph.dependencies[0]
            .target
            .as_deref(),
        Some("config/src/x.ts")
    );
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"extends":"./config/base.json","compilerOptions":{"baseUrl":"."}}"#,
    );
    write(dir.path(), "src/x.ts", "export {};");
    assert_eq!(
        Repository::scan(dir.path()).unwrap().graph.dependencies[0]
            .target
            .as_deref(),
        Some("src/x.ts")
    );
}

#[test]
fn config_cycles_invalid_json_and_outside_targets_are_diagnostics() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"extends":"./base.json","compilerOptions":{"paths":{"escape":["../outside"]}}}"#,
    );
    write(dir.path(), "base.json", r#"{"extends":"./tsconfig.json"}"#);
    write(dir.path(), "main.ts", "import 'escape';");
    let repo = Repository::scan(dir.path()).unwrap();
    assert!(repo.graph.warnings.iter().any(|w| w.contains("circular")));
    assert_eq!(repo.graph.dependencies[0].kind, DependencyKind::Unresolved);
    write(dir.path(), "tsconfig.json", "{ invalid");
    assert!(Repository::scan(dir.path())
        .unwrap()
        .graph
        .warnings
        .iter()
        .any(|w| w.contains("invalid config")));
}

#[test]
fn config_limits_reject_deep_or_large_inputs() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "main.ts", "export {};");
    write(
        dir.path(),
        "tsconfig.json",
        &format!("{}0{}", "[".repeat(65), "]".repeat(65)),
    );
    assert!(Repository::scan(dir.path())
        .unwrap()
        .graph
        .warnings
        .iter()
        .any(|w| w.contains("nesting")));
    write(dir.path(), "tsconfig.json", &" ".repeat(65_537));
    assert!(Repository::scan(dir.path())
        .unwrap()
        .graph
        .warnings
        .iter()
        .any(|w| w.contains("64 KiB")));
}

#[test]
fn finds_disjoint_cycles_and_self_loops_without_marking_downstream_files() {
    let dir = TempDir::new().unwrap();
    for (file, source) in [
        ("a.ts", "import './b'; import './leaf';"),
        ("b.ts", "import './a';"),
        ("self.ts", "import './self';"),
        ("leaf.ts", "export {};"),
    ] {
        write(dir.path(), file, source);
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.cycles.len(), 2);
    assert_eq!(repo.graph.cycles[0].files, vec!["a.ts", "b.ts"]);
    assert_eq!(repo.graph.cycles[1].files, vec!["self.ts"]);
}

#[test]
fn reports_local_and_imported_function_construction_and_class_candidates() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "lib.ts",
        "export function helper() {} export class Base {} export default function fallback() {}",
    );
    write(dir.path(),"main.ts","import fallback, { helper as help, Base } from './lib'; export class Child extends Base { run() { help(); this.other(); } other() {} } export const start = () => { fallback(); return new Child(); };");
    let repo = Repository::scan(dir.path()).unwrap();
    let name = |id: &str| {
        repo.graph
            .symbols
            .iter()
            .find(|s| s.id == id)
            .unwrap()
            .name
            .as_str()
    };
    let relations: Vec<_> = repo
        .graph
        .symbol_relations
        .iter()
        .map(|r| (name(&r.source), name(&r.target), r.kind.as_str()))
        .collect();
    assert!(
        relations.contains(&("Child.run", "helper", "calls")),
        "{relations:?}"
    );
    assert!(
        relations.contains(&("Child.run", "Child.other", "calls")),
        "{relations:?}"
    );
    assert!(
        relations.contains(&("Child", "Base", "extends")),
        "{relations:?}"
    );
    assert!(
        relations.contains(&("start", "Child", "constructs")),
        "{relations:?}"
    );
    assert!(
        relations.contains(&("start", "fallback", "calls")),
        "{relations:?}"
    );
    assert!(repo
        .graph
        .symbol_relations
        .iter()
        .all(|r| r.confidence == "syntactic-candidate"));
}

#[test]
fn symbol_comments_strings_and_unresolved_member_calls_do_not_create_edges() {
    let dir = TempDir::new().unwrap();
    write(dir.path(),"main.ts","function helper() {} function start() { const s='helper()'; /* helper() */ unknown.helper(); }");
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.symbols.len(), 2);
    assert!(repo.graph.symbol_relations.is_empty());
}

#[test]
fn cancellation_and_progress_are_cooperative_and_do_not_publish_partial_results() {
    let dir = TempDir::new().unwrap();
    for i in 0..10 {
        write(dir.path(), &format!("a{i}.ts"), "export const f = () => 1;");
    }
    let cancel = AtomicBool::new(false);
    let mut phases = Vec::new();
    let result = Repository::scan_with(dir.path(), &cancel, |p| {
        phases.push(p.phase.clone());
        if p.phase == "parsing" && p.completed == 2 {
            cancel.store(true, Ordering::Relaxed);
        }
    });
    assert_eq!(result.unwrap_err(), "Scan cancelled");
    assert!(!phases.contains(&"complete".into()));
    let cancelled = AtomicBool::new(true);
    assert_eq!(
        Repository::scan_with(dir.path(), &cancelled, |_| panic!("must not start")).unwrap_err(),
        "Scan cancelled"
    );
    cancel.store(false, Ordering::Relaxed);
    phases.clear();
    Repository::scan_with(dir.path(), &cancel, |p| phases.push(p.phase)).unwrap();
    assert_eq!(phases.last().unwrap(), "complete");
}
