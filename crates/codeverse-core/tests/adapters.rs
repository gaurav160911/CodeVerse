use codeverse_core::{DependencyKind, Repository};
use std::{fs, path::Path, sync::atomic::AtomicBool};

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

#[test]
fn independent_adapters_resolve_only_registered_modules() {
    let root = tempfile::tempdir().unwrap();
    let files = [
        (
            "codeverse.analysis.json",
            r#"{"schemaVersion":1,"pythonRoots":["backend"]}"#,
        ),
        (
            "backend/app.py",
            "import package.model as model\nimport os\nfrom package import model\n",
        ),
        ("backend/package/__init__.py", ""),
        (
            "backend/package/model.py",
            "from . import helper\nclass Engine:\n def run(self): pass\n",
        ),
        (
            "backend/package/helper.py",
            "from .model import Engine\nfrom .missing import Unknown\n",
        ),
        ("backend/package/model.ts", "export class Engine {}"),
        ("backend/package/extra.ts", "import './helper';"),
        ("backend/pkg.go", "package main"),
        (
            "native/Cargo.toml",
            "[package]\nname = 'fixture'\nversion = '0.1.0'\n",
        ),
        (
            "native/src/lib.rs",
            "mod data;\nmod tools;\nuse crate::data::{self, Item as Alias};\nuse std::io;\n",
        ),
        (
            "native/src/data.rs",
            "pub struct Item;\nuse super::tools::action;\n",
        ),
        (
            "native/src/tools/mod.rs",
            "pub fn action() {}\nuse crate::data::Item;\nuse crate::data::Invented;\n",
        ),
        ("native/src/spare.rs", "use crate::data;"),
    ];
    for (path, text) in files {
        write(root.path(), path, text);
    }
    let repository = Repository::scan(root.path()).unwrap();
    let graph = &repository.graph;
    let edge = |file: &str, specifier: &str| {
        graph
            .dependencies
            .iter()
            .find(|edge| edge.source == file && edge.specifier == specifier)
            .unwrap_or_else(|| panic!("Missing {file} → {specifier}: {:?}", graph.dependencies))
    };
    let target = |file: &str, specifier: &str| edge(file, specifier).target.as_deref();
    assert_eq!(
        target("backend/app.py", "package.model"),
        Some("backend/package/model.py")
    );
    assert_eq!(edge("backend/app.py", "os").kind, DependencyKind::External);
    assert_eq!(
        target("backend/package/model.py", ".helper"),
        Some("backend/package/helper.py")
    );
    assert_eq!(
        edge("backend/package/model.py", ".helper").evidence[0].line,
        1
    );
    assert_eq!(
        edge("backend/package/helper.py", ".missing").kind,
        DependencyKind::Unresolved
    );
    assert_eq!(
        edge("backend/package/extra.ts", "./helper").kind,
        DependencyKind::Unresolved
    );
    assert_eq!(
        target("native/src/lib.rs", "mod tools"),
        Some("native/src/tools/mod.rs")
    );
    assert_eq!(
        target("native/src/data.rs", "super::tools::action"),
        Some("native/src/tools/mod.rs")
    );
    assert_eq!(
        target("native/src/lib.rs", "crate::data::Item"),
        Some("native/src/data.rs")
    );
    assert_eq!(
        edge("native/src/tools/mod.rs", "crate::data::Invented").kind,
        DependencyKind::Unresolved
    );
    assert_eq!(
        edge("native/src/spare.rs", "crate::data").kind,
        DependencyKind::Unresolved
    );
    assert_eq!(
        edge("native/src/lib.rs", "std::io").kind,
        DependencyKind::External
    );
    assert_eq!(graph.cycles.len(), 2);
    assert_eq!(graph.unsupported_source_files, 1);
    assert_eq!(graph.languages.len(), 3);
    assert_eq!(
        graph
            .symbols
            .iter()
            .filter(|sym| sym.name == "Engine")
            .count(),
        2
    );
    assert!(repository
        .preview_checked("native/src/tools/mod.rs")
        .is_ok());
    assert!(repository.preview_checked("backend/pkg.go").is_err());
    assert_eq!(
        graph.snapshot_id,
        Repository::scan(root.path()).unwrap().graph.snapshot_id
    );
    let compiler = repository.semantic_input(&AtomicBool::new(false)).unwrap();
    assert_eq!(compiler["files"].as_array().unwrap().len(), 2);
}

#[test]
fn rust_path_overrides_and_invalid_python_config_do_not_invent_edges() {
    let root = tempfile::tempdir().unwrap();
    for (path, source) in [
        ("Cargo.toml", "[package]\nname = 'fixture'"),
        ("src/lib.rs", "#[path = \"different.rs\"]\nmod alternate;\n#[cfg(feature = \"x\")]\nmod experimental;\n"),
        ("src/alternate.rs", "pub struct Wrong;"),
        ("src/experimental.rs", "pub struct Wrong;"),
        ("codeverse.analysis.json", r#"{"schemaVersion":1,"pythonRoots":["../outside"]}"#),
        ("main.py", "import local"),
        ("local.py", "def function(:\n"),
    ] { write(root.path(), path, source); }
    let graph = Repository::scan(root.path()).unwrap().graph;
    assert!(graph
        .dependencies
        .iter()
        .all(|dep| dep.source != "src/lib.rs"));
    assert!(graph.warnings.iter().any(|w| w.contains("conditional")));
    assert!(graph
        .warnings
        .iter()
        .any(|w| w.contains("invalid Python roots")));
    assert!(graph.warnings.iter().any(|w| w.contains("syntax errors")));
    assert!(graph
        .dependencies
        .iter()
        .any(|dep| dep.target.as_deref() == Some("local.py")));
    let cancel = AtomicBool::new(true);
    assert!(Repository::scan_with(root.path(), &cancel, |_| {}).is_err());
}
