//! Local, bounded adapters. Resolvers receive the analyzed source manifest.
mod python;
mod rust;

use crate::{
    parser::{self, ParsedImport, ParsedImports},
    resolver,
    symbols::{Analysis, Symbol},
    DependencyKind, FileNode, ImportEvidence,
};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
};
use tree_sitter::{Node, Parser, Tree};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    JavaScript,
    TypeScript,
    Python,
    Rust,
}

impl Language {
    pub(crate) fn for_path(path: &Path) -> Option<Self> {
        match path.extension()?.to_str()? {
            "js" | "jsx" | "mjs" | "cjs" => Some(Self::JavaScript),
            "ts" | "tsx" | "mts" | "cts" => Some(Self::TypeScript),
            "py" => Some(Self::Python),
            "rs" => Some(Self::Rust),
            _ => None,
        }
    }

    pub(crate) fn has_compiler(self) -> bool {
        matches!(self, Self::JavaScript | Self::TypeScript)
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::JavaScript => "js",
            Self::TypeScript => "ts",
            Self::Python => "py",
            Self::Rust => "rs",
        }
    }

    pub fn parse_codes(codes: &str) -> Result<Vec<Self>, String> {
        let mut selection = Vec::new();
        for code in codes.split(',') {
            let language = match code {
                "js" => Self::JavaScript,
                "ts" => Self::TypeScript,
                "py" => Self::Python,
                "rs" => Self::Rust,
                _ => return Err("Language selection uses comma-separated js,ts,py,rs codes".into()),
            };
            if selection.contains(&language) {
                return Err("Duplicate language code".into());
            }
            selection.push(language);
        }
        Ok(selection)
    }

    fn name(self) -> &'static str {
        match self {
            Self::JavaScript => "JavaScript",
            Self::TypeScript => "TypeScript",
            Self::Python => "Python",
            Self::Rust => "Rust",
        }
    }

    pub(crate) fn analyze(
        self,
        path: &Path,
        source: &str,
        file: &str,
    ) -> Result<ParsedImports, String> {
        match self {
            Self::JavaScript | Self::TypeScript => parser::imports(path, source, file),
            Self::Python => python::analyze(source, file),
            Self::Rust => rust::analyze(source, file),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageCoverage {
    language: &'static str,
    files: usize,
    imports: &'static str,
    declarations: &'static str,
    references: &'static str,
}

pub(crate) fn coverage(files: &[FileNode]) -> Vec<LanguageCoverage> {
    [
        Language::JavaScript,
        Language::TypeScript,
        Language::Python,
        Language::Rust,
    ]
    .into_iter()
    .filter_map(|language| {
        let count = files
            .iter()
            .filter(|f| Language::for_path(Path::new(&f.id)) == Some(language))
            .count();
        (count > 0).then(|| LanguageCoverage {
            language: language.name(),
            files: count,
            imports: "verified",
            declarations: if language.has_compiler() {
                "verified"
            } else {
                "preview"
            },
            references: if language.has_compiler() {
                "verified"
            } else {
                "unsupported"
            },
        })
    })
    .collect()
}

pub(crate) fn unsupported(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|s| s.to_str()),
        Some(
            "java"
                | "kt"
                | "go"
                | "c"
                | "cc"
                | "cpp"
                | "cxx"
                | "h"
                | "hpp"
                | "rb"
                | "cs"
                | "swift"
                | "php"
                | "pyi"
        )
    )
}

pub(crate) type Resolution = (Option<String>, DependencyKind);

fn resolved(target: Option<String>, local: bool) -> Resolution {
    let kind = if target.is_some() {
        DependencyKind::Internal
    } else if local {
        DependencyKind::Unresolved
    } else {
        DependencyKind::External
    };
    (target, kind)
}

pub(crate) struct Resolver<'a> {
    root: &'a Path,
    manifest: &'a HashSet<String>,
    javascript: HashSet<String>,
    aliases: crate::aliases::Aliases,
    python: python::Roots,
    rust: rust::Modules,
}
impl<'a> Resolver<'a> {
    pub(crate) fn new(
        root: &'a Path,
        manifest: &'a HashSet<String>,
        imports: &[(String, ParsedImport)],
        analyses: &[(String, Analysis)],
        warnings: &mut Vec<String>,
        cancel: &std::sync::atomic::AtomicBool,
    ) -> Result<Self, String> {
        let javascript = manifest
            .iter()
            .filter(|file| Language::for_path(Path::new(file)).is_some_and(Language::has_compiler))
            .cloned()
            .collect();
        Ok(Self {
            root,
            manifest,
            aliases: crate::aliases::Aliases::discover(root, &javascript, warnings),
            javascript,
            python: python::Roots::read(root, manifest, warnings),
            rust: rust::Modules::build(root, manifest, imports, analyses, warnings, cancel)?,
        })
    }

    pub(crate) fn resolve(&self, source: &str, import: &ParsedImport) -> Resolution {
        match Language::for_path(Path::new(source)).expect("Supported source") {
            Language::JavaScript | Language::TypeScript => {
                let specifier = &import.specifier;
                let alias = self
                    .aliases
                    .resolve(self.root, source, specifier, &self.javascript);
                resolved(
                    resolver::resolve(source, specifier, &self.javascript).or(alias.target),
                    alias.matched || specifier.starts_with(['.', '/', '#']),
                )
            }
            Language::Python => self
                .python
                .resolve(source, &import.specifier, self.manifest),
            Language::Rust => self.rust.resolve(source, import),
        }
    }
}

fn parse(language: tree_sitter::Language, source: &str) -> Result<Tree, String> {
    let mut parser = Parser::new();
    parser.set_language(&language).map_err(|e| e.to_string())?;
    parser
        .parse(source, None)
        .ok_or_else(|| "Adapter parser did not return a syntax tree".into())
}

fn node_text<'a>(node: Node<'_>, source: &'a str) -> &'a str {
    node.utf8_text(source.as_bytes()).unwrap_or_default()
}

fn children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

fn evidence(node: Node<'_>, syntax: &str) -> ImportEvidence {
    ImportEvidence {
        line: node.start_position().row + 1,
        column: node.start_position().column + 1,
        end_line: node.end_position().row + 1,
        syntax: syntax.into(),
        type_only: false,
    }
}

fn add_import(
    imports: &mut BTreeMap<String, ParsedImport>,
    specifier: &str,
    node: Node<'_>,
    syntax: &str,
) {
    if specifier.is_empty() || specifier.len() > 1024 {
        return;
    }
    let item = imports
        .entry(specifier.into())
        .or_insert_with(|| ParsedImport {
            specifier: specifier.into(),
            evidence: vec![],
            occurrences: 0,
            type_only: false,
        });
    item.occurrences += 1;
    if item.evidence.len() < 64 {
        item.evidence.push(evidence(node, syntax));
    }
}

fn declaration(
    node: Node<'_>,
    source: &str,
    file: &str,
    kind: &str,
    exported: bool,
) -> Option<Symbol> {
    let name = node_text(node.child_by_field_name("name")?, source);
    Some(Symbol {
        id: format!("{file}:{}:{kind}", node.start_byte()),
        file: file.into(),
        name: name.into(),
        kind: kind.into(),
        line: node.start_position().row + 1,
        end_line: node.end_position().row + 1,
        export_name: exported.then(|| name.into()),
        start: node.start_byte(),
        end: node.end_byte(),
    })
}
