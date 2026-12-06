use crate::{begin, semantic::approved, ProgressEvent, Session};
use codeverse_core::{
    audit::{self, Options},
    git::{GitSnapshot, LocalGit},
    Preview, Repository,
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::{atomic::Ordering, Arc},
};
use tauri::{Emitter, State};

const POLICY: &str = "codeverse.rules.json";

pub(super) struct Snapshot {
    id: String,
    current: Arc<Repository>,
    baseline: Option<Arc<GitSnapshot>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyReview {
    current_fingerprint: String,
    baseline_fingerprint: Option<String>,
    baseline_commit: Option<String>,
}

#[derive(Serialize)]
pub struct AuditRun {
    id: String,
    report: Value,
    markdown: String,
}

fn root(session: &Session) -> Result<String, String> {
    session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .as_ref()
        .map(|repository| repository.graph.root.clone())
        .ok_or_else(|| "Choose a repository first".into())
}

#[tauri::command]
pub async fn inspect_audit_policy(
    baseline_token: Option<String>,
    session: State<'_, Session>,
) -> Result<PolicyReview, String> {
    let root = root(&session)?;
    let baseline = baseline_token
        .map(|token| approved(&session, &token, &root))
        .transpose()?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok(PolicyReview {
            current_fingerprint: audit::current_policy_fingerprint(Path::new(&root), POLICY)?,
            baseline_fingerprint: baseline.as_ref().and_then(|context| {
                audit::policy_fingerprint(&context.snapshot.repository, POLICY).ok()
            }),
            baseline_commit: baseline.map(|context| context.commit),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditScope {
    baseline_token: Option<String>,
    current_fingerprint: String,
    baseline_fingerprint: Option<String>,
    file_only: bool,
    include_type_only: bool,
}

#[tauri::command]
pub async fn run_audit(
    request_id: String,
    scope: AuditScope,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<AuditRun, String> {
    let lease = begin(&session, request_id)?;
    let root = root(&session)?;
    if session.watching.load(Ordering::Relaxed) {
        return Err("Pause automatic refresh before auditing".into());
    }
    let baseline = scope
        .baseline_token
        .as_ref()
        .map(|token| approved(&session, token, &root))
        .transpose()?;
    let runtime = crate::semantic::runtime(&app)?;
    let id = lease.id.clone();
    let progress_id = id.clone();
    let cancel = lease.cancel.clone();
    let (current, baseline, report, markdown) = tauri::async_runtime::spawn_blocking(move || {
        let options = Options {
            config: POLICY,
            runtime: (!scope.file_only).then_some(runtime.as_path()),
            include_type_only: scope.include_type_only,
        };
        let progress = |progress| {
            let _ = app.emit_to(
                "main",
                "scan-progress",
                ProgressEvent {
                    request_id: progress_id.clone(),
                    progress,
                },
            );
        };
        let (current, baseline, report) = if let Some(baseline) = baseline {
            let git = LocalGit::open(&root, &cancel)?;
            let review = git.compare(&baseline.candidate, &cancel, progress)?;
            let report = audit::evaluate_review(&review, options, &cancel)?;
            if git.inspect("HEAD", &cancel)?.commit != baseline.candidate.head {
                return Err("HEAD changed during the audit. Review the baseline again.".into());
            }
            (review.current, Some(review.baseline), report)
        } else {
            let current = Repository::scan_with(&root, &cancel, progress)?;
            let report = audit::evaluate(
                None,
                &current,
                None,
                &json!({
                    "paths": [], "totalPaths": 0, "truncated": false,
                }),
                0,
                options,
                &cancel,
            )?;
            (current, None, report)
        };
        if report["policy"]["currentFingerprint"].as_str() != Some(&scope.current_fingerprint)
            || report["policy"]["baselineFingerprint"].as_str()
                != scope.baseline_fingerprint.as_deref()
            || audit::current_policy_fingerprint(Path::new(&root), POLICY)?
                != scope.current_fingerprint
        {
            return Err("Policy changed after approval. Review the policy again.".into());
        }
        audit::validate_report_size(&report)?;
        let markdown = audit::markdown(&report);
        if markdown.len() > 8 * 1024 * 1024 {
            return Err("Audit Markdown exceeds the export limit".into());
        }
        Ok::<_, String>((current, baseline, report, markdown))
    })
    .await
    .map_err(|e| e.to_string())??;
    let _active = session.active.lock().map_err(|_| "Scan lock unavailable")?;
    if lease.cancel.load(Ordering::Relaxed) {
        return Err("Scan cancelled".into());
    }
    *session.audit.lock().map_err(|_| "Audit lock unavailable")? = Some(Snapshot {
        id: id.clone(),
        current: Arc::new(current),
        baseline: baseline.map(Arc::new),
    });
    Ok(AuditRun {
        id,
        report,
        markdown,
    })
}

#[tauri::command]
pub async fn read_audit_source(
    run_id: String,
    side: String,
    id: String,
    session: State<'_, Session>,
) -> Result<Preview, String> {
    let (current, baseline) = {
        let snapshot = session.audit.lock().map_err(|_| "Audit lock unavailable")?;
        let snapshot = snapshot
            .as_ref()
            .filter(|snapshot| snapshot.id == run_id)
            .ok_or("Audit evidence expired. Run the audit again.")?;
        (snapshot.current.clone(), snapshot.baseline.clone())
    };
    tauri::async_runtime::spawn_blocking(move || match side.as_str() {
        "baseline" => baseline
            .ok_or("Baseline unavailable")?
            .repository
            .preview_checked(&id),
        "current" => current.preview_checked(&id),
        _ => Err("Choose baseline or current source".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}
