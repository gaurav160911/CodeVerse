//! Offline compiler worker, fed only bounded manifest-authorized source/config data.
use crate::{checkpoint, content_hash, git::process::run_as, read_bounded, Repository};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::AtomicBool,
};

pub fn development_runtime() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../semantic-runtime")
}

impl Repository {
    pub fn semantic_input(&self, cancel: &AtomicBool) -> Result<Value, String> {
        let mut files = Vec::new();
        let mut configs = BTreeMap::new();
        let mut pending = BTreeSet::new();
        for file in &self.graph.files {
            checkpoint(cancel)?;
            let preview = self.preview_checked(&file.id)?;
            if preview.changed_since_scan {
                return Err(
                    "Source changed since scanning; rescan before semantic analysis".into(),
                );
            }
            files.push(json!({"id":file.id,"content":preview.content}));
            let mut parent = Path::new(&file.id).parent();
            while let Some(dir) = parent {
                for name in ["tsconfig.json", "jsconfig.json"] {
                    let relative = dir.join(name);
                    if self.root.join(&relative).is_file() {
                        pending.insert(relative);
                    }
                }
                parent = dir.parent();
            }
        }
        while let Some(relative) = pending.pop_first() {
            checkpoint(cancel)?;
            let full = self.root.join(&relative);
            let canonical = full.canonicalize().map_err(|e| e.to_string())?;
            if !canonical.starts_with(&self.root)
                || fs::symlink_metadata(&full)
                    .map_err(|e| e.to_string())?
                    .file_type()
                    .is_symlink()
            {
                return Err("Semantic config leaves the selected repository".into());
            }
            let id = canonical
                .strip_prefix(&self.root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            if configs.contains_key(&id) {
                continue;
            }
            if configs.len() >= 128 {
                return Err("Semantic config manifest limit reached".into());
            }
            if fs::metadata(&canonical).map_err(|e| e.to_string())?.len() > 65536 {
                return Err("Semantic config exceeds 64 KiB".into());
            }
            let text = read_bounded(&canonical)?;
            if text.len() > 65536 {
                return Err("Semantic config exceeds 64 KiB".into());
            }
            if let Ok(config) = json5::from_str::<Value>(&text) {
                let extends = config.get("extends");
                let bases: Vec<&str> = match extends {
                    Some(Value::String(s)) => vec![s],
                    Some(Value::Array(values)) => values.iter().filter_map(Value::as_str).collect(),
                    _ => vec![],
                };
                for base in bases {
                    if base.starts_with('.') && !base.contains(['\\', ':']) {
                        let mut target = relative.parent().unwrap_or(Path::new("")).join(base);
                        if !self.root.join(&target).is_file() {
                            target = target.with_extension("json");
                        }
                        if self.root.join(&target).is_file() {
                            pending.insert(target);
                        }
                    }
                }
            }
            configs.insert(id, text);
        }
        Ok(
            json!({"schemaVersion":1,"snapshotId":self.graph.snapshot_id,"files":files,"configs":configs}),
        )
    }

    pub fn semantics(&self, runtime: &Path, cancel: &AtomicBool) -> Result<Value, String> {
        let input = self.semantic_input(cancel)?;
        let runtime=runtime.canonicalize().map_err(|_|"Offline semantic runtime unavailable; prepare it with npm run semantic:prepare. File graph remains available.")?;
        let metadata: Value = serde_json::from_slice(
            &fs::read(runtime.join("runtime.json")).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        if metadata["typescript"] != "5.9.3" || metadata["node"] != "25.8.1" {
            return Err("Unsupported compiler runtime".into());
        }
        let executable = if cfg!(windows) { "node.exe" } else { "node" };
        for name in [executable, "worker.cjs", "typescript.cjs"] {
            checkpoint(cancel)?;
            let bytes = fs::read(runtime.join(name)).map_err(|e| e.to_string())?;
            use sha2::{Digest, Sha256};
            let digest = Sha256::digest(&bytes)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>();
            if metadata["hashes"][name] != digest {
                return Err("Semantic runtime integrity mismatch; prepare it again".into());
            }
        }
        // Node's module loader does not accept Windows verbatim path prefixes.
        let display = runtime.to_string_lossy();
        let loader_runtime = PathBuf::from(display.strip_prefix(r"\\?\").unwrap_or(&display));
        let mut command = Command::new(runtime.join(executable));
        command
            .current_dir(&runtime)
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .arg("--permission")
            .arg(format!("--allow-fs-read={}", loader_runtime.display()))
            .arg("--max-old-space-size=256")
            .arg(loader_runtime.join("worker.cjs"));
        let bytes = run_as(
            command,
            serde_json::to_vec(&input).map_err(|e| e.to_string())?,
            8 * 1024 * 1024,
            cancel,
            "semantic worker",
        )?;
        let mut result: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        if result["schemaVersion"] != 1
            || result["snapshotId"] != self.graph.snapshot_id
            || result["engine"]["version"] != "5.9.3"
        {
            return Err("Invalid semantic worker response".into());
        }
        let ids: BTreeSet<_> = self.graph.files.iter().map(|f| f.id.as_str()).collect();
        for (key, cap) in [
            ("symbols", 10000),
            ("relations", 50000),
            ("modules", 50000),
            ("exports", 10000),
            ("diagnostics", 200),
        ] {
            let rows = result[key]
                .as_array()
                .ok_or("Invalid semantic result collection")?;
            if rows.len() > cap {
                return Err("Semantic result budget exceeded".into());
            }
            for row in rows {
                if let Some(file) = row["file"].as_str() {
                    if !ids.contains(file) {
                        return Err("Semantic evidence leaves approved manifest".into());
                    }
                }
            }
        }
        result["sourceWarnings"] = json!(self.graph.warnings.len());
        if !self.graph.warnings.is_empty() {
            result["status"] = json!("incomplete");
        }
        result["inputFingerprint"] = json!(content_hash(
            &serde_json::to_string(&input).map_err(|e| e.to_string())?
        ));
        checkpoint(cancel)?;
        Ok(result)
    }
}

/// Public export/signature candidates, with each snapshot's own evidence.
pub fn api_diff(before: &Value, after: &Value) -> Value {
    let index = |report: &Value| -> BTreeMap<(String, String), Value> {
        report["exports"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|row| {
                Some((
                    (
                        row["exportFile"].as_str()?.into(),
                        row["name"].as_str()?.into(),
                    ),
                    row.clone(),
                ))
            })
            .collect()
    };
    let old = index(before);
    let new = index(after);
    let keys: BTreeSet<_> = old.keys().chain(new.keys()).cloned().collect();
    let mut changes = Vec::new();
    let mut total = 0;
    for key in keys {
        let a = old.get(&key);
        let b = new.get(&key);
        let kind = match (a, b) {
            (None, Some(_)) => Some("added"),
            (Some(_), None) => Some("removed"),
            (Some(a), Some(b)) if a["signature"] != b["signature"] => Some("signature-changed"),
            _ => None,
        };
        if let Some(kind) = kind {
            total += 1;
            if changes.len() < 250 {
                changes.push(json!({"kind":kind,"file":key.0,"name":key.1,"before":a,"after":b,"compatibility":"candidate-review"}));
            }
        }
    }
    json!({"schemaVersion":1,"baselineSnapshotId":before["snapshotId"],"currentSnapshotId":after["snapshotId"],"baselineStatus":before["status"],"currentStatus":after["status"],"totalChanges":total,"truncated":total>changes.len(),"changes":changes})
}
