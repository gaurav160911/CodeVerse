//! Deterministic, disposable fixtures; never reads an unrelated repository.
use codeverse_core::{Graph, Repository};
use serde_json::json;
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};

fn fixture(root: &Path, count: usize, width: usize) {
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("ignored")).unwrap();
    fs::write(root.join(".gitignore"), "ignored/\n").unwrap();
    fs::write(root.join("ignored/omit.ts"), "import './missing';").unwrap();
    for i in 0..count {
        let mut source = String::new();
        for step in 1..=width.min(count - 1) {
            let target = (i + step) % count;
            source.push_str(&format!(
                "import {{ value as v{step} }} from './f{target:04}';\n"
            ));
        }
        if i % 97 == 0 {
            source.push_str("import './missing';\n");
        }
        source.push_str(&format!("export const value = {i};\n"));
        fs::write(root.join(format!("src/f{i:04}.ts")), source).unwrap();
    }
}

fn ms(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.0
}

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let count: usize = args
        .first()
        .and_then(|v| v.parse().ok())
        .filter(|n| (2..=2001).contains(n))
        .expect("count: 2..2001");
    let width: usize = args
        .get(1)
        .and_then(|v| v.parse().ok())
        .filter(|n| (1..=32).contains(n))
        .expect("width: 1..32");
    let dir = tempfile::tempdir().unwrap();
    fixture(dir.path(), count, width);
    let mut runs = Vec::new();
    let mut graph: Option<Graph> = None;
    for run in 0..4 {
        let start = Instant::now();
        let repository = Repository::scan(dir.path()).unwrap();
        runs.push(
            json!({"kind": if run == 0 { "firstScan" } else { "warmScan" }, "ms": ms(start)}),
        );
        graph = Some(repository.graph);
    }
    // A real content edit, then a full rescan as the native watcher requests.
    fs::write(
        dir.path().join("src/f0000.ts"),
        "export const value = -1;\n",
    )
    .unwrap();
    let start = Instant::now();
    let edited = Repository::scan(dir.path()).unwrap();
    let rescan_ms = ms(start);
    assert_ne!(
        edited.graph.snapshot_id,
        graph.as_ref().unwrap().snapshot_id
    );
    // Cancel at the first parsing progress callback, not before the scan starts.
    let cancel = AtomicBool::new(false);
    let mut signalled = None;
    let start = Instant::now();
    let result = Repository::scan_with(dir.path(), &cancel, |p| {
        if p.phase == "parsing" && signalled.is_none() {
            signalled = Some(Instant::now());
            cancel.store(true, Ordering::Relaxed);
        }
    });
    let cancel_total_ms = ms(start);
    let cancel_latency_ms = signalled.map(ms);
    assert!(signalled.is_some(), "must cancel during parsing");
    assert_eq!(result.unwrap_err(), "Scan cancelled");
    let mut graph = graph.unwrap();
    graph.root = "benchmark-fixture".into();
    graph.name = format!("{count}-files-width-{width}");
    println!(
        "{}",
        json!({"schemaVersion":1,"fixture":{"generatorVersion":1,"count":count,"width":width,"seed":0},"runs":runs,"rescanMs":rescan_ms,"cancelTotalMs":cancel_total_ms,"cancelLatencyMs":cancel_latency_ms,"graph":graph})
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deterministic_fixture_has_expected_edges_cycles_and_exclusions() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        fixture(a.path(), 100, 8);
        fixture(b.path(), 100, 8);
        let graph = Repository::scan(a.path()).unwrap().graph;
        assert_eq!(
            graph.snapshot_id,
            Repository::scan(b.path()).unwrap().graph.snapshot_id
        );
        assert_eq!(graph.files.len(), 100);
        assert_eq!(
            graph
                .dependencies
                .iter()
                .filter(|d| d.target.is_some())
                .count(),
            800
        );
        assert_eq!(
            graph
                .dependencies
                .iter()
                .filter(|d| d.target.is_none())
                .count(),
            2
        );
        assert_eq!(graph.cycles[0].files.len(), 100);
        assert!(graph.warnings.is_empty());
    }
}
