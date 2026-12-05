use crate::{begin, publish, review::BaselineContext, ProgressEvent, Session};
use codeverse_core::{
    guardian::{GuardianReport, Ruleset},
    Graph, Preview, Repository,
};
use serde::Serialize;
use std::sync::Arc;
use tauri::{Emitter, State};

pub(super) struct Snapshot {
    id: String,
    current: Arc<Repository>,
    baseline: Option<BaselineContext>,
}
#[derive(Serialize)]
pub struct GuardianRun {
    id: String,
    current: Graph,
    report: GuardianReport,
}

#[tauri::command]
pub async fn run_guardian(
    request_id: String,
    baseline_token: Option<String>,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<GuardianRun, String> {
    let lease = begin(&session, request_id)?;
    let root = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .as_ref()
        .map(|r| r.graph.root.clone())
        .ok_or("Choose a repository first")?;
    if session.watching.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Pause automatic refresh before checking architecture".into());
    }
    let baseline = if let Some(token) = baseline_token {
        let from_review = session.review.baseline(&token)?;
        let previous = {
            let last = session
                .guardian
                .lock()
                .map_err(|_| "Guardian lock unavailable")?;
            last.as_ref()
                .filter(|r| r.id == token)
                .and_then(|r| r.baseline.clone())
        };
        let context = from_review
            .or(previous)
            .ok_or("The reviewed baseline expired; compare it again in Change Intelligence")?;
        if context.root != root {
            return Err("The baseline belongs to another repository".into());
        }
        Some(context)
    } else {
        None
    };
    let baseline_task = baseline.clone();
    let cancel = lease.cancel.clone();
    let progress_id = lease.id.clone();
    let (current, report) = tauri::async_runtime::spawn_blocking(move || {
        let rules = Ruleset::read(&root, "codeverse.rules.json")?;
        let current = Repository::scan_with(&root, &cancel, |progress| {
            let _ = app.emit_to(
                "main",
                "scan-progress",
                ProgressEvent {
                    request_id: progress_id.clone(),
                    progress,
                },
            );
        })?;
        let mut report = rules.evaluate(
            &current.graph,
            baseline_task.as_ref().map(|b| &b.snapshot.repository.graph),
            &cancel,
        )?;
        report.baseline_commit = baseline_task.map(|b| b.commit);
        Ok::<_, String>((current, report))
    })
    .await
    .map_err(|e| e.to_string())??;
    let response = GuardianRun {
        id: lease.id.clone(),
        current: current.graph.clone(),
        report,
    };
    publish(&session, &lease, current)?;
    let current = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .clone()
        .ok_or("Repository unavailable")?;
    *session
        .guardian
        .lock()
        .map_err(|_| "Guardian lock unavailable")? = Some(Snapshot {
        id: lease.id.clone(),
        current,
        baseline,
    });
    Ok(response)
}

#[tauri::command]
pub async fn read_guardian_source(
    run_id: String,
    id: String,
    session: State<'_, Session>,
) -> Result<Preview, String> {
    let repository = {
        let last = session
            .guardian
            .lock()
            .map_err(|_| "Guardian lock unavailable")?;
        last.as_ref()
            .filter(|r| r.id == run_id)
            .map(|r| r.current.clone())
            .ok_or("Check expired after refresh; run Guardian again")?
    };
    tauri::async_runtime::spawn_blocking(move || repository.preview_checked(&id))
        .await
        .map_err(|e| e.to_string())?
}
