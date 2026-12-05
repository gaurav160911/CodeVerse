use codeverse_core::{DependencyKind, Repository, MAX_FILE_BYTES};
use std::{fs, path::Path};
use tempfile::TempDir;

fn write(root: &Path, path: &str, text: impl AsRef<[u8]>) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

#[test]
fn parses_static_imports_and_reexports_without_comment_or_string_false_positives() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "main.ts",
        r#"
        // import fake from './comment';
        const prose = "import fake from './string'";
        const template = `import fake from './template'`;
        import type { Foo } from './types';
        import './side-effect';
        import { value } from './side-effect';
        export { value } from './lib';
        export * from './lib';
        import external from '@scope/package';
        const lazy = import('./dynamic');
        const common = require('./common');
    "#,
    );
    for path in ["types.ts", "side-effect.ts", "lib/index.ts"] {
        write(dir.path(), path, "export const value = 1;");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    let deps = &repo.graph.dependencies;
    assert_eq!(
        deps.len(),
        4,
        "duplicate imports must collapse by source/specifier"
    );
    assert_eq!(
        deps.iter()
            .filter(|d| d.kind == DependencyKind::Internal)
            .count(),
        3
    );
    assert_eq!(
        deps.iter()
            .find(|d| d.specifier == "./lib")
            .unwrap()
            .target
            .as_deref(),
        Some("lib/index.ts")
    );
    assert!(deps
        .iter()
        .any(|d| d.specifier == "@scope/package" && d.kind == DependencyKind::External));
}

#[test]
fn resolves_extensions_indexes_and_parent_paths_deterministically() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "src/main.ts", "import './Button.js'; import './module.mjs'; import '../lib'; import './both'; import './dir';");
    for path in [
        "src/Button.tsx",
        "src/module.mts",
        "lib/index.ts",
        "src/both.ts",
        "src/both.js",
        "src/dir/index.tsx",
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
    assert_eq!(target("./Button.js"), Some("src/Button.tsx"));
    assert_eq!(target("./module.mjs"), Some("src/module.mts"));
    assert_eq!(target("../lib"), Some("lib/index.ts"));
    assert_eq!(target("./both"), Some("src/both.ts"));
    assert_eq!(target("./dir"), Some("src/dir/index.tsx"));
}

#[test]
fn resolves_dot_parent_and_dotted_directory_indexes() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "src/main.ts",
        "import '.'; import '..'; import './widgets.v2';",
    );
    for path in ["index.ts", "src/index.ts", "src/widgets.v2/index.ts"] {
        write(dir.path(), path, "export {};");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.dependencies.len(), 3);
    assert!(repo
        .graph
        .dependencies
        .iter()
        .all(|d| d.kind == DependencyKind::Internal));
}

#[test]
fn missing_assets_aliases_and_root_escapes_do_not_become_internal_edges() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), "app.js", "import '../outside'; import './missing'; import './style.css'; import '/root'; import '#alias'; import 'react';");
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.dependencies.len(), 6);
    assert_eq!(
        repo.graph
            .dependencies
            .iter()
            .filter(|d| d.kind == DependencyKind::Unresolved)
            .count(),
        5
    );
    assert!(repo.graph.dependencies.iter().all(|d| d.target.is_none()));
}

#[test]
fn handles_cycles_and_each_supported_syntax_without_recursing_forever() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "a.tsx",
        "import './b.jsx'; export const A = () => <section />;",
    );
    write(
        dir.path(),
        "b.jsx",
        "import './a'; export const B = () => <div />;",
    );
    for path in ["c.mjs", "d.cjs", "e.mts", "f.cts"] {
        write(dir.path(), path, "import './a';");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.files.len(), 6);
    assert_eq!(repo.graph.dependencies.len(), 6);
    assert!(repo.graph.warnings.is_empty());
}

#[test]
fn honors_gitignore_hidden_and_generated_directories_without_requiring_git() {
    let dir = TempDir::new().unwrap();
    write(dir.path(), ".gitignore", "ignored/\n*.generated.ts\n");
    for path in [
        "node_modules/a.js",
        "dist/a.ts",
        "target/a.ts",
        ".hidden/a.ts",
        "ignored/a.ts",
        "a.generated.ts",
    ] {
        write(dir.path(), path, "export {};");
    }
    write(dir.path(), "src/a.ts", "export {};");
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(
        repo.graph
            .files
            .iter()
            .map(|f| f.id.as_str())
            .collect::<Vec<_>>(),
        ["src/a.ts"]
    );
}

