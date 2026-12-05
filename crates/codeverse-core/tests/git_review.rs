use codeverse_core::{git::LocalGit, DependencyKind};
use std::{fs, path::Path, process::Command, sync::atomic::AtomicBool};
use tempfile::TempDir;

fn git(root: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .current_dir(root)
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
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}
fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}
fn fixture() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    git(dir.path(), &["init", "--quiet"]);
    write(
        dir.path(),
        "tsconfig.json",
        r#"{"compilerOptions":{"paths":{"@/*":["src/*"]}}}"#,
    );
    write(
        dir.path(),
        "src/app.ts",
        "import { value } from '@/core'; export const app = value;",
    );
    write(dir.path(), "src/core.ts", "export const value = 1;");
    git(dir.path(), &["add", "."]);
    git(dir.path(), &["commit", "--quiet", "-m", "Baseline fixture"]);
    dir
}

#[test]
fn reviewed_commit_is_immutable_and_baseline_resolves_its_own_aliases() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    assert_eq!(candidate.subject, "Baseline fixture");
    write(dir.path(), "src/core.ts", "export const value = 2;");
    git(dir.path(), &["add", "."]);
    git(dir.path(), &["commit", "--quiet", "-m", "Later fixture"]);
    let baseline = repo.snapshot(&candidate.commit, &cancel, |_| {}).unwrap();
    let graph = &baseline.repository.graph;
    assert_eq!(graph.files.len(), 2);
    assert_eq!(graph.dependencies[0].kind, DependencyKind::Internal);
    assert_eq!(graph.dependencies[0].target.as_deref(), Some("src/core.ts"));
    assert!(graph.root.starts_with("git-baseline:"));
    assert_eq!(
        baseline.repository.preview("src/core.ts").unwrap(),
        "export const value = 1;"
    );
    assert!(baseline.repository.preview("tsconfig.json").is_err());
    assert!(baseline.repository.preview("../../outside.ts").is_err());
    assert_ne!(
        repo.inspect("HEAD", &cancel).unwrap().commit,
        candidate.commit
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("src/core.ts")).unwrap(),
        "export const value = 2;"
    );
}

#[test]
fn changes_include_staged_unstaged_untracked_deleted_and_unusual_paths() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    fs::remove_file(dir.path().join("src/core.ts")).unwrap();
    write(dir.path(), "src/app.ts", "export const app = 2;");
    write(dir.path(), "src/with space.ts", "export const added = 1;");
    git(dir.path(), &["add", "src/app.ts", "src/with space.ts"]);
    write(
        dir.path(),
        "src/untracked.ts",
        "export const untracked = 1;",
    );
    let changes = repo.changes(&candidate.commit, &cancel).unwrap();
    let pairs: Vec<_> = changes
        .iter()
        .map(|c| (c.path.as_str(), c.status.as_str()))
        .collect();
    assert_eq!(
        pairs,
        vec![
            ("src/app.ts", "M"),
            ("src/core.ts", "D"),
            ("src/untracked.ts", "?"),
            ("src/with space.ts", "A")
        ]
    );
    let status = git(dir.path(), &["status", "--porcelain=v1"]);
    repo.snapshot(&candidate.commit, &cancel, |_| {}).unwrap();
    assert_eq!(git(dir.path(), &["status", "--porcelain=v1"]), status);
}

#[test]
fn options_non_git_subdirectories_and_cancelled_requests_fail_safely() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    assert!(repo.inspect("--help", &cancel).is_err());
    assert!(repo.inspect("HEAD\n--help", &cancel).is_err());
    assert!(repo.snapshot("HEAD", &cancel, |_| {}).is_err());
    assert!(LocalGit::open(dir.path().join("src"), &cancel).is_err());
    assert!(LocalGit::open(tempfile::tempdir().unwrap().path(), &cancel).is_err());
    assert!(LocalGit::open(dir.path(), &AtomicBool::new(true)).is_err());
}

#[test]
fn local_git_external_diff_and_fsmonitor_commands_are_not_executed() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    git(
        dir.path(),
        &["config", "diff.external", "codeverse-must-never-run"],
    );
    git(
        dir.path(),
        &["config", "core.fsmonitor", "codeverse-must-never-run"],
    );
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    write(dir.path(), "src/app.ts", "export const app = 3;");
    assert_eq!(repo.changes(&candidate.commit, &cancel).unwrap().len(), 1);
    assert_eq!(
        repo.snapshot(&candidate.commit, &cancel, |_| {})
            .unwrap()
            .repository
            .graph
            .files
            .len(),
        2
    );
}

