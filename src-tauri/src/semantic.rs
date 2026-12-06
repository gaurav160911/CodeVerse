use crate::{begin, publish, review::BaselineContext, Session};
use codeverse_core::{semantic::api_diff, Graph, Preview, Repository};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;
use tauri::{Manager, State};

pub(super) fn runtime(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let packaged = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("semantic-runtime");
    if cfg!(debug_assertions) && !packaged.exists() {
        return Ok(codeverse_core::semantic::development_runtime());
    }
    Ok(packaged)
}

pub(super) struct Snapshot {
    pub(super) id: String,
    pub(super) current: Arc<Repository>,
    pub(super) baseline: Option<BaselineContext>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticRun {
    id: String,
    current: Graph,
    report: Value,
    baseline_report: Option<Value>,
    api_diff: Option<Value>,
    baseline_commit: Option<String>,
}

pub(super) fn approved(
    session: &Session,
    token: &str,
    root: &str,
) -> Result<BaselineContext, String> {
    let reviewed = session.review.baseline(token)?;
    let guardian = session
        .guardian
        .lock()
        .map_err(|_| "Guardian lock unavailable")?
        .as_ref()
        .filter(|s| s.id == token)
        .and_then(|s| s.baseline.clone());
    let semantic = session
        .semantic
        .lock()
        .map_err(|_| "Semantic lock unavailable")?
        .as_ref()
        .filter(|s| s.id == token)
        .and_then(|s| s.baseline.clone());
    let context = reviewed
        .or(guardian)
        .or(semantic)
        .ok_or("Reviewed baseline expired; compare it again")?;
    if context.root != root {
        return Err("Baseline belongs to another repository".into());
    }
    Ok(context)
}
#[tauri::command]
pub async fn run_semantics(
    request_id: String,
    baseline_token: Option<String>,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<SemanticRun, String> {
    let lease = begin(&session, request_id)?;
    let root = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .as_ref()
        .map(|r| r.graph.root.clone())
        .ok_or("Choose a repository first")?;
    if session.watching.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Pause automatic refresh before semantic analysis".into());
    }
    let baseline = baseline_token
        .map(|token| approved(&session, &token, &root))
        .transpose()?;
    let task_baseline = baseline.clone();
    let cancel = lease.cancel.clone();
    let runtime = runtime(&app)?;
    let (current, report, before) = tauri::async_runtime::spawn_blocking(move || {
        let current = Repository::scan_with(root, &cancel, |_| {})?;
        let report = current.semantics(&runtime, &cancel)?;
        let before = task_baseline
            .as_ref()
            .map(|b| b.snapshot.repository.semantics(&runtime, &cancel))
            .transpose()?;
        Ok::<_, String>((current, report, before))
    })
    .await
    .map_err(|e| e.to_string())??;
    let response = SemanticRun {
        id: lease.id.clone(),
        current: current.graph.clone(),
        api_diff: before.as_ref().map(|before| api_diff(before, &report)),
        baseline_commit: baseline.as_ref().map(|b| b.commit.clone()),
        report,
        baseline_report: before,
    };
    publish(&session, &lease, current)?;
    let current = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .clone()
        .ok_or("Repository unavailable")?;
    *session
        .semantic
        .lock()
        .map_err(|_| "Semantic lock unavailable")? = Some(Snapshot {
        id: lease.id.clone(),
        current,
        baseline,
    });
    Ok(response)
}
#[tauri::command]
pub async fn read_semantic_source(
    run_id: String,
    side: String,
    id: String,
    session: State<'_, Session>,
) -> Result<Preview, String> {
    let (current, baseline) = {
        let last = session
            .semantic
            .lock()
            .map_err(|_| "Semantic lock unavailable")?;
        let snapshot = last
            .as_ref()
            .filter(|s| s.id == run_id)
            .ok_or("Semantic source expired; analyze again")?;
        match side.as_str() {
            "current" => (Some(snapshot.current.clone()), None),
            "baseline" => (
                None,
                Some(
                    snapshot
                        .baseline
                        .as_ref()
                        .map(|b| b.snapshot.clone())
                        .ok_or("Baseline unavailable")?,
                ),
            ),
            _ => return Err("Invalid source snapshot".into()),
        }
    };
    tauri::async_runtime::spawn_blocking(move || match (current, baseline) {
        (Some(repo), _) => repo.preview_checked(&id),
        (_, Some(baseline)) => baseline.repository.preview_checked(&id),
        _ => Err("Source unavailable".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}
