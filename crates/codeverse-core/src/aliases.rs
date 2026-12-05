//! Bounded, read-only tsconfig/jsconfig paths support. Never executes config.
use crate::{read_bounded, resolver};
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    path::{Component, Path, PathBuf},
};

#[derive(Clone, Default)]
struct Config {
    base: Option<PathBuf>,
    origin: PathBuf,
    paths: BTreeMap<String, Vec<String>>,
    has_paths: bool,
}

#[derive(Default)]
pub struct Aliases {
    configs: BTreeMap<String, Config>,
}

pub struct Resolution {
    pub target: Option<String>,
    pub matched: bool,
}

fn normalized(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                result.pop();
            }
            other => result.push(other.as_os_str()),
        }
    }
    result
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    normalized(path)
        .strip_prefix(root)
        .ok()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

fn load(
    root: &Path,
    path: &Path,
    stack: &mut HashSet<PathBuf>,
    warnings: &mut Vec<String>,
    remaining: &mut usize,
) -> Option<Config> {
    if *remaining == 0 {
        return None;
    }
    *remaining -= 1;
    if *remaining == 0 {
        warnings.push(
            "Config inheritance work budget reached (512 loads); alias results may be partial"
                .into(),
        );
        return None;
    }
    let canonical = match path.canonicalize() {
        Ok(p) if p.starts_with(root) => p,
        _ => {
            warnings.push(format!(
                "{}: config is missing or outside the repository",
                path.display()
            ));
            return None;
        }
    };
    if stack.len() >= 16 || !stack.insert(canonical.clone()) {
        warnings.push(format!(
            "{}: circular or excessively deep config inheritance",
            path.display()
        ));
        return None;
    }
    let result = (|| {
        let text = read_bounded(&canonical).map_err(|e| format!("{}: {e}", path.display()))?;
        if text.len() > 65_536 {
            return Err("Configuration exceeds the 64 KiB limit".into());
        }
        let mut depth = 0usize;
        let mut quote = None;
        let mut escaped = false;
        let mut line_comment = false;
        let mut block_comment = false;
        let mut chars = text.chars().peekable();
        while let Some(ch) = chars.next() {
            if line_comment {
                if ch == '\n' {
                    line_comment = false;
                }
                continue;
            }
            if block_comment {
                if ch == '*' && chars.peek() == Some(&'/') {
                    chars.next();
                    block_comment = false;
                }
                continue;
            }
            if let Some(q) = quote {
                if escaped {
                    escaped = false;
                } else if ch == '\\' {
                    escaped = true;
                } else if ch == q {
                    quote = None;
                }
                continue;
            }
            if ch == '/' && chars.peek() == Some(&'/') {
                chars.next();
                line_comment = true;
                continue;
            }
            if ch == '/' && chars.peek() == Some(&'*') {
                chars.next();
                block_comment = true;
                continue;
            }
            if ch == '\'' || ch == '"' {
                quote = Some(ch);
                continue;
            }
            if ch == '{' || ch == '[' {
                depth += 1;
                if depth > 64 {
                    return Err("Configuration nesting exceeds 64 levels".into());
                }
            }
            if ch == '}' || ch == ']' {
                depth = depth.saturating_sub(1);
            }
        }
        let value: Value = json5::from_str(&text)
            .map_err(|e| format!("{}: invalid config: {e}", path.display()))?;
        let parent = canonical.parent().unwrap();
        let mut config = Config {
            origin: parent.to_owned(),
            ..Config::default()
        };
        if let Some(extends) = value.get("extends") {
            let bases = extends
                .as_array()
                .cloned()
                .unwrap_or_else(|| vec![extends.clone()]);
            if bases.len() > 16 {
                warnings.push("Config extends budget reached (16 bases)".into());
            }
            for base in bases.into_iter().take(16) {
                let Some(base) = base.as_str() else {
                    warnings.push("Config extends must contain paths".into());
                    continue;
                };
                if !base.starts_with('.') || Path::new(base).is_absolute() {
                    warnings.push(format!(
                        "{}: package/absolute config extends is unsupported: {base}",
                        path.display()
                    ));
                    continue;
                }
                let mut base_path = parent.join(base);
                if base_path.extension().is_none() {
                    base_path.set_extension("json");
                }
                if let Some(inherited) = load(root, &base_path, stack, warnings, remaining) {
                    if inherited.base.is_some() {
                        config.base = inherited.base;
                    }
                    if inherited.has_paths {
                        config.paths = inherited.paths;
                        config.origin = inherited.origin;
                        config.has_paths = true;
                    }
                }
            }
        }
        if let Some(options) = value.get("compilerOptions") {
            if let Some(base) = options.get("baseUrl").and_then(Value::as_str) {
                let candidate = normalized(&parent.join(base));
                if candidate.starts_with(root) {
                    config.base = Some(candidate);
                } else {
                    warnings.push(format!(
                        "{}: baseUrl outside repository is ignored",
                        path.display()
                    ));
                    config.base = None;
                }
            }
            if let Some(paths) = options.get("paths") {
                config.has_paths = true;
                config.paths.clear();
                config.origin = parent.to_owned();
                if let Some(paths) = paths.as_object() {
                    for (pattern, values) in paths.iter().take(256) {
                        if pattern.matches('*').count() > 1 {
                            warnings.push(format!("Unsupported paths pattern: {pattern}"));
                            continue;
                        }
                        let targets: Vec<_> = values
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter_map(Value::as_str)
                            .filter(|target| target.matches('*').count() <= 1)
                            .take(32)
                            .map(str::to_owned)
                            .collect();
                        config.paths.insert(pattern.clone(), targets);
                    }
                    if paths.len() > 256 {
                        warnings.push("Config paths budget exceeded (256 patterns)".into());
                    }
                } else {
                    warnings.push("compilerOptions.paths must be an object".into());
                }
            }
        }
        Ok::<_, String>(config)
    })();
    stack.remove(&canonical);
    match result {
        Ok(config) => Some(config),
        Err(error) => {
            warnings.push(error);
            None
        }
    }
}

