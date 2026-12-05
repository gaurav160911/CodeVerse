use codeverse_core::{
    semantic::{api_diff, development_runtime},
    Repository,
};
use std::{fs, sync::atomic::AtomicBool};
#[test]
fn manifest_detects_stale_source_and_normalizes_local_config_inheritance() {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("src")).unwrap();
    fs::create_dir(dir.path().join("config")).unwrap();
    fs::write(dir.path().join("src/a.ts"), "export const a=1;").unwrap();
    fs::write(
        dir.path().join("tsconfig.json"),
        r#"{"extends":"./config/../base.json"}"#,
    )
    .unwrap();
    fs::write(dir.path().join("base.json"), "{}").unwrap();
    let repo = Repository::scan(dir.path()).unwrap();
    let cancel = AtomicBool::new(false);
    let input = repo.semantic_input(&cancel).unwrap();
    assert!(input["configs"].get("base.json").is_some());
    assert_eq!(input["files"].as_array().unwrap().len(), 1);
    fs::write(dir.path().join("src/a.ts"), "export const a=2;").unwrap();
    assert!(repo
        .semantic_input(&cancel)
        .unwrap_err()
        .contains("Source changed"));
    assert!(repo
        .semantic_input(&AtomicBool::new(true))
        .unwrap_err()
        .contains("cancelled"));
}
#[test]
fn api_difference_uses_export_identity_not_snapshot_scoped_symbol_ids() {
    let old = serde_json::json!({"snapshotId":"old","status":"complete","exports":[{"exportFile":"a.ts","name":"gone","signature":"number"},{"exportFile":"a.ts","name":"stable","signature":"number","target":"old-id"},{"exportFile":"a.ts","name":"changed","signature":"string"}]});
    let new = serde_json::json!({"snapshotId":"new","status":"incomplete","exports":[{"exportFile":"a.ts","name":"added","signature":"number"},{"exportFile":"a.ts","name":"stable","signature":"number","target":"new-id"},{"exportFile":"a.ts","name":"changed","signature":"boolean"}]});
    let diff = api_diff(&old, &new);
    assert_eq!(diff["totalChanges"], 3);
    assert_eq!(diff["currentStatus"], "incomplete");
    assert!(!diff.to_string().contains("stable"));
}
#[test]
#[ignore = "Requires prepared pinned offline semantic runtime"]
fn offline_worker_roundtrip_preserves_evidence_and_honors_cancellation() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(
        dir.path().join("a.ts"),
        "export function add(x:number){return x+1;}",
    )
    .unwrap();
    fs::write(
        dir.path().join("b.ts"),
        "import {add} from './a'; export const result=add(2);",
    )
    .unwrap();
    let repo = Repository::scan(dir.path()).unwrap();
    let result = repo
        .semantics(&development_runtime(), &AtomicBool::new(false))
        .unwrap();
    assert_eq!(result["status"], "complete");
    assert_eq!(result["snapshotId"], repo.graph.snapshot_id);
    assert!(result["relations"]
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["kind"] == "call" && e["resolution"] == "compiler-resolved"));
    let cancelled = AtomicBool::new(false);
    std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(100));
            cancelled.store(true, std::sync::atomic::Ordering::Relaxed);
        });
        assert!(repo
            .semantics(&development_runtime(), &cancelled)
            .unwrap_err()
            .contains("cancelled"));
    });
}