#[test]
fn baseline_keeps_ignore_data_and_reports_oversized_sources() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    write(dir.path(), ".gitignore", "ignored/\n");
    write(
        dir.path(),
        "ignored/not-read.ts",
        "export const ignored = 1;",
    );
    write(dir.path(), "src/large.ts", &"x".repeat(1_048_577));
    git(dir.path(), &["add", ".gitignore", "src/large.ts"]);
    git(dir.path(), &["add", "-f", "ignored/not-read.ts"]);
    git(dir.path(), &["commit", "--quiet", "-m", "Bounded fixture"]);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    let snapshot = repo.snapshot(&candidate.commit, &cancel, |_| {}).unwrap();
    assert_eq!(snapshot.repository.graph.files.len(), 2);
    assert!(snapshot
        .repository
        .graph
        .warnings
        .iter()
        .any(|w| w.contains("omitted")));
}

#[test]
fn comparison_retains_deleted_source_and_distinguishes_raw_from_normalized_content() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    fs::remove_file(dir.path().join("src/core.ts")).unwrap();
    let app = fs::read_to_string(dir.path().join("src/app.ts")).unwrap();
    write(dir.path(), "src/app.ts", &format!("{app}\r\n"));
    let review = repo.compare(&candidate, &cancel, |_| {}).unwrap();
    assert_eq!(review.baseline.repository.graph.files.len(), 2);
    assert_eq!(review.current.graph.files.len(), 1);
    assert_eq!(
        review.current.graph.dependencies[0].kind,
        DependencyKind::Unresolved
    );
    assert!(review
        .baseline
        .repository
        .preview("src/core.ts")
        .unwrap()
        .contains("value = 1"));
    assert!(review
        .changes
        .iter()
        .any(|c| c.path == "src/core.ts" && c.status == "D"));
    let app_before = review
        .baseline
        .repository
        .graph
        .files
        .iter()
        .find(|f| f.id == "src/app.ts")
        .unwrap();
    assert_ne!(
        app_before.content_hash,
        review.current.graph.files[0].content_hash
    );
    assert!(review.warnings.is_empty());
    let old = repo.inspect("HEAD", &cancel).unwrap();
    git(dir.path(), &["add", "."]);
    git(dir.path(), &["commit", "--quiet", "-m", "Changed HEAD"]);
    assert!(repo
        .compare(&old, &cancel, |_| {})
        .err()
        .unwrap()
        .contains("HEAD changed"));
}

#[test]
fn crlf_only_changes_have_equal_normalized_hashes_and_cancel_stops_a_snapshot() {
    let dir = fixture();
    let cancel = AtomicBool::new(false);
    let repo = LocalGit::open(dir.path(), &cancel).unwrap();
    let candidate = repo.inspect("HEAD", &cancel).unwrap();
    write(dir.path(), "src/core.ts", "export const value = 1;\n");
    git(dir.path(), &["add", "."]);
    git(
        dir.path(),
        &["commit", "--quiet", "-m", "Line ending fixture"],
    );
    let current_candidate = repo.inspect("HEAD", &cancel).unwrap();
    write(dir.path(), "src/core.ts", "export const value = 1;\r\n");
    let review = repo.compare(&current_candidate, &cancel, |_| {}).unwrap();
    let before = review
        .baseline
        .repository
        .graph
        .files
        .iter()
        .find(|f| f.id == "src/core.ts")
        .unwrap();
    let after = review
        .current
        .graph
        .files
        .iter()
        .find(|f| f.id == "src/core.ts")
        .unwrap();
    assert_eq!(before.normalized_hash, after.normalized_hash);
    assert_ne!(before.content_hash, after.content_hash);
    let aborted = AtomicBool::new(false);
    let result = repo.snapshot(&candidate.commit, &aborted, |_| {
        aborted.store(true, std::sync::atomic::Ordering::Relaxed)
    });
    assert_eq!(result.err().unwrap(), "Scan cancelled");
}
