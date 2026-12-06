mod audit;
mod guardian;
mod review;
mod semantic;
mod watching;
use codeverse_core::{Graph, Preview, Repository, ScanProgress};
use notify::RecommendedWatcher;
use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, State};

type ActiveScan = Arc<Mutex<Option<(String, Arc<AtomicBool>)>>>;
#[derive(Default)]
struct Session {
    repository: Mutex<Option<Arc<Repository>>>,
    active: ActiveScan,
    watcher: Mutex<Option<RecommendedWatcher>>,
    watching: AtomicBool,
    review: review::ReviewSession,
    guardian: Mutex<Option<guardian::Snapshot>>,
    semantic: Mutex<Option<semantic::Snapshot>>,
    audit: Mutex<Option<audit::Snapshot>>,
}

struct ScanLease {
    id: String,
    cancel: Arc<AtomicBool>,
    active: ActiveScan,
}
impl Drop for ScanLease {
    fn drop(&mut self) {
        if let Ok(mut active) = self.active.lock() {
            if active.as_ref().is_some_and(|(id, _)| id == &self.id) {
                *active = None;
            }
        }
    }
}
fn begin(session: &Session, id: String) -> Result<ScanLease, String> {
    if id.len() > 128 {
        return Err("Invalid scan request ID".into());
    }
    let mut active = session.active.lock().map_err(|_| "Scan lock unavailable")?;
    if active.is_some() {
        return Err("Another scan is already running".into());
    }
    let cancel = Arc::new(AtomicBool::new(false));
    *active = Some((id.clone(), cancel.clone()));
    Ok(ScanLease {
        id,
        cancel,
        active: session.active.clone(),
    })
}

fn publish(session: &Session, lease: &ScanLease, repository: Repository) -> Result<(), String> {
    let _guard = session.active.lock().map_err(|_| "Scan lock unavailable")?;
    if lease.cancel.load(Ordering::Relaxed) {
        return Err("Scan cancelled".into());
    }
    session.review.clear()?;
    *session.audit.lock().map_err(|_| "Audit lock unavailable")? = None;
    *session
        .semantic
        .lock()
        .map_err(|_| "Semantic lock unavailable")? = None;
    *session
        .guardian
        .lock()
        .map_err(|_| "Guardian lock unavailable")? = None;
    *session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")? = Some(Arc::new(repository));
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    request_id: String,
    #[serde(flatten)]
    progress: ScanProgress,
}

