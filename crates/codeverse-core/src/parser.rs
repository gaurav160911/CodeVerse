use std::{collections::BTreeMap, path::Path};
use tree_sitter::{Node, Parser};

pub struct ParsedImports {
    pub specifiers: Vec<ParsedImport>,
    pub has_errors: bool,
    pub analysis: crate::symbols::Analysis,
    pub warnings: Vec<String>,
}

pub struct ParsedImport {
    pub specifier: String,
    pub evidence: Vec<crate::ImportEvidence>,
    pub occurrences: usize,
    pub type_only: bool,
}

fn children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}
fn has_type_modifier(node: Node<'_>) -> bool {
    (0..node.child_count()).any(|i| node.child(i).is_some_and(|c| c.kind() == "type"))
}
fn is_type_only(node: Node<'_>) -> bool {
    if has_type_modifier(node) {
        return true;
    }
    let groups = children(node)
        .into_iter()
        .flat_map(|child| {
            if child.kind() == "import_clause" {
                children(child)
            } else {
                vec![child]
            }
        })
        .collect::<Vec<_>>();
    if groups
        .iter()
        .any(|n| matches!(n.kind(), "identifier" | "namespace_import"))
    {
        return false;
    }
    let specs: Vec<_> = groups
        .into_iter()
        .filter(|n| matches!(n.kind(), "named_imports" | "export_clause"))
        .flat_map(children)
        .collect();
    !specs.is_empty() && specs.iter().all(|s| has_type_modifier(*s))
}

pub fn imports(path: &Path, text: &str, file: &str) -> Result<ParsedImports, String> {
    let mut parser = Parser::new();
    let language = match path.extension().and_then(|x| x.to_str()) {
        Some("tsx") => tree_sitter_typescript::LANGUAGE_TSX.into(),
        Some("ts" | "mts" | "cts") => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
        _ => tree_sitter_javascript::LANGUAGE.into(),
    };
    parser.set_language(&language).map_err(|e| e.to_string())?;
    let tree = parser
        .parse(text, None)
        .ok_or("Parser did not return a syntax tree")?;
    let mut found: BTreeMap<String, ParsedImport> = BTreeMap::new();
    // Static module statements occur at program scope; avoid recursing into an
    // untrusted, deeply nested syntax tree on the Rust call stack.
    let mut cursor = tree.root_node().walk();
    for node in tree.root_node().named_children(&mut cursor) {
        if matches!(node.kind(), "import_statement" | "export_statement") {
            if let Some(source) = node.child_by_field_name("source") {
                if let Some(value) = literal(source, text) {
                    let syntax = if node.kind() == "export_statement" {
                        "reexport"
                    } else if children(node).iter().any(|c| c.kind() == "import_clause") {
                        "import"
                    } else {
                        "side-effect"
                    };
                    let evidence = crate::ImportEvidence {
                        line: node.start_position().row + 1,
                        column: node.start_position().column + 1,
                        end_line: node.end_position().row + 1,
                        syntax: syntax.into(),
                        type_only: is_type_only(node),
                    };
                    let item = found.entry(value.clone()).or_insert_with(|| ParsedImport {
                        specifier: value,
                        evidence: vec![],
                        occurrences: 0,
                        type_only: true,
                    });
                    item.occurrences += 1;
                    item.type_only &= evidence.type_only;
                    if item.evidence.len() < 64 {
                        item.evidence.push(evidence);
                    } else if !evidence.type_only && item.evidence.iter().all(|e| e.type_only) {
                        item.evidence.pop();
                        item.evidence.push(evidence);
                    }
                }
            }
        }
    }
    Ok(ParsedImports {
        specifiers: found.into_values().collect(),
        has_errors: tree.root_node().has_error(),
        analysis: crate::symbols::analyze(tree.root_node(), text, file),
        warnings: vec![],
    })
}

fn literal(node: Node<'_>, text: &str) -> Option<String> {
    if node.kind() != "string" {
        return None;
    }
    let raw = node.utf8_text(text.as_bytes()).ok()?;
    let value = raw.get(1..raw.len().checked_sub(1)?)?;
    // Escaped module specifiers are deliberately left unresolved, rather than
    // inventing a JavaScript string decoder that silently changes the graph.
    Some(value.to_owned())
}
