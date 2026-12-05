use codeverse_core::Repository;
use std::{fs, path::Path};
use tempfile::TempDir;
fn write(root: &Path, name: &str, text: &str) {
    fs::write(root.join(name), text).unwrap();
}

#[test]
fn evidence_preserves_lines_syntax_and_mixed_type_value_imports() {
    let dir = TempDir::new().unwrap();
    write(dir.path(),"main.ts","// import './fake'\nimport type { A } from './a';\nimport { type A, value } from './a';\nexport type { A } from './a';\nimport './effects';\n");
    write(
        dir.path(),
        "a.ts",
        "export interface A {} export const value=1;",
    );
    write(dir.path(), "effects.ts", "export {};");
    let repo = Repository::scan(dir.path()).unwrap();
    let edge = repo
        .graph
        .dependencies
        .iter()
        .find(|e| e.specifier == "./a")
        .unwrap();
    assert!(!edge.type_only);
    assert_eq!(edge.evidence.len(), 3);
    assert_eq!(
        edge.evidence.iter().map(|e| e.line).collect::<Vec<_>>(),
        vec![2, 3, 4]
    );
    assert!(edge.evidence[0].type_only);
    assert!(!edge.evidence[1].type_only);
    assert!(edge.evidence[2].type_only);
    assert_eq!(edge.evidence[2].syntax, "reexport");
    assert_eq!(
        repo.graph
            .dependencies
            .iter()
            .find(|e| e.specifier == "./effects")
            .unwrap()
            .evidence[0]
            .syntax,
        "side-effect"
    );
}

#[test]
fn recognizes_named_type_only_imports_and_does_not_treat_type_identifier_as_modifier() {
    let dir = TempDir::new().unwrap();
    write(dir.path(),"main.ts","import {type Foo, type Bar as B} from './a'; import {type as value} from './b'; export {type Foo} from './c';");
    for name in ["a.ts", "b.ts", "c.ts"] {
        write(dir.path(), name, "export {};");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert!(repo.graph.dependencies[0].type_only);
    assert!(!repo.graph.dependencies[1].type_only);
    assert!(repo.graph.dependencies[2].type_only);
}

#[test]
fn snapshot_id_is_stable_across_roots_and_changes_with_content_or_resolution() {
    let first = TempDir::new().unwrap();
    let second = TempDir::new().unwrap();
    for dir in [&first, &second] {
        write(dir.path(), "a.ts", "import './b';");
        write(dir.path(), "b.ts", "export const b=1;");
    }
    let a = Repository::scan(first.path()).unwrap();
    let b = Repository::scan(second.path()).unwrap();
    assert_eq!(a.graph.snapshot_id, b.graph.snapshot_id);
    assert_eq!(a.graph.snapshot_id.len(), 64);
    write(first.path(), "b.ts", "export const b=2;");
    assert_ne!(
        a.graph.snapshot_id,
        Repository::scan(first.path()).unwrap().graph.snapshot_id
    );
}

#[test]
fn checked_preview_detects_edits_while_preserving_manifest_access_checks() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "a.ts", "export const a=1;");
    let repo = Repository::scan(dir.path()).unwrap();
    assert!(!repo.preview_checked("a.ts").unwrap().changed_since_scan);
    write(dir.path(), "a.ts", "export const a=2;");
    let current = repo.preview_checked("a.ts").unwrap();
    assert!(current.changed_since_scan);
    assert_ne!(current.content_hash, repo.graph.files[0].content_hash);
    assert!(repo.preview_checked("../a.ts").is_err());
}

#[test]
fn caps_duplicate_evidence_without_losing_a_late_value_import() {
    let dir = TempDir::new().unwrap();
    let text = "import type {A} from './a';\n".repeat(70) + "import {value} from './a';\n";
    write(dir.path(), "main.ts", &text);
    write(
        dir.path(),
        "a.ts",
        "export const value=1;export interface A {}",
    );
    let repo = Repository::scan(dir.path()).unwrap();
    let edge = &repo.graph.dependencies[0];
    assert_eq!(edge.occurrences, 71);
    assert_eq!(edge.evidence.len(), 64);
    assert!(edge.evidence_truncated);
    assert!(!edge.type_only);
    assert!(edge.evidence.iter().any(|e| e.line == 71 && !e.type_only));
}
