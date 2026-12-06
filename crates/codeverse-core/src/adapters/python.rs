use super::{
    add_import, children, declaration, node_text, parse, resolved, Analysis, BTreeMap, HashSet,
    ParsedImports, Path, Resolution,
};
use serde::Deserialize;

pub(super) fn analyze(source: &str, file: &str) -> Result<ParsedImports, String> {
    let tree = parse(tree_sitter_python::LANGUAGE.into(), source)?;
    let root = tree.root_node();
    let mut imports = BTreeMap::new();
    let mut analysis = Analysis::default();
    let mut stack = vec![root];
    let mut visited = 0;
    while let Some(node) = stack.pop() {
        visited += 1;
        if visited > 100_000 || imports.len() >= 4096 || analysis.symbols.len() >= 2048 {
            analysis.truncated = true;
            break;
        }
        match node.kind() {
            "import_statement" => {
                for child in children(node) {
                    let name = if child.kind() == "aliased_import" {
                        child.child_by_field_name("name")
                    } else {
                        Some(child)
                    };
                    if let Some(name) = name.filter(|name| name.kind() == "dotted_name") {
                        add_import(&mut imports, node_text(name, source), name, "import");
                    }
                }
            }
            "import_from_statement" => {
                if let Some(module) = node.child_by_field_name("module_name") {
                    let name = node_text(module, source);
                    if name.bytes().all(|byte| byte == b'.') {
                        for child in children(node) {
                            let item = if child.kind() == "aliased_import" {
                                child.child_by_field_name("name")
                            } else {
                                Some(child)
                            };
                            if let Some(item) = item.filter(|item| item.kind() == "dotted_name") {
                                add_import(
                                    &mut imports,
                                    &format!("{name}{}", node_text(item, source)),
                                    node,
                                    "import",
                                );
                            }
                        }
                        if children(node)
                            .iter()
                            .any(|child| child.kind() == "wildcard_import")
                        {
                            add_import(&mut imports, name, node, "import");
                        }
                    } else {
                        add_import(&mut imports, name, node, "import");
                    }
                }
            }
            "function_definition" | "class_definition" => {
                let kind = if node.kind() == "class_definition" {
                    "class"
                } else {
                    "function"
                };
                let parent = node.parent().and_then(|parent| {
                    if parent.kind() == "decorated_definition" {
                        parent.parent()
                    } else {
                        Some(parent)
                    }
                });
                let exported = parent == Some(root)
                    && node
                        .child_by_field_name("name")
                        .is_some_and(|name| !node_text(name, source).starts_with('_'));
                if let Some(symbol) = declaration(node, source, file, kind, exported) {
                    analysis.symbols.push(symbol);
                }
            }
            _ => {}
        }
        if !node.is_error() {
            stack.extend(children(node).into_iter().rev());
        }
    }
    Ok(ParsedImports {
        specifiers: imports.into_values().collect(),
        has_errors: root.has_error(),
        analysis,
        warnings: vec![],
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Config {
    schema_version: u32,
    python_roots: Vec<String>,
}

pub(super) struct Roots(Vec<String>);

impl Roots {
    pub(super) fn read(
        root: &Path,
        manifest: &HashSet<String>,
        warnings: &mut Vec<String>,
    ) -> Self {
        const CONFIG: &str = "codeverse.analysis.json";
        let path = root.join(CONFIG);
        let configured = match std::fs::symlink_metadata(&path) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Ok(metadata) if metadata.is_file() && metadata.len() <= 65_536 => {
                crate::read_bounded(&path)
                    .ok()
                    .and_then(|text| serde_json::from_str::<Config>(&text).ok())
            }
            _ => None,
        };
        if let Some(config) = configured.filter(|config| {
            config.schema_version == 1
                && !config.python_roots.is_empty()
                && config.python_roots.len() <= 16
        }) {
            let roots = config.python_roots;
            if roots.iter().all(|r| {
                r == "."
                    || (r.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
                        && !r.contains(['\\', ':', '\0'])
                        && manifest.iter().any(|file| {
                            file.starts_with(&format!("{r}/")) && file.ends_with(".py")
                        }))
            }) {
                return Self(roots);
            }
        }
        if path.symlink_metadata().is_ok() {
            warnings.push(format!(
                "{CONFIG}: invalid Python roots; using the selected repository root"
            ));
        }
        Self(vec![".".into()])
    }

    pub(super) fn resolve(
        &self,
        source: &str,
        name: &str,
        manifest: &HashSet<String>,
    ) -> Resolution {
        let dots = name.bytes().take_while(|&byte| byte == b'.').count();
        let suffix = &name[dots..];
        let path = suffix.replace('.', "/");
        if dots > 0 {
            let Some(mut parent) = source.rsplit_once('/').map(|(parent, _)| parent) else {
                return resolved(None, true);
            };
            let in_scope = self.0.iter().any(|root| {
                root == "."
                    || parent
                        .strip_prefix(root)
                        .is_some_and(|tail| tail.starts_with('/'))
            });
            if !in_scope {
                return resolved(None, true);
            }
            for level in 0..dots {
                if !manifest.contains(&format!("{parent}/__init__.py")) {
                    return resolved(None, true);
                }
                if level + 1 < dots {
                    let Some((ancestor, _)) = parent.rsplit_once('/') else {
                        return resolved(None, true);
                    };
                    if self.0.iter().any(|root| root == ancestor) {
                        return resolved(None, true);
                    }
                    parent = ancestor;
                }
            }
            return resolved(
                if path.is_empty() {
                    Some(format!("{parent}/__init__.py"))
                } else {
                    module(parent, &path, manifest)
                },
                true,
            );
        }
        let first = suffix.split('.').next().unwrap_or_default();
        for root in &self.0 {
            let root = if root == "." { "" } else { root };
            if module(root, first, manifest).is_some() {
                return resolved(module(root, &path, manifest), true);
            }
        }
        resolved(None, false)
    }
}

fn module(root: &str, path: &str, manifest: &HashSet<String>) -> Option<String> {
    if path.split('/').any(|part| part.is_empty()) {
        return None;
    }
    let prefix = if root.is_empty() {
        path.into()
    } else {
        format!("{root}/{path}")
    };
    let mut parent = String::from(root);
    if let Some((dirs, _)) = path.rsplit_once('/') {
        for dir in dirs.split('/') {
            if !parent.is_empty() {
                parent.push('/');
            }
            parent.push_str(dir);
            if !manifest.contains(&format!("{parent}/__init__.py")) {
                return None;
            }
        }
    }
    [format!("{prefix}/__init__.py"), format!("{prefix}.py")]
        .into_iter()
        .find(|file| manifest.contains(file))
}
