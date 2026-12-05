use std::collections::HashSet;

const EXTENSIONS: &[&str] = &["ts", "tsx", "js", "jsx", "mts", "cts", "mjs", "cjs"];

pub fn resolve(source: &str, specifier: &str, files: &HashSet<String>) -> Option<String> {
    if specifier != "."
        && specifier != ".."
        && !specifier.starts_with("./")
        && !specifier.starts_with("../")
    {
        return None;
    }
    if specifier.contains(['\\', '?', '#']) {
        return None;
    }
    let mut parts: Vec<_> = source.split('/').collect();
    parts.pop();
    for part in specifier.split('/') {
        match part {
            "." | "" => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    let base = parts.join("/");
    // Explicit extensions are authoritative; .js/.mjs/.cjs imports can also
    // refer to TypeScript sources, as in projects compiled with NodeNext.
    if files.contains(&base) {
        return Some(base);
    }
    for (js, ts) in [
        (".js", ".ts"),
        (".js", ".tsx"),
        (".jsx", ".tsx"),
        (".mjs", ".mts"),
        (".cjs", ".cts"),
    ] {
        if let Some(stem) = base.strip_suffix(js) {
            let candidate = format!("{stem}{ts}");
            if files.contains(&candidate) {
                return Some(candidate);
            }
        }
    }
    if !base.rsplit('/').next().is_some_and(|p| p.contains('.')) {
        for ext in EXTENSIONS {
            let candidate = format!("{base}.{ext}");
            if files.contains(&candidate) {
                return Some(candidate);
            }
        }
    }
    for ext in EXTENSIONS {
        let candidate = if base.is_empty() {
            format!("index.{ext}")
        } else {
            format!("{base}/index.{ext}")
        };
        if files.contains(&candidate) {
            return Some(candidate);
        }
    }
    None
}
