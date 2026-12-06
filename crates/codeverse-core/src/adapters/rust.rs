use super::{
    add_import, children, declaration, node_text, parse, resolved, Analysis, BTreeMap, HashSet,
    ParsedImport, ParsedImports, Path, Resolution,
};
use std::{collections::VecDeque, sync::atomic::AtomicBool};
use tree_sitter::Node;

pub(super) fn analyze(source: &str, file: &str) -> Result<ParsedImports, String> {
    let tree = parse(tree_sitter_rust::LANGUAGE.into(), source)?;
    let root = tree.root_node();
    let mut imports = BTreeMap::new();
    let mut analysis = Analysis::default();
    let mut omitted = 0;
    for node in children(root) {
        if imports.len() >= 4096 || analysis.symbols.len() >= 2048 {
            analysis.truncated = true;
            break;
        }
        let mut attribute = node.prev_named_sibling();
        let mut conditional = false;
        while let Some(previous) = attribute {
            if previous.kind() != "attribute_item" {
                break;
            }
            let name = children(previous)
                .into_iter()
                .next()
                .and_then(|child| children(child).into_iter().next());
            conditional |= name
                .is_some_and(|name| matches!(node_text(name, source), "cfg" | "cfg_attr" | "path"));
            attribute = previous.prev_named_sibling();
        }
        match node.kind() {
            "mod_item" if conditional || node.child_by_field_name("body").is_some() => {
                omitted += 1;
            }
            "mod_item" => {
                if let Some(name) = node.child_by_field_name("name") {
                    let specifier = format!("mod {}", node_text(name, source));
                    add_import(&mut imports, &specifier, node, "module");
                }
            }
            "use_declaration" if conditional => omitted += 1,
            "use_declaration" => {
                if let Some(argument) = node.child_by_field_name("argument") {
                    flatten_use(argument, source, &mut imports, &mut analysis.truncated);
                }
            }
            "function_item" | "struct_item" | "enum_item" | "trait_item" | "type_item"
            | "const_item"
                if !conditional =>
            {
                let kind = match node.kind() {
                    "function_item" => "function",
                    "struct_item" => "struct",
                    "enum_item" => "enum",
                    "trait_item" => "trait",
                    "type_item" => "type",
                    _ => "const",
                };
                let public = children(node)
                    .iter()
                    .any(|child| child.kind() == "visibility_modifier");
                if let Some(symbol) = declaration(node, source, file, kind, public) {
                    analysis.symbols.push(symbol);
                }
            }
            _ => {}
        }
    }
    Ok(ParsedImports {
        specifiers: imports.into_values().collect(),
        has_errors: root.has_error(),
        analysis,
        warnings: if omitted > 0 {
            vec![format!("{file}: {omitted} Rust inline, conditional, or path-overridden module/import declarations outside the verified scope")]
        } else {
            vec![]
        },
    })
}

fn flatten_use(
    argument: Node<'_>,
    source: &str,
    imports: &mut BTreeMap<String, ParsedImport>,
    truncated: &mut bool,
) {
    let mut stack = vec![(argument, String::new())];
    while let Some((node, prefix)) = stack.pop() {
        if prefix.len() > 1024 || imports.len() >= 4096 {
            *truncated = true;
            break;
        }
        match node.kind() {
            "scoped_use_list" => {
                if let Some(group) = node.child_by_field_name("list") {
                    let path = node
                        .child_by_field_name("path")
                        .map_or("", |path| node_text(path, source));
                    stack.push((group, combine(&prefix, path)));
                }
            }
            "use_list" => stack.extend(
                children(node)
                    .into_iter()
                    .rev()
                    .map(|item| (item, prefix.clone())),
            ),
            "use_as_clause" => {
                if let Some(path) = node.child_by_field_name("path") {
                    stack.push((path, prefix));
                }
            }
            "use_wildcard" => {
                let parts = children(node);
                let path = parts.first().map_or("", |path| node_text(*path, source));
                let path = combine(&combine(&prefix, path), "*");
                add_import(imports, &path, node, "import");
            }
            _ => {
                let raw = node_text(node, source);
                let raw = raw.split_whitespace().collect::<String>();
                if raw
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '_' | ':' | '#'))
                {
                    let path = if raw == "self" && !prefix.is_empty() {
                        prefix
                    } else {
                        combine(&prefix, &raw)
                    };
                    add_import(imports, &path, node, "import");
                }
            }
        }
    }
}

fn combine(prefix: &str, suffix: &str) -> String {
    match (prefix.is_empty(), suffix.is_empty()) {
        (true, _) => suffix.into(),
        (_, true) => prefix.into(),
        _ => format!("{prefix}::{suffix}"),
    }
}

#[derive(Clone)]
struct Module {
    crate_root: String,
    name: String,
    directory: String,
}

pub(super) struct Modules {
    by_file: BTreeMap<String, Module>,
    by_name: BTreeMap<(String, String), String>,
    symbols: BTreeMap<String, HashSet<String>>,
    external_modules: BTreeMap<(String, String), Option<String>>,
}

