//! Syntactic relationship candidates, not semantic/type-checked call bindings.
use crate::Dependency;
use serde::Serialize;
use std::collections::BTreeMap;
use tree_sitter::Node;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Symbol {
    pub id: String,
    pub file: String,
    pub name: String,
    pub kind: String,
    pub line: usize,
    pub end_line: usize,
    pub export_name: Option<String>,
    #[serde(skip)]
    pub start: usize,
    #[serde(skip)]
    pub end: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct SymbolRelation {
    pub source: String,
    pub target: String,
    pub kind: String,
    pub confidence: String,
}

pub struct Reference {
    pub source: String,
    pub name: String,
    pub kind: String,
}
pub struct Binding {
    pub local: String,
    pub imported: String,
    pub specifier: String,
}
#[derive(Default)]
pub struct Analysis {
    pub symbols: Vec<Symbol>,
    pub references: Vec<Reference>,
    pub bindings: Vec<Binding>,
    pub truncated: bool,
}

fn text(node: Node<'_>, source: &str) -> String {
    node.utf8_text(source.as_bytes()).unwrap_or("").to_owned()
}
fn children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

fn owner_class(mut node: Node<'_>, source: &str) -> Option<String> {
    while let Some(parent) = node.parent() {
        if matches!(parent.kind(), "class_declaration" | "class") {
            return parent.child_by_field_name("name").map(|n| text(n, source));
        }
        node = parent;
    }
    None
}

pub fn analyze(root: Node<'_>, source: &str, file: &str) -> Analysis {
    let mut analysis = Analysis::default();
    let mut stack = vec![root];
    let mut calls = Vec::new();
    let mut export_aliases = Vec::new();
    while let Some(node) = stack.pop() {
        stack.extend(children(node).into_iter().rev());
        let definition = match node.kind() {
            "function_declaration" | "generator_function_declaration" => node
                .child_by_field_name("name")
                .map(|n| (text(n, source), "function")),
            "class_declaration" => node
                .child_by_field_name("name")
                .map(|n| (text(n, source), "class")),
            "method_definition" => node.child_by_field_name("name").and_then(|n| {
                owner_class(node, source)
                    .map(|class| (format!("{class}.{}", text(n, source)), "method"))
            }),
            "variable_declarator" => node
                .child_by_field_name("value")
                .filter(|v| {
                    matches!(
                        v.kind(),
                        "arrow_function" | "function_expression" | "generator_function"
                    )
                })
                .and_then(|_| {
                    node.child_by_field_name("name")
                        .filter(|n| n.kind() == "identifier")
                })
                .map(|n| (text(n, source), "function")),
            _ => None,
        };
        if let Some((name, kind)) = definition {
            if analysis.symbols.len() < 500 {
                let mut parent = node.parent();
                let mut export_name = None;
                while let Some(p) = parent {
                    if p.kind() == "export_statement" {
                        export_name = Some(
                            if children(p)
                                .iter()
                                .any(|n| n.kind() == "identifier" && text(*n, source) == name)
                                || source[p.start_byte()..p.end_byte()]
                                    .trim_start()
                                    .starts_with("export default")
                            {
                                "default".into()
                            } else {
                                name.clone()
                            },
                        );
                        break;
                    }
                    if !matches!(p.kind(), "lexical_declaration" | "variable_declaration") {
                        break;
                    }
                    parent = p.parent();
                }
                analysis.symbols.push(Symbol {
                    id: format!("{file}#{}", node.start_byte()),
                    file: file.into(),
                    name,
                    kind: kind.into(),
                    line: node.start_position().row + 1,
                    end_line: node.end_position().row + 1,
                    export_name,
                    start: node.start_byte(),
                    end: node.end_byte(),
                });
            } else {
                analysis.truncated = true;
            }
        }
        if node.kind() == "import_statement" {
            if let Some(module) = node.child_by_field_name("source") {
                let raw = text(module, source);
                let specifier = raw.get(1..raw.len().saturating_sub(1)).unwrap_or("");
                for clause in children(node)
                    .into_iter()
                    .filter(|n| n.kind() == "import_clause")
                {
                    for part in children(clause) {
                        if part.kind() == "identifier" {
                            analysis.bindings.push(Binding {
                                local: text(part, source),
                                imported: "default".into(),
                                specifier: specifier.into(),
                            });
                        }
                        if part.kind() == "named_imports" {
                            for binding in children(part) {
                                if let Some(name) = binding.child_by_field_name("name") {
                                    analysis.bindings.push(Binding {
                                        local: text(
                                            binding.child_by_field_name("alias").unwrap_or(name),
                                            source,
                                        ),
                                        imported: text(name, source),
                                        specifier: specifier.into(),
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
        if node.kind() == "export_specifier"
            && node
                .parent()
                .and_then(|p| p.parent())
                .is_some_and(|p| p.child_by_field_name("source").is_none())
        {
            if let Some(name) = node.child_by_field_name("name") {
                export_aliases.push((
                    text(name, source),
                    text(node.child_by_field_name("alias").unwrap_or(name), source),
                ));
            }
        }
        if node.kind() == "export_statement"
            && source[node.start_byte()..node.end_byte()]
                .trim_start()
                .starts_with("export default")
        {
            if let Some(value) = children(node)
                .into_iter()
                .find(|n| n.kind() == "identifier")
            {
                export_aliases.push((text(value, source), "default".into()));
            }
        }
        if matches!(
            node.kind(),
            "call_expression" | "new_expression" | "class_heritage"
        ) && calls.len() >= 5_000
        {
            analysis.truncated = true;
            continue;
        }
        if matches!(node.kind(), "call_expression" | "new_expression") {
            let target = node.child_by_field_name(if node.kind() == "new_expression" {
                "constructor"
            } else {
                "function"
            });
            if let Some(target) = target {
                let name = if target.kind() == "identifier" {
                    Some(text(target, source))
                } else if target.kind() == "member_expression" {
                    target
                        .child_by_field_name("object")
                        .zip(target.child_by_field_name("property"))
                        .and_then(|(object, property)| {
                            if object.kind() == "this" {
                                owner_class(node, source)
                                    .map(|class| format!("{class}.{}", text(property, source)))
                            } else if object.kind() == "identifier" {
                                Some(format!(
                                    "{}.{}",
                                    text(object, source),
                                    text(property, source)
                                ))
                            } else {
                                None
                            }
                        })
                } else {
                    None
                };
                if let Some(name) = name {
                    calls.push((
                        node.start_byte(),
                        name,
                        if node.kind() == "new_expression" {
                            "constructs"
                        } else {
                            "calls"
                        },
                    ));
                }
            }
        }
        if node.kind() == "class_heritage" {
            let mut names = children(node);
            if let Some(extends) = names.iter().find(|n| n.kind() == "extends_clause") {
                names = children(*extends);
            }
            if let Some(name) = names.into_iter().find(|n| n.kind() == "identifier") {
                calls.push((node.start_byte(), text(name, source), "extends"));
            }
        }
    }
    for (name, alias) in export_aliases {
        if let Some(symbol) = analysis.symbols.iter_mut().find(|s| s.name == name) {
            symbol.export_name = Some(alias);
        }
    }
    for (position, name, kind) in calls {
        if let Some(owner) = analysis
            .symbols
            .iter()
            .filter(|s| s.start <= position && position < s.end)
            .min_by_key(|s| s.end - s.start)
        {
            analysis.references.push(Reference {
                source: owner.id.clone(),
                name,
                kind: kind.into(),
            });
        }
    }
    analysis
}

pub fn relationships(
    analyses: &[(String, Analysis)],
    dependencies: &[Dependency],
) -> Vec<SymbolRelation> {
    let mut local: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    let mut exports: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    for (file, analysis) in analyses {
        for symbol in &analysis.symbols {
            local
                .entry((file.clone(), symbol.name.clone()))
                .or_default()
                .push(symbol.id.clone());
            if let Some(name) = &symbol.export_name {
                exports
                    .entry((file.clone(), name.clone()))
                    .or_default()
                    .push(symbol.id.clone());
            }
        }
    }
    let mut result = Vec::new();
    let resolved: BTreeMap<_, _> = dependencies
        .iter()
        .filter_map(|d| {
            d.target
                .as_ref()
                .map(|target| ((d.source.as_str(), d.specifier.as_str()), target))
        })
        .collect();
    for (file, analysis) in analyses {
        let bindings: BTreeMap<_, _> = analysis
            .bindings
            .iter()
            .map(|b| (b.local.as_str(), b))
            .collect();
        for reference in &analysis.references {
            let mut targets = local.get(&(file.clone(), reference.name.clone()));
            if targets.is_none() {
                if let Some(binding) = bindings.get(reference.name.as_str()) {
                    if let Some(target) = resolved.get(&(file.as_str(), binding.specifier.as_str()))
                    {
                        targets = exports.get(&((*target).clone(), binding.imported.clone()));
                    }
                }
            }
            if let Some(targets) = targets.filter(|t| t.len() == 1) {
                result.push(SymbolRelation {
                    source: reference.source.clone(),
                    target: targets[0].clone(),
                    kind: reference.kind.clone(),
                    confidence: "syntactic-candidate".into(),
                });
            }
        }
    }
    result.sort_by(|a, b| (&a.source, &a.target, &a.kind).cmp(&(&b.source, &b.target, &b.kind)));
    result.dedup_by(|a, b| a.source == b.source && a.target == b.target && a.kind == b.kind);
    result
}
