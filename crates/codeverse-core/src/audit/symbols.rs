use super::{checkpoint, json, test_candidate, BTreeMap, BTreeSet, Value};
use std::sync::atomic::AtomicBool;

/// Walk only compiler-backed relationships inside this snapshot.
pub(super) fn impact(
    report: &Value,
    files: &BTreeSet<String>,
    export_targets: &BTreeSet<&str>,
    include_types: bool,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    let declarations: BTreeMap<&str, &Value> = report["symbols"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|symbol| Some((symbol["id"].as_str()?, symbol)))
        .collect();
    let mut reverse: BTreeMap<&str, Vec<(&str, &Value)>> = BTreeMap::new();
    for relation in report["relations"].as_array().into_iter().flatten() {
        if relation["resolution"] != "compiler-resolved"
            || (!include_types && relation["typeOnly"] == true)
        {
            continue;
        }
        if let Some(target) = relation["target"]
            .as_str()
            .filter(|id| declarations.contains_key(id))
        {
            let Some(importer) = relation["source"]
                .as_str()
                .or_else(|| relation["file"].as_str())
            else {
                continue;
            };
            if relation["source"].is_string() && !declarations.contains_key(importer) {
                continue;
            }
            reverse
                .entry(target)
                .or_default()
                .push((importer, relation));
        }
    }
    let mut queue: Vec<&str> = declarations
        .iter()
        .filter_map(|(&id, declaration)| {
            let file = declaration["file"].as_str()?;
            (files.contains(file) || export_targets.contains(id)).then_some(id)
        })
        .collect();
    let seed_count = queue.len();
    let mut seen: BTreeSet<_> = queue.iter().copied().collect();
    let mut paths = BTreeMap::new();
    let mut index = 0;
    while let Some(&target) = queue.get(index) {
        checkpoint(cancel)?;
        for &(importer, relation) in reverse.get(target).into_iter().flatten() {
            if seen.insert(importer) {
                queue.push(importer);
                paths.insert(importer, (target, relation));
            }
        }
        index += 1;
    }
    let mut tests = BTreeSet::new();
    let mut rows = Vec::new();
    for &id in &queue[seed_count..] {
        checkpoint(cancel)?;
        let (_, first) = paths[id];
        let file = first["file"].as_str().unwrap_or_default();
        if test_candidate(file) {
            tests.insert(file);
        }
        if rows.len() >= 100 {
            continue;
        }
        let mut path = Vec::new();
        let mut cursor = id;
        let mut distance = 0;
        while let Some(&(target, relation)) = paths.get(cursor) {
            distance += 1;
            if path.len() < 40 {
                path.push(json!({
                    "source": relation["file"], "line": relation["line"], "endLine": relation["endLine"],
                    "column": relation["column"], "endColumn": relation["endColumn"],
                    "target": declarations[target]["file"], "targetSymbol": declarations[target]["name"],
                    "kind": relation["kind"], "confidence": relation["resolution"], "typeOnly": relation["typeOnly"],
                }));
            }
            cursor = target;
        }
        rows.push(json!({
            "id": id, "file": file, "symbol": declarations.get(id).map(|s| &s["name"]),
            "root": cursor, "distance": distance, "path": path, "pathTruncated": distance > 40,
        }));
    }
    Ok(json!({
        "snapshotId": report["snapshotId"], "seedCount": seed_count, "totalAffected": paths.len(),
        "rows": rows, "rowsTruncated": paths.len() > 100, "includeTypeOnly": include_types,
        "candidateTests": tests.iter().take(250).collect::<Vec<_>>(),
        "totalCandidateTests": tests.len(), "candidateTestsTruncated": tests.len() > 250,
    }))
}
