use crate::{begin, publish, ProgressEvent, Session};
use codeverse_core::{
    git::{BaselineCandidate, GitSnapshot, LocalGit},
    Preview,
};

use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};

#[derive(Clone)]
struct Pending {
    root: String,
    candidate: BaselineCandidate,
}
struct Completed {
    id: String,
    baseline: Arc<GitSnapshot>,
    current: Arc<codeverse_core::Repository>,
    candidate: BaselineCandidate,
}
#[derive(Clone)]
pub(super) struct BaselineContext {
    pub snapshot: Arc<GitSnapshot>,
    pub commit: String,
    pub root: String,
    pub candidate: BaselineCandidate,
}
#[derive(Default)]
pub(super) struct ReviewSession {
    pending: Mutex<Option<Pending>>,
    completed: Mutex<Option<Completed>>,
}
impl ReviewSession {
    pub(super) fn baseline(&self, token: &str) -> Result<Option<BaselineContext>, String> {
        let completed = self
            .completed
            .lock()
            .map_err(|_| "Review lock unavailable")?;
        Ok(completed
            .as_ref()
            .filter(|r| r.id == token)
            .map(|r| BaselineContext {
                snapshot: r.baseline.clone(),
                commit: r.candidate.commit.clone(),
                root: r.current.graph.root.clone(),
                candidate: r.candidate.clone(),
            }))
    }
    pub(super) fn clear(&self) -> Result<(), String> {
        *self
            .pending
            .lock()
            .map_err(|_| "Baseline lock unavailable")? = None;
        *self
            .completed
            .lock()
            .map_err(|_| "Review lock unavailable")? = None;
        Ok(())
    }
}

type Comparison = codeverse_core::git::ReviewGraph;

fn active(session: &Session) -> Result<Arc<codeverse_core::Repository>, String> {
    session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .clone()
        .ok_or("Choose a repository first".into())
}

#[tauri::command]
pub async fn inspect_baseline(
    revision: String,
    request_id: String,
    session: State<'_, Session>,
) -> Result<BaselineCandidate, String> {
    let lease = begin(&session, request_id)?;
    let repository = active(&session)?;
    let root = repository.graph.root.clone();
    let cancel = lease.cancel.clone();
    let query_root = root.clone();
    let candidate = tauri::async_runtime::spawn_blocking(move || {
        LocalGit::open(query_root, &cancel)?.inspect(&revision, &cancel)
    })
    .await
    .map_err(|e| e.to_string())??;
    if lease.cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Scan cancelled".into());
    }
    *session
        .review
        .pending
        .lock()
        .map_err(|_| "Baseline lock unavailable")? = Some(Pending {
        root,
        candidate: candidate.clone(),
    });
    Ok(candidate)
}

#[tauri::command]
pub async fn compare_baseline(
    commit: String,
    request_id: String,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<Comparison, String> {
    let lease = begin(&session, request_id)?;
    let repository = active(&session)?;
    let pending = session
        .review
        .pending
        .lock()
        .map_err(|_| "Baseline lock unavailable")?
        .clone()
        .ok_or("Review a baseline commit before comparing")?;
    if pending.root != repository.graph.root || pending.candidate.commit != commit {
        return Err("The baseline or repository changed; review the baseline again".into());
    }
    if session.watching.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("Pause automatic refresh before comparing a baseline".into());
    }
    let candidate = pending.candidate.clone();
    let root = pending.root;
    let cancel = lease.cancel.clone();
    let progress_id = lease.id.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let git = LocalGit::open(&root, &cancel)?;
        git.compare(&candidate, &cancel, |progress| {
            let _ = app.emit_to(
                "main",
                "scan-progress",
                ProgressEvent {
                    request_id: progress_id.clone(),
                    progress,
                },
            );
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    let response = outcome.graph(lease.id.clone());
    let baseline = outcome.baseline;
    let current = outcome.current;
    publish(&session, &lease, current)?;
    let current = active(&session)?;
    *session
        .review
        .completed
        .lock()
        .map_err(|_| "Review lock unavailable")? = Some(Completed {
        id: lease.id.clone(),
        baseline: Arc::new(baseline),
        current,
        candidate: response.baseline_commit.clone(),
    });
    Ok(response)
}

#[tauri::command]
pub async fn read_review_source(
    review_id: String,
    side: String,
    id: String,
    session: State<'_, Session>,
) -> Result<Preview, String> {
    let (baseline, current) = {
        let review = session
            .review
            .completed
            .lock()
            .map_err(|_| "Review lock unavailable")?;
        let review = review
            .as_ref()
            .filter(|r| r.id == review_id)
            .ok_or("Review expired after repository refresh; compare again")?;
        (review.baseline.clone(), review.current.clone())
    };
    tauri::async_runtime::spawn_blocking(move || match side.as_str() {
        "baseline" => baseline.repository.preview_checked(&id),
        "current" => current.preview_checked(&id),
        _ => Err("Choose baseline or current source".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}