#[test]
fn preview_requires_manifest_membership_and_rechecks_limits() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "safe.ts",
        "export const x = '<script>alert(1)</script>';",
    );
    write(dir.path(), "private.txt", "secret");
    let repo = Repository::scan(dir.path()).unwrap();
    assert!(repo.preview("safe.ts").unwrap().contains("<script>"));
    for path in [
        "../outside.ts",
        "/etc/passwd",
        "private.txt",
        "C:/Windows/win.ini",
        "./safe.ts",
    ] {
        assert!(repo.preview(path).is_err(), "{path}");
    }
    write(
        dir.path(),
        "safe.ts",
        vec![b' '; MAX_FILE_BYTES as usize + 1],
    );
    assert!(repo.preview("safe.ts").unwrap_err().contains("1 MiB"));
    fs::remove_file(dir.path().join("safe.ts")).unwrap();
    assert!(repo.preview("safe.ts").is_err());
}

#[test]
fn reports_oversized_invalid_utf8_and_syntax_errors_without_losing_valid_files() {
    let dir = TempDir::new().unwrap();
    write(
        dir.path(),
        "large.ts",
        vec![b' '; MAX_FILE_BYTES as usize + 1],
    );
    write(dir.path(), "binary.ts", [0xff, 0xfe]);
    write(dir.path(), "broken.ts", "import './ok'; const x = ;");
    write(dir.path(), "ok.ts", "export {};");
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.files.len(), 2);
    assert_eq!(repo.graph.warnings.len(), 3);
    assert_eq!(repo.graph.dependencies[0].target.as_deref(), Some("ok.ts"));
}

#[test]
fn supports_empty_folders_and_rejects_non_directories() {
    let dir = TempDir::new().unwrap();
    assert!(Repository::scan(dir.path()).unwrap().graph.files.is_empty());
    write(dir.path(), "file.ts", "");
    assert!(Repository::scan(dir.path().join("file.ts")).is_err());
    assert!(Repository::scan(dir.path().join("missing")).is_err());
}

#[test]
fn caps_file_count_and_marks_partial_scans() {
    let dir = TempDir::new().unwrap();
    for i in 0..2001 {
        write(dir.path(), &format!("file{i:04}.ts"), "export {};");
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.files.len(), 2000);
    assert!(repo.graph.warnings.iter().any(|w| w.contains("File limit")));
}

#[test]
fn caps_total_source_bytes() {
    let dir = TempDir::new().unwrap();
    let content = format!("/*{}*/", " ".repeat(MAX_FILE_BYTES as usize - 4));
    for i in 0..33 {
        write(dir.path(), &format!("file{i:02}.ts"), &content);
    }
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.files.len(), 32);
    assert!(repo
        .graph
        .warnings
        .iter()
        .any(|w| w.contains("Source budget")));
}

#[test]
fn bundled_example_is_analyzed_as_nine_real_connections() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/constellation");
    let repo = Repository::scan(path).unwrap();
    assert_eq!(repo.graph.files.len(), 7);
    assert_eq!(repo.graph.dependencies.len(), 9);
    assert!(repo
        .graph
        .dependencies
        .iter()
        .all(|d| d.kind == DependencyKind::Internal));
    assert!(repo.graph.warnings.is_empty());
    let json = serde_json::to_value(&repo.graph).unwrap();
    assert!(json["files"][0]["bytes"].is_number());
    assert_eq!(json["dependencies"][0]["kind"], "internal");
}

#[cfg(unix)]
#[test]
fn ignores_symlinks_and_blocks_preview_after_external_symlink_replacement() {
    use std::os::unix::fs::symlink;
    let dir = TempDir::new().unwrap();
    let outside = TempDir::new().unwrap();
    write(outside.path(), "secret.ts", "secret");
    symlink(outside.path(), dir.path().join("linked")).unwrap();
    write(dir.path(), "safe.ts", "export {};");
    let repo = Repository::scan(dir.path()).unwrap();
    assert_eq!(repo.graph.files.len(), 1);
    fs::remove_file(dir.path().join("safe.ts")).unwrap();
    symlink(outside.path().join("secret.ts"), dir.path().join("safe.ts")).unwrap();
    assert!(repo.preview("safe.ts").is_err());
}
