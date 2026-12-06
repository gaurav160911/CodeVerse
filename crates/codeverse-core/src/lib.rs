//! Read-only repository analysis. No project code or configuration is executed.
mod adapters;
mod aliases;
pub use adapters::{Language, LanguageCoverage};
pub mod audit;
pub mod git;
pub mod guardian;
mod intelligence;
mod parser;
mod resolver;
pub mod semantic;
mod symbols;
pub use intelligence::Cycle;
pub use symbols::{Symbol, SymbolRelation};

use ignore::WalkBuilder;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

pub const MAX_FILE_BYTES: u64 = 1_048_576;
const MAX_TOTAL_BYTES: u64 = 32 * MAX_FILE_BYTES;
const MAX_FILES: usize = 2_000;
const MAX_ENTRIES: usize = 100_000;
const EXCLUDED: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    "coverage",
    ".next",
    "vendor",
    "__pycache__",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub id: String,
    pub language: String,
    pub bytes: u64,
    pub content_hash: String,
    pub normalized_hash: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DependencyKind {
    Internal,
    External,
    Unresolved,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportEvidence {
    pub line: usize,
    pub column: usize,
    pub end_line: usize,
    pub syntax: String,
    pub type_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dependency {
    pub source: String,
    pub target: Option<String>,
    pub specifier: String,
    pub kind: DependencyKind,
    pub type_only: bool,
    pub evidence: Vec<ImportEvidence>,
    pub occurrences: usize,
    pub evidence_truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Graph {
    pub name: String,
    pub root: String,
    pub files: Vec<FileNode>,
    pub dependencies: Vec<Dependency>,
    pub warnings: Vec<String>,
    pub cycles: Vec<Cycle>,
    pub symbols: Vec<Symbol>,
    pub symbol_relations: Vec<SymbolRelation>,
    pub snapshot_id: String,
    pub languages: Vec<LanguageCoverage>,
    pub unsupported_source_files: usize,
    pub excluded_by_language: usize,
    pub selected_languages: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub content: String,
    pub content_hash: String,
    pub changed_since_scan: bool,
}

fn content_hash(content: &str) -> String {
    Sha256::digest(content.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub phase: String,
    pub completed: usize,
    pub total: usize,
    pub current_file: Option<String>,
}

fn checkpoint(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        Err("Scan cancelled".into())
    } else {
        Ok(())
    }
}

/// Session manifest: preview requests can only address files in this scan.
#[derive(Debug)]
pub struct Repository {
    root: PathBuf,
    pub graph: Graph,
    allowed: HashSet<String>,
}

fn supported(path: &Path) -> bool {
    adapters::Language::for_path(path).is_some()
}

fn read_bounded(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("Cannot open file: {e}"))?;
    if !file.metadata().map_err(|e| e.to_string())?.is_file() {
        return Err("Not a regular file".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err("File exceeds the 1 MiB limit".into());
    }
    String::from_utf8(bytes).map_err(|_| "File is not UTF-8".into())
}

impl Repository {
    pub fn scan(root: impl AsRef<Path>) -> Result<Self, String> {
        Self::scan_with(root, &AtomicBool::new(false), |_| {})
    }

    pub fn scan_with(
        root: impl AsRef<Path>,
        cancel: &AtomicBool,
        progress: impl FnMut(ScanProgress),
    ) -> Result<Self, String> {
        Self::scan_scoped(root, &[], cancel, progress)
    }

    pub fn scan_scoped(
        root: impl AsRef<Path>,
        languages: &[Language],
        cancel: &AtomicBool,
        mut progress: impl FnMut(ScanProgress),
    ) -> Result<Self, String> {
        checkpoint(cancel)?;
        progress(ScanProgress {
            phase: "discovering".into(),
            completed: 0,
            total: 0,
            current_file: None,
        });
        let root = root
            .as_ref()
            .canonicalize()
            .map_err(|e| format!("Cannot open repository: {e}"))?;
        if !root.is_dir() {
            return Err("Choose a directory".into());
        }
        let mut graph = Graph {
            name: root
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            root: root.to_string_lossy().into_owned(),
            files: vec![],
            dependencies: vec![],
            warnings: vec![],
            cycles: vec![],
            symbols: vec![],
            symbol_relations: vec![],
            snapshot_id: String::new(),
            languages: vec![],
            unsupported_source_files: 0,
            excluded_by_language: 0,
            selected_languages: languages.iter().map(|language| language.code()).collect(),
        };
        let mut paths = Vec::new();
        let walker = WalkBuilder::new(&root)
            .hidden(true)
            .require_git(false)
            .follow_links(false)
            .git_global(false)
            .git_exclude(false)
            .parents(false)
            .filter_entry(|entry| !EXCLUDED.contains(&entry.file_name().to_str().unwrap_or("")))
            .sort_by_file_path(|a, b| a.cmp(b))
            .build();
        for (visited, entry) in walker.enumerate() {
            checkpoint(cancel)?;
            if visited % 128 == 0 {
                progress(ScanProgress {
                    phase: "discovering".into(),
                    completed: visited,
                    total: 0,
                    current_file: None,
                });
            }
            if visited >= MAX_ENTRIES {
                graph
                    .warnings
                    .push("Directory entry limit reached (100,000); scan is partial.".into());
                break;
            }
            let entry = match entry {
                Ok(e) => e,
                Err(e) => {
                    graph.warnings.push(e.to_string());
                    continue;
                }
            };
            if !entry.file_type().is_some_and(|t| t.is_file()) {
                continue;
            }
            let Some(language) = Language::for_path(entry.path()) else {
                graph.unsupported_source_files += usize::from(adapters::unsupported(entry.path()));
                continue;
            };
            if !languages.is_empty() && !languages.contains(&language) {
                graph.excluded_by_language += 1;
                continue;
            }
            if paths.len() >= MAX_FILES {
                graph
                    .warnings
                    .push("File limit reached (2,000); scan is partial.".into());
                break;
            }
            paths.push(entry.into_path());
        }
        let mut total = 0;
        let mut imports = Vec::new();
        let mut analyses = Vec::new();
        let file_count = paths.len();
        let mut symbol_count = 0;
        let mut reference_count = 0;
        for (index, path) in paths.into_iter().enumerate() {
            checkpoint(cancel)?;
            let id = path
                .strip_prefix(&root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            // Re-check containment in case a directory was replaced with a symlink during traversal.
            let canonical = match path.canonicalize() {
                Ok(p) if p.starts_with(&root) => p,
                _ => {
                    graph
                        .warnings
                        .push(format!("{id}: path escaped repository or disappeared"));
                    continue;
                }
            };
            let content = match read_bounded(&canonical) {
                Ok(c) => c,
                Err(e) => {
                    graph.warnings.push(format!("{id}: {e}"));
                    continue;
                }
            };
            total += content.len() as u64;
            if total > MAX_TOTAL_BYTES {
                graph
                    .warnings
                    .push("Source budget reached (32 MiB); scan is partial.".into());
                break;
            }
            progress(ScanProgress {
                phase: "parsing".into(),
                completed: index,
                total: file_count,
                current_file: Some(id.clone()),
            });
            let language = adapters::Language::for_path(&path).expect("Supported source");
            let mut parsed = language.analyze(&path, &content, &id)?;
            graph.warnings.extend(parsed.warnings);
            checkpoint(cancel)?;
            if parsed.has_errors {
                graph.warnings.push(format!(
                    "{id}: syntax errors; imports recovered where possible"
                ));
            }
            imports.extend(parsed.specifiers.into_iter().map(|s| (id.clone(), s)));
            let remaining = 10_000usize.saturating_sub(symbol_count);
            let reference_remaining = 50_000usize.saturating_sub(reference_count);
            if parsed.analysis.symbols.len() > remaining
                || parsed.analysis.references.len() > reference_remaining
                || parsed.analysis.truncated
            {
                graph.warnings.push(format!(
                    "{id}: symbol/relationship budget reached; symbol relationships are partial"
                ));
            }
            parsed.analysis.symbols.truncate(remaining);
            parsed.analysis.references.truncate(reference_remaining);
            symbol_count += parsed.analysis.symbols.len();
            reference_count += parsed.analysis.references.len();
            analyses.push((id.clone(), parsed.analysis));
            graph.files.push(FileNode {
                id,
                language: path.extension().unwrap().to_string_lossy().into_owned(),
                bytes: content.len() as u64,
                content_hash: content_hash(&content),
                normalized_hash: content_hash(&content.replace("\r\n", "\n")),
            });
        }
        graph.files.sort_by(|a, b| a.id.cmp(&b.id));
        let allowed: HashSet<_> = graph.files.iter().map(|f| f.id.clone()).collect();
        progress(ScanProgress {
            phase: "resolving".into(),
            completed: file_count,
            total: file_count,
            current_file: None,
        });
        checkpoint(cancel)?;
        graph.languages = adapters::coverage(&graph.files);
        let resolver = adapters::Resolver::new(
            &root,
            &allowed,
            &imports,
            &analyses,
            &mut graph.warnings,
            cancel,
        )?;
        for (source, parsed_import) in imports {
            checkpoint(cancel)?;
            let (target, kind) = resolver.resolve(&source, &parsed_import);
            if source.ends_with(".rs") && target.as_deref() == Some(&source) {
                continue;
            }
            let specifier = parsed_import.specifier;
            graph.dependencies.push(Dependency {
                source,
                target,
                specifier,
                kind,
                type_only: parsed_import.type_only,
                occurrences: parsed_import.occurrences,
                evidence_truncated: parsed_import.occurrences > parsed_import.evidence.len(),
                evidence: parsed_import.evidence,
            });
        }
        graph
            .dependencies
            .sort_by(|a, b| (&a.source, &a.specifier).cmp(&(&b.source, &b.specifier)));
        graph
            .dependencies
            .dedup_by(|a, b| a.source == b.source && a.specifier == b.specifier);
        checkpoint(cancel)?;
        graph.cycles = intelligence::cycles(&graph.files, &graph.dependencies);
        graph.symbol_relations = symbols::relationships(&analyses, &graph.dependencies);
        graph.symbols = analyses
            .into_iter()
            .flat_map(|(_, analysis)| analysis.symbols)
            .collect();
        let symbol_ids: HashSet<_> = graph.symbols.iter().map(|s| s.id.as_str()).collect();
        graph.symbol_relations.retain(|r| {
            symbol_ids.contains(r.source.as_str()) && symbol_ids.contains(r.target.as_str())
        });
        // Content hashes plus resolved evidence identify the analyzed snapshot.
        // Absolute machine roots and diagnostic strings are deliberately excluded.
        graph.snapshot_id = content_hash(
            &serde_json::to_string(&(&graph.files, &graph.dependencies))
                .map_err(|e| e.to_string())?,
        );
        checkpoint(cancel)?;
        // A shared invalid config may be encountered by many importers.
        // Preserve each distinct diagnostic without multiplying the same warning.
        graph.warnings.sort();
        graph.warnings.dedup();
        progress(ScanProgress {
            phase: "complete".into(),
            completed: file_count,
            total: file_count,
            current_file: None,
        });
        Ok(Self {
            root,
            graph,
            allowed,
        })
    }

    pub fn preview(&self, id: &str) -> Result<String, String> {
        if !self.allowed.contains(id) {
            return Err("File is not part of the selected repository scan".into());
        }
        let path = self
            .root
            .join(id)
            .canonicalize()
            .map_err(|e| e.to_string())?;
        if !path.starts_with(&self.root) {
            return Err("File is outside the selected repository".into());
        }
        read_bounded(&path)
    }

    pub fn preview_checked(&self, id: &str) -> Result<Preview, String> {
        let content = self.preview(id)?;
        let hash = content_hash(&content);
        let changed_since_scan = self
            .graph
            .files
            .iter()
            .find(|f| f.id == id)
            .is_none_or(|f| f.content_hash != hash);
        Ok(Preview {
            content,
            content_hash: hash,
            changed_since_scan,
        })
    }
}
