use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::path::Path;
use tauri::Emitter;

#[derive(Clone, Serialize)]
pub struct ChangeNotice {
    pub root: String,
    pub error: Option<String>,
}

pub fn relevant(root: &Path, event: &Event) -> bool {
    if matches!(event.kind, EventKind::Access(_)) {
        return false;
    }
    event.paths.iter().any(|path| {
        let Ok(relative)=path.strip_prefix(root) else {return false;};
        if relative.components().any(|p| {
            let name=p.as_os_str().to_string_lossy();
            (name.starts_with('.') && !matches!(name.as_ref(),".gitignore"|".ignore")) || matches!(name.as_ref(),"node_modules"|"target"|"dist"|"build"|"coverage"|"vendor"|"__pycache__")
        }) { return false; }
        let name=path.file_name().unwrap_or_default().to_string_lossy();
        matches!(path.extension().and_then(|s|s.to_str()),Some("ts"|"tsx"|"js"|"jsx"|"mts"|"cts"|"mjs"|"cjs"|"py"|"rs"))
            || matches!(name.as_ref(),"Cargo.toml"|"codeverse.analysis.json"|"codeverse.rules.json") || name==".gitignore" || name==".ignore" || (name.ends_with(".json") && (name.starts_with("tsconfig") || name.starts_with("jsconfig")))
            // Directory rename/removal can change the graph even without a source suffix.
            || path.extension().is_none()
    })
}

pub fn start(app: tauri::AppHandle, root: &Path) -> Result<RecommendedWatcher, String> {
    create(root, move |notice| {
        let _ = app.emit_to("main", "repository-changed", notice);
    })
}

fn create(
    root: &Path,
    handler: impl Fn(ChangeNotice) + Send + 'static,
) -> Result<RecommendedWatcher, String> {
    let selected = root.to_owned();
    let root_id = root.to_string_lossy().into_owned();
    let mut watcher = RecommendedWatcher::new(
        move |event: Result<Event, notify::Error>| {
            let notice = match event {
                Ok(event) if relevant(&selected, &event) => Some(ChangeNotice {
                    root: root_id.clone(),
                    error: None,
                }),
                Err(error) => Some(ChangeNotice {
                    root: root_id.clone(),
                    error: Some(error.to_string()),
                }),
                _ => None,
            };
            if let Some(notice) = notice {
                handler(notice);
            }
        },
        Config::default().with_follow_symlinks(false),
    )
    .map_err(|e| e.to_string())?;
    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;
    Ok(watcher)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_watcher_reports_a_real_source_write() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("source.ts");
        std::fs::write(&path, "export {};").unwrap();
        let (send, receive) = std::sync::mpsc::channel();
        let canonical_root = directory.path().canonicalize().unwrap();
        let _watcher = create(&canonical_root, move |notice| {
            let _ = send.send(notice);
        })
        .unwrap();
        std::fs::write(&path, "export const updated = true;").unwrap();
        let notice = receive
            .recv_timeout(std::time::Duration::from_secs(5))
            .expect("native change event");
        assert!(notice.error.is_none());
    }
    #[test]
    fn watches_source_config_and_renames_but_not_generated_or_access_events() {
        let root = Path::new("repo");
        for name in [
            "src/app.ts",
            "tsconfig.base.json",
            ".gitignore",
            "src/new-directory",
            "src/worker.py",
            "src/lib.rs",
            "Cargo.toml",
            "codeverse.analysis.json",
        ] {
            assert!(relevant(
                root,
                &Event::new(EventKind::Any).add_path(root.join(name))
            ));
        }
        for name in [
            "node_modules/pkg/a.ts",
            "target/a.ts",
            ".git/index",
            "src/image.png",
        ] {
            assert!(!relevant(
                root,
                &Event::new(EventKind::Any).add_path(root.join(name))
            ));
        }
        assert!(!relevant(
            root,
            &Event::new(EventKind::Access(notify::event::AccessKind::Any))
                .add_path(root.join("a.ts"))
        ));
    }
}