async fn analyze(
    root: std::path::PathBuf,
    session: State<'_, Session>,
    app: tauri::AppHandle,
    lease: ScanLease,
) -> Result<Graph, String> {
    let cancel = lease.cancel.clone();
    let request_id = lease.id.clone();
    let emitter = app.clone();
    let repository = tauri::async_runtime::spawn_blocking(move || {
        Repository::scan_with(root, &cancel, |progress| {
            let _ = emitter.emit_to(
                "main",
                "scan-progress",
                ProgressEvent {
                    request_id: request_id.clone(),
                    progress,
                },
            );
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut graph = repository.graph.clone();
    if lease.cancel.load(Ordering::Relaxed) {
        return Err("Scan cancelled".into());
    }
    if session.watching.load(Ordering::Relaxed) {
        match watching::start(app, std::path::Path::new(&graph.root)) {
            Ok(watcher) => {
                let mut active_watcher = session
                    .watcher
                    .lock()
                    .map_err(|_| "Watcher lock unavailable")?;
                if session.watching.load(Ordering::Relaxed) {
                    *active_watcher = Some(watcher);
                }
            }
            Err(error) => {
                graph
                    .warnings
                    .push(format!("Automatic watching stopped: {error}"));
                session.watching.store(false, Ordering::Relaxed);
                *session
                    .watcher
                    .lock()
                    .map_err(|_| "Watcher lock unavailable")? = None;
            }
        }
    }
    publish(&session, &lease, repository)?;
    Ok(graph)
}

#[tauri::command]
async fn open_repository(
    request_id: String,
    recent_root: Option<String>,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<Option<Graph>, String> {
    let lease = begin(&session, request_id)?;
    let mut picker = rfd::AsyncFileDialog::new().set_title("Choose a repository to explore");
    // A remembered location seeds the picker. The operating-system confirmation still authorizes the scan.
    if let Some(root) = recent_root
        .map(std::path::PathBuf::from)
        .filter(|path| path.is_absolute() && path.is_dir())
    {
        picker = picker.set_directory(root);
    }
    let folder = picker.pick_folder().await;
    match folder {
        Some(folder) => analyze(folder.path().to_owned(), session, app, lease)
            .await
            .map(Some),
        None => Ok(None),
    }
}
#[tauri::command]
async fn rescan_repository(
    request_id: String,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<Graph, String> {
    let root = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .as_ref()
        .ok_or("Choose a repository first")?
        .graph
        .root
        .clone();
    let lease = begin(&session, request_id)?;
    analyze(root.into(), session, app, lease).await
}
#[tauri::command]
fn cancel_scan(request_id: String, session: State<'_, Session>) -> Result<(), String> {
    if let Some((id, cancel)) = session
        .active
        .lock()
        .map_err(|_| "Scan lock unavailable")?
        .as_ref()
    {
        if id == &request_id {
            cancel.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}
#[tauri::command]
fn set_watching(
    enabled: bool,
    session: State<'_, Session>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let watcher = if enabled {
        let repository = session
            .repository
            .lock()
            .map_err(|_| "Session lock unavailable")?;
        let repository = repository.as_ref().ok_or("Choose a repository first")?;
        Some(watching::start(
            app,
            std::path::Path::new(&repository.graph.root),
        )?)
    } else {
        None
    };
    let mut active_watcher = session
        .watcher
        .lock()
        .map_err(|_| "Watcher lock unavailable")?;
    session.watching.store(enabled, Ordering::Relaxed);
    *active_watcher = watcher;
    Ok(())
}
#[tauri::command]
async fn read_file(id: String, session: State<'_, Session>) -> Result<String, String> {
    let repository = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .clone()
        .ok_or("Choose a repository first")?;
    tauri::async_runtime::spawn_blocking(move || repository.preview(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_preview(id: String, session: State<'_, Session>) -> Result<Preview, String> {
    let repository = session
        .repository
        .lock()
        .map_err(|_| "Session lock unavailable")?
        .clone()
        .ok_or("Choose a repository first")?;
    tauri::async_runtime::spawn_blocking(move || repository.preview_checked(&id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_report(
    content: String,
    format: String,
    report_kind: Option<String>,
) -> Result<bool, String> {
    if !matches!(format.as_str(), "json" | "md") || content.len() > 8 * 1_048_576 {
        return Err("Unsupported or oversized CodeVerse report".into());
    }
    let kind = report_kind.as_deref().unwrap_or("impact");
    if !matches!(
        kind,
        "impact" | "review" | "guardian" | "semantic" | "audit"
    ) {
        return Err("Unsupported report kind".into());
    }
    let filename = format!("codeverse-{kind}.{format}");
    let file = rfd::AsyncFileDialog::new()
        .set_title(if kind == "guardian" {
            "Save Architecture Guardian report"
        } else if kind == "review" {
            "Save CodeVerse review report"
        } else if kind == "semantic" {
            "Save Semantic Intelligence report"
        } else if kind == "audit" {
            "Save CodeVerse change audit"
        } else {
            "Save Impact Radar report"
        })
        .set_file_name(&filename)
        .add_filter("CodeVerse report", &[&format])
        .save_file()
        .await;
    let Some(file) = file else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(file.path(), content).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(true)
}
#[tauri::command]
async fn save_svg(svg: String) -> Result<bool, String> {
    if svg.len() > 8 * 1_048_576 || !svg.starts_with("<svg ") {
        return Err("Invalid or oversized SVG export".into());
    }
    let file = rfd::AsyncFileDialog::new()
        .set_title("Export architecture as SVG")
        .set_file_name("codeverse-architecture.svg")
        .add_filter("SVG image", &["svg"])
        .save_file()
        .await;
    let Some(file) = file else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(file.path(), svg).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(true)
}
pub fn run() {
    tauri::Builder::default()
        .manage(Session::default())
        .invoke_handler(tauri::generate_handler![
            open_repository,
            rescan_repository,
            read_file,
            read_preview,
            cancel_scan,
            set_watching,
            save_svg,
            save_report,
            review::inspect_baseline,
            review::compare_baseline,
            review::read_review_source,
            guardian::run_guardian,
            guardian::read_guardian_source,
            semantic::run_semantics,
            semantic::read_semantic_source,
            audit::inspect_audit_policy,
            audit::run_audit,
            audit::read_audit_source
        ])
        .run(tauri::generate_context!())
        .expect("Unable to run CodeVerse");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancelled_scan_cannot_replace_previous_repository() {
        let old = tempfile::tempdir().unwrap();
        let next = tempfile::tempdir().unwrap();
        std::fs::write(old.path().join("old.ts"), "export {};").unwrap();
        std::fs::write(next.path().join("new.ts"), "export {};").unwrap();
        let session = Session::default();
        let lease = begin(&session, "first".into()).unwrap();
        publish(&session, &lease, Repository::scan(old.path()).unwrap()).unwrap();
        drop(lease);
        let lease = begin(&session, "second".into()).unwrap();
        lease.cancel.store(true, Ordering::Relaxed);
        assert_eq!(
            publish(&session, &lease, Repository::scan(next.path()).unwrap()).unwrap_err(),
            "Scan cancelled"
        );
        assert_eq!(
            session
                .repository
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .graph
                .files[0]
                .id,
            "old.ts"
        );
    }
    #[test]
    fn leases_reject_overlap_and_release_on_error_or_drop() {
        let session = Session::default();
        let first = begin(&session, "first".into()).unwrap();
        assert!(begin(&session, "second".into()).is_err());
        first.cancel.store(true, Ordering::Relaxed);
        drop(first);
        assert!(begin(&session, "second".into()).is_ok());
    }
}
