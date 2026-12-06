use super::{validate_commit, LocalGit};
use crate::{
    adapters, checkpoint, supported, Language, Repository, ScanProgress, EXCLUDED, MAX_FILE_BYTES,
};
use std::{fs, path::Path, sync::atomic::AtomicBool};
use tempfile::TempDir;

/// Owns the isolated materialization for manifest-restricted baseline previews.
/// Only supported source/config/ignore data is written; executable bits are discarded.
pub struct GitSnapshot {
    pub repository: Repository,
    _directory: TempDir,
}

struct Blob {
    oid: String,
    path: String,
    cap: usize,
}

fn eligible(path: &str) -> bool {
    let pieces: Vec<_> = path.split('/').collect();
    !path.contains(['\\', ':', '\0'])
        && pieces
            .iter()
            .all(|p| !p.is_empty() && *p != "." && *p != "..")
        && pieces[..pieces.len().saturating_sub(1)]
            .iter()
            .all(|p| !p.starts_with('.') && !EXCLUDED.contains(p))
        && pieces
            .last()
            .is_some_and(|p| !p.starts_with('.') || *p == ".gitignore")
}

impl LocalGit {
    pub fn snapshot(
        &self,
        commit: &str,
        cancel: &AtomicBool,
        progress: impl FnMut(ScanProgress),
    ) -> Result<GitSnapshot, String> {
        self.snapshot_scoped(commit, &[], cancel, progress)
    }

    pub(crate) fn snapshot_scoped(
        &self,
        commit: &str,
        languages: &[Language],
        cancel: &AtomicBool,
        mut progress: impl FnMut(ScanProgress),
    ) -> Result<GitSnapshot, String> {
        validate_commit(commit)?;
        let tree = self.bytes(
            &["ls-tree", "-r", "-z", "--full-tree", commit],
            vec![],
            8 * 1_048_576,
            cancel,
        )?;
        let mut blobs = vec![];
        let mut skipped = 0;
        let mut source_count = 0;
        let mut excluded_by_language = 0;
        let mut unsupported = 0;
        let mut data_count = 0;
        for (index, entry) in tree
            .split(|b| *b == 0)
            .filter(|s| !s.is_empty())
            .enumerate()
        {
            checkpoint(cancel)?;
            if index >= 100_000 {
                return Err("Git tree exceeds the 100,000-entry review budget".into());
            }
            let entry =
                std::str::from_utf8(entry).map_err(|_| "Git snapshot paths must be UTF-8")?;
            let (header, path) = entry.split_once('\t').ok_or("Invalid Git tree entry")?;
            let parts: Vec<_> = header.split(' ').collect();
            if parts.len() != 3 {
                return Err("Invalid Git object header".into());
            }
            if !eligible(path) {
                if path.contains(['\\', ':']) && supported(Path::new(path)) {
                    skipped += 1;
                }
                continue;
            }
            if parts[0] == "160000" {
                skipped += 1;
                continue;
            }
            let source_language = Language::for_path(Path::new(path));
            let source = source_language.is_some();
            if source_language
                .is_some_and(|language| !languages.is_empty() && !languages.contains(&language))
            {
                excluded_by_language += 1;
                continue;
            }
            unsupported +=
                usize::from(parts[1] == "blob" && adapters::unsupported(Path::new(path)));
            let data = matches!(
                Path::new(path).file_name().and_then(|s| s.to_str()),
                Some("tsconfig.json" | "jsconfig.json" | "Cargo.toml" | ".gitignore")
            ) || path.ends_with(".json");
            if !source && !data {
                continue;
            }
            if !matches!(parts[0], "100644" | "100755") || parts[1] != "blob" {
                skipped += 1;
                continue;
            }
            if source {
                source_count += 1;
            } else {
                data_count += 1;
            }
            if source_count > 2_000 || data_count > 256 {
                return Err(
                    "Git snapshot exceeds the 2,000-source/256-config-data review budget".into(),
                );
            }
            validate_commit(parts[2])?;
            blobs.push(Blob {
                oid: parts[2].into(),
                path: path.into(),
                cap: if source {
                    MAX_FILE_BYTES as usize
                } else {
                    65_536
                },
            });
        }
        let requests = blobs
            .iter()
            .map(|b| format!("{}\n", b.oid))
            .collect::<String>()
            .into_bytes();
        let bytes = self.bytes(&["cat-file", "--batch"], requests, 40 * 1_048_576, cancel)?;
        let directory = tempfile::Builder::new()
            .prefix("codeverse-baseline-")
            .tempdir()
            .map_err(|e| e.to_string())?;
        let mut cursor = 0;
        for (index, blob) in blobs.iter().enumerate() {
            checkpoint(cancel)?;
            let tail = bytes
                .get(cursor..)
                .ok_or("Incomplete Git object response")?;
            let end = tail
                .iter()
                .position(|b| *b == b'\n')
                .ok_or("Incomplete Git object header")?;
            let header =
                std::str::from_utf8(&tail[..end]).map_err(|_| "Invalid Git object header")?;
            let fields: Vec<_> = header.split(' ').collect();
            if fields.len() != 3 || fields[0] != blob.oid || fields[1] != "blob" {
                return Err("Git object did not match the reviewed tree".into());
            }
            let size: usize = fields[2].parse().map_err(|_| "Invalid Git blob size")?;
            cursor = cursor.checked_add(end + 1).ok_or("Git size overflow")?;
            let end = cursor.checked_add(size).ok_or("Git size overflow")?;
            let content = bytes.get(cursor..end).ok_or("Incomplete Git blob")?;
            if size > blob.cap {
                skipped += 1;
            } else {
                let path = directory.path().join(&blob.path);
                fs::create_dir_all(path.parent().ok_or("Invalid Git path")?)
                    .map_err(|e| e.to_string())?;
                fs::write(path, content).map_err(|e| e.to_string())?;
            }
            if bytes.get(end) != Some(&b'\n') {
                return Err("Missing Git object terminator".into());
            }
            cursor = end + 1;
            progress(ScanProgress {
                phase: "baseline-materializing".into(),
                completed: index + 1,
                total: blobs.len(),
                current_file: Some(blob.path.clone()),
            });
        }
        if cursor != bytes.len() {
            return Err("Unexpected trailing Git object data".into());
        }
        let mut repository =
            Repository::scan_scoped(directory.path(), languages, cancel, |mut p| {
                p.phase = format!("baseline-{}", p.phase);
                progress(p);
            })?;
        repository.graph.name = self
            .root
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        repository.graph.root = format!("git-baseline:{commit}");
        repository.graph.excluded_by_language = excluded_by_language;
        repository.graph.unsupported_source_files = unsupported;
        if skipped > 0 {
            repository.graph.warnings.push(format!(
                "Baseline omitted {skipped} symlink, submodule or oversized data entries"
            ));
        }
        Ok(GitSnapshot {
            repository,
            _directory: directory,
        })
    }
}