impl Aliases {
    pub fn discover(root: &Path, files: &HashSet<String>, warnings: &mut Vec<String>) -> Self {
        let mut directories = BTreeSet::new();
        for file in files {
            let mut parent = Path::new(file).parent();
            while let Some(dir) = parent {
                directories.insert(dir.to_owned());
                parent = dir.parent();
            }
        }
        directories.insert(PathBuf::new());
        let mut result = Self::default();
        let mut remaining = 512;
        for directory in directories {
            for name in ["tsconfig.json", "jsconfig.json"] {
                let path = root.join(&directory).join(name);
                if !path.exists() {
                    continue;
                }
                if result.configs.len() >= 128 {
                    warnings.push("Config budget reached (128); remaining configs ignored".into());
                    return result;
                }
                if let Some(config) =
                    load(root, &path, &mut HashSet::new(), warnings, &mut remaining)
                {
                    result
                        .configs
                        .insert(directory.to_string_lossy().replace('\\', "/"), config);
                }
                break;
            }
        }
        result
    }

    pub fn resolve(
        &self,
        root: &Path,
        source: &str,
        specifier: &str,
        files: &HashSet<String>,
    ) -> Resolution {
        let mut result = Resolution {
            target: None,
            matched: false,
        };
        if specifier.starts_with('.') || specifier.starts_with('/') || specifier.contains('\\') {
            return result;
        }
        let config = self
            .configs
            .iter()
            .filter(|(dir, _)| dir.is_empty() || source.starts_with(&format!("{dir}/")))
            .max_by_key(|(dir, _)| dir.len())
            .map(|(_, c)| c);
        let Some(config) = config else {
            return result;
        };
        let mut patterns: Vec<_> = config
            .paths
            .iter()
            .filter_map(|(pattern, targets)| {
                if pattern == specifier {
                    return Some((usize::MAX, 0, "", targets));
                }
                let (prefix, suffix) = pattern.split_once('*')?;
                let middle = specifier.strip_prefix(prefix)?.strip_suffix(suffix)?;
                Some((prefix.len(), suffix.len(), middle, targets))
            })
            .collect();
        patterns.sort_by_key(|a| std::cmp::Reverse((a.0, a.1)));
        if let Some((_, _, middle, targets)) = patterns.first() {
            result.matched = true;
            let base = config.base.as_ref().unwrap_or(&config.origin);
            for target in *targets {
                let substituted = target.replace('*', middle);
                if Path::new(&substituted).is_absolute() || substituted.contains('\\') {
                    continue;
                }
                if let Some(candidate) = relative(root, &base.join(substituted)) {
                    if let Some(target) =
                        resolver::resolve("__root__.ts", &format!("./{candidate}"), files)
                    {
                        result.target = Some(target);
                        break;
                    }
                }
            }
        } else if let Some(base) = &config.base {
            if let Some(candidate) = relative(root, &base.join(specifier)) {
                result.target = resolver::resolve("__root__.ts", &format!("./{candidate}"), files);
            }
        }
        result
    }
}