impl Modules {
    pub(super) fn build(
        root: &Path,
        manifest: &HashSet<String>,
        imports: &[(String, ParsedImport)],
        analyses: &[(String, Analysis)],
        warnings: &mut Vec<String>,
        cancel: &AtomicBool,
    ) -> Result<Self, String> {
        let mut rust_files: Vec<_> = manifest
            .iter()
            .filter(|file| file.ends_with(".rs"))
            .collect();
        rust_files.sort();
        let mut module_imports: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for (source, import) in imports {
            if let Some(name) = import.specifier.strip_prefix("mod ") {
                module_imports.entry(source).or_default().push(name);
            }
        }
        let mut queue = VecDeque::new();
        for &file in &rust_files {
            if let Some((location, _)) = file.rsplit_once('/') {
                let conventional = file.ends_with("/src/lib.rs")
                    || file.ends_with("/src/main.rs")
                    || matches!(file.as_str(), "src/lib.rs" | "src/main.rs");
                let manifest_path = root.join(location).join("../Cargo.toml");
                if conventional
                    && manifest_path
                        .symlink_metadata()
                        .is_ok_and(|meta| meta.is_file())
                {
                    queue.push_back((
                        file.clone(),
                        Module {
                            crate_root: file.clone(),
                            name: String::new(),
                            directory: location.into(),
                        },
                    ));
                }
            }
        }
        let mut result = Self {
            by_file: BTreeMap::new(),
            by_name: BTreeMap::new(),
            symbols: BTreeMap::new(),
            external_modules: BTreeMap::new(),
        };
        let mut ambiguous = HashSet::new();
        let mut traversed = HashSet::new();
        while let Some((file, module)) = queue.pop_front() {
            crate::checkpoint(cancel)?;
            if !traversed.insert((module.crate_root.clone(), file.clone())) {
                continue;
            }
            if traversed.len() > 8000 {
                warnings.push(
                    "Rust crate/module registration budget reached; module coverage is incomplete"
                        .into(),
                );
                break;
            }
            if result.by_file.contains_key(&file) {
                ambiguous.insert(file.clone());
            }
            result.by_name.insert(
                (module.crate_root.clone(), module.name.clone()),
                file.clone(),
            );
            result.by_file.insert(file.clone(), module.clone());
            for &name in module_imports.get(file.as_str()).into_iter().flatten() {
                let name_part = name.trim_start_matches("r#");
                let dir = format!("{}/{name_part}", module.directory);
                let matching: Vec<_> = [format!("{dir}.rs"), format!("{dir}/mod.rs")]
                    .into_iter()
                    .filter(|candidate| manifest.contains(candidate))
                    .collect();
                let target = (matching.len() == 1).then(|| matching[0].clone());
                result
                    .external_modules
                    .insert((file.clone(), name.into()), target.clone());
                if let Some(target) = target {
                    queue.push_back((
                        target,
                        Module {
                            crate_root: module.crate_root.clone(),
                            name: combine(&module.name, name),
                            directory: dir,
                        },
                    ));
                }
            }
        }
        for file in &ambiguous {
            result.by_file.remove(file);
        }
        if !ambiguous.is_empty() {
            warnings.push(format!("{} Rust files belong to multiple crate scopes; their crate-relative use paths are unresolved", ambiguous.len()));
        }
        result.symbols = analyses
            .iter()
            .filter(|(file, _)| file.ends_with(".rs"))
            .map(|(file, analysis)| {
                (
                    file.clone(),
                    analysis
                        .symbols
                        .iter()
                        .map(|sym| sym.name.clone())
                        .collect(),
                )
            })
            .collect();
        let outside = rust_files
            .iter()
            .filter(|file| {
                !result.by_file.contains_key(file.as_str()) && !ambiguous.contains(file.as_str())
            })
            .count();
        if outside > 0 {
            warnings.push(format!("{outside} Rust files are outside the registered conventional Cargo crate module tree"));
        }
        Ok(result)
    }

    pub(super) fn resolve(&self, source: &str, import: &ParsedImport) -> Resolution {
        let specifier = &import.specifier;
        if let Some(name) = specifier.strip_prefix("mod ") {
            return resolved(
                self.external_modules
                    .get(&(source.into(), name.into()))
                    .cloned()
                    .flatten(),
                true,
            );
        }
        let mut parts = specifier.split("::").peekable();
        let explicit = matches!(parts.peek(), Some(&("crate" | "self" | "super")));
        let Some(module) = self.by_file.get(source) else {
            return resolved(None, explicit);
        };
        let mut scope: Vec<_> = module
            .name
            .split("::")
            .filter(|part| !part.is_empty())
            .collect();
        match parts.peek() {
            Some(&"crate") => {
                parts.next();
                scope.clear();
            }
            Some(&"self") => {
                parts.next();
            }
            Some(&"super") => {
                while parts.peek() == Some(&"super") {
                    parts.next();
                    if scope.pop().is_none() {
                        return resolved(None, true);
                    }
                }
            }
            _ => {}
        }
        let initial_scope = scope.len();
        scope.extend(parts);
        let exact = scope.join("::");
        let get = |name: &str| self.by_name.get(&(module.crate_root.clone(), name.into()));
        if let Some(target) = get(&exact) {
            return resolved(Some(target.clone()), true);
        }
        if let Some(leaf) = scope.pop() {
            let parent = scope.join("::");
            if let Some(target) = get(&parent) {
                if leaf == "*"
                    || self
                        .symbols
                        .get(target)
                        .is_some_and(|names| names.contains(leaf))
                {
                    return resolved(Some(target.clone()), true);
                }
            }
        }
        let local = explicit
            || (scope.get(initial_scope).is_some()
                && get(&scope[..=initial_scope].join("::")).is_some());
        resolved(None, local)
    }
}
