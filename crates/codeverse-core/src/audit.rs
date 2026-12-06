//! Deterministic structural audit. Does not execute tests or infer change authorship.
mod symbols;
use crate::{
    checkpoint, content_hash,
    guardian::{Finding, Ruleset},
    semantic::api_diff,
    Dependency, DependencyKind, Graph, Repository,
};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
    sync::atomic::AtomicBool,
};

fn identity(finding: &Finding) -> String {
    content_hash(
        &serde_json::to_string(&(
            &finding.rule_id,
            finding.kind,
            &finding.file,
            &finding.target,
            &finding.specifier,
            &finding.cycle_files,
            finding.cycle_size,
        ))
        .expect("Serializable finding"),
    )
}
fn dependency_key(edge: &Dependency) -> String {
    serde_json::to_string(&(
        &edge.source,
        &edge.specifier,
        &edge.target,
        &edge.kind,
        edge.type_only,
    ))
    .expect("Serializable edge")
}
fn test_candidate(file: &str) -> bool {
    let lower = file.to_ascii_lowercase();
    lower
        .split('/')
        .any(|s| matches!(s, "test" | "tests" | "__tests__" | "spec"))
        || lower.contains(".test.")
        || lower.contains(".spec.")
}

/// Full counts are retained; exported rows/paths are bounded independently.
pub fn impact(
    graph: &Graph,
    seeds: &BTreeSet<String>,
    include_types: bool,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    checkpoint(cancel)?;
    let ids: BTreeSet<_> = graph.files.iter().map(|f| f.id.as_str()).collect();
    let roots: BTreeSet<_> = seeds
        .iter()
        .filter(|s| ids.contains(s.as_str()))
        .cloned()
        .collect();
    let mut reverse: BTreeMap<&str, Vec<&Dependency>> = BTreeMap::new();
    for edge in &graph.dependencies {
        if edge.kind == DependencyKind::Internal && (include_types || !edge.type_only) {
            if let Some(target) = &edge.target {
                reverse.entry(target).or_default().push(edge);
            }
        }
    }
    for edges in reverse.values_mut() {
        edges.sort_by_key(|e| (&e.source, &e.specifier));
    }
    let walk = |value_only: bool| -> Result<BTreeMap<String, &Dependency>, String> {
        let mut seen = roots.clone();
        let mut queue: Vec<_> = roots.iter().cloned().collect();
        let mut parents = BTreeMap::new();
        let mut i = 0;
        while i < queue.len() {
            checkpoint(cancel)?;
            for edge in reverse.get(queue[i].as_str()).into_iter().flatten() {
                if (!value_only || !edge.type_only) && seen.insert(edge.source.clone()) {
                    parents.insert(edge.source.clone(), *edge);
                    queue.push(edge.source.clone());
                }
            }
            i += 1;
        }
        Ok(parents)
    };
    let all = walk(false)?;
    let values = walk(true)?;
    let mut rows = Vec::new();
    for file in all.keys().take(250) {
        checkpoint(cancel)?;
        let parents = if values.contains_key(file) {
            &values
        } else {
            &all
        };
        let mut cursor = file.as_str();
        let mut seen = BTreeSet::new();
        let mut path = Vec::new();
        let mut distance = 0;
        while let Some(edge) = parents.get(cursor) {
            if !seen.insert(cursor) {
                break;
            }
            distance += 1;
            if path.len() < 40 {
                path.push(json!({"source":edge.source,"target":edge.target,"specifier":edge.specifier,"typeOnly":edge.type_only,"line":edge.evidence.iter().find(|e|edge.type_only||!e.type_only).or(edge.evidence.first()).map(|e|e.line),"occurrences":edge.occurrences,"evidenceTruncated":edge.evidence_truncated}));
            }
            cursor = edge.target.as_deref().unwrap_or("");
        }
        rows.push(json!({"file":file,"root":cursor,"distance":distance,"route":if values.contains_key(file){"value-imports"}else{"type-mediated"},"testCandidate":test_candidate(file),"path":path,"pathTruncated":distance>40}));
    }
    let tests: Vec<_> = all.keys().filter(|f| test_candidate(f)).collect();
    Ok(
        json!({"snapshotId":graph.snapshot_id,"seedCount":roots.len(),"seeds":roots.iter().take(250).collect::<Vec<_>>(),"totalAffected":all.len(),"rows":rows,"rowsTruncated":all.len()>250,"seedsTruncated":roots.len()>250,"includeTypeOnly":include_types,"candidateTests":tests.iter().take(250).collect::<Vec<_>>(),"totalCandidateTests":tests.len(),"candidateTestsTruncated":tests.len()>250}),
    )
}

pub struct Options<'a> {
    pub config: &'a str,
    pub runtime: Option<&'a Path>,
    pub include_type_only: bool,
}

pub fn policy_fingerprint(repository: &Repository, path: &str) -> Result<String, String> {
    Ruleset::read(&repository.root, path).map(|rules| rules.fingerprint)
}

pub fn current_policy_fingerprint(root: &Path, path: &str) -> Result<String, String> {
    Ruleset::read(root, path).map(|rules| rules.fingerprint)
}

pub fn evaluate_review(
    review: &crate::git::GitReview,
    options: Options<'_>,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    let changes = json!({
        "paths": review.changes.iter().take(1000).collect::<Vec<_>>(),
        "totalPaths": review.changes.len(),
        "truncated": review.changes.len() > 1000,
    });
    evaluate(
        Some(&review.baseline.repository),
        &review.current,
        Some(&review.candidate.commit),
        &changes,
        review.warnings.len(),
        options,
        cancel,
    )
}

pub fn validate_report_size(report: &Value) -> Result<(), String> {
    if serde_json::to_vec_pretty(report)
        .map_err(|e| e.to_string())?
        .len()
        > 8 * 1024 * 1024
    {
        return Err("Audit report exceeds 8 MiB; reduce analysis scope".into());
    }
    Ok(())
}

/// `runtime: None` is an explicit file-only scope; unavailable requested semantics
/// produces incomplete coverage, never an implicit clean downgrade.
pub fn evaluate(
    before: Option<&Repository>,
    current: &Repository,
    commit: Option<&str>,
    git_changes: &Value,
    review_warnings: usize,
    options: Options<'_>,
    cancel: &AtomicBool,
) -> Result<Value, String> {
    checkpoint(cancel)?;
    if current.graph.dependencies.len() > 100000
        || before.is_some_and(|b| b.graph.dependencies.len() > 100000)
    {
        return Err("Audit exceeds the 100,000-dependency budget".into());
    }
    let current_rules = Ruleset::read(&current.root, options.config)?;
    let baseline_rules = before.and_then(|b| Ruleset::read(&b.root, options.config).ok());
    let after_policy = current_rules.evaluate(&current.graph, before.map(|b| &b.graph), cancel)?;
    let old_policy = before
        .zip(baseline_rules.as_ref())
        .map(|(b, rules)| rules.evaluate(&b.graph, Some(&b.graph), cancel))
        .transpose()?;
    // A weakened current policy cannot silently erase the reviewed policy's failures.
    let reviewed_policy_on_current = baseline_rules
        .as_ref()
        .map(|r| r.evaluate(&current.graph, before.map(|b| &b.graph), cancel))
        .transpose()?;
    let policy_changed = before.is_some()
        && baseline_rules.as_ref().map(|r| &r.fingerprint) != Some(&current_rules.fingerprint);
    let mut prior: BTreeMap<_, _> = old_policy
        .as_ref()
        .into_iter()
        .flat_map(|r| &r.findings)
        .map(|f| (identity(f), f))
        .collect();
    let mut findings = Vec::new();
    let mut blocking = BTreeSet::new();
    let mut current_ids = BTreeMap::new();
    for finding in &after_policy.findings {
        let id = identity(finding);
        current_ids.insert(id.clone(), finding.severity);
        let previous = prior.remove(&id);
        let state = if finding.related_files_truncated {
            "unclassified"
        } else if before.is_none() {
            "current"
        } else if baseline_rules.is_none() {
            "unclassified"
        } else if previous.is_some() {
            "existing"
        } else {
            "new"
        };
        if finding.severity == crate::guardian::Severity::Error {
            blocking.insert(id.clone());
        }
        findings.push(json!({"id":id,"state":state,"snapshot":"current","policy":"current","finding":finding}));
    }
    for (id, finding) in prior {
        findings.push(json!({"id":id,"state":if finding.related_files_truncated{"unclassified"}else{"resolved"},"snapshot":"baseline","policy":"baseline","finding":finding}));
    }
    if let Some(reviewed) = &reviewed_policy_on_current {
        for finding in &reviewed.findings {
            let id = identity(finding);
            if finding.severity == crate::guardian::Severity::Error {
                blocking.insert(id.clone());
            }
            if current_ids.get(&id) != Some(&finding.severity) {
                findings.push(json!({"id":id,"state":"review-policy","snapshot":"current","policy":"baseline","finding":finding}));
            }
        }
    }
    findings.sort_by_key(|f| f.to_string());
    let total_findings = findings.len();
    let findings_truncated = total_findings > 1000;
    findings.truncate(1000);
    let mut changed = Vec::new();
    let mut seeds = BTreeSet::new();
    let mut deleted = BTreeSet::new();
    let mut added_edges = Vec::new();
    let mut removed_edges = Vec::new();
    let mut added_cycles = Vec::new();
    let mut removed_cycles = Vec::new();
    if let Some(before) = before {
        let old: BTreeMap<_, _> = before.graph.files.iter().map(|f| (&f.id, f)).collect();
        let new: BTreeMap<_, _> = current.graph.files.iter().map(|f| (&f.id, f)).collect();
        for file in old
            .keys()
            .chain(new.keys())
            .copied()
            .collect::<BTreeSet<_>>()
        {
            let kind = match (old.get(file), new.get(file)) {
                (None, Some(_)) => Some("added"),
                (Some(_), None) => {
                    deleted.insert(file.clone());
                    Some("removed")
                }
                (Some(a), Some(b)) if a.normalized_hash != b.normalized_hash => Some("modified"),
                _ => None,
            };
            if let Some(kind) = kind {
                seeds.insert(file.clone());
                changed.push(json!({"file":file,"kind":kind}));
            }
        }
        let old: BTreeMap<_, _> = before
            .graph
            .dependencies
            .iter()
            .map(|e| (dependency_key(e), e))
            .collect();
        let new: BTreeMap<_, _> = current
            .graph
            .dependencies
            .iter()
            .map(|e| (dependency_key(e), e))
            .collect();
        for (key, edge) in &new {
            if !old.contains_key(key) {
                seeds.insert(edge.source.clone());
                added_edges.push(*edge);
            }
        }
        for (key, edge) in &old {
            if !new.contains_key(key) {
                seeds.insert(edge.source.clone());
                removed_edges.push(*edge);
            }
        }
        let old: BTreeSet<_> = before
            .graph
            .cycles
            .iter()
            .map(|c| c.files.clone())
            .collect();
        let new: BTreeSet<_> = current
            .graph
            .cycles
            .iter()
            .map(|c| c.files.clone())
            .collect();
        added_cycles = new.difference(&old).cloned().collect();
        removed_cycles = old.difference(&new).cloned().collect();
    }
    let current_impact = impact(&current.graph, &seeds, options.include_type_only, cancel)?;
    let baseline_impact = before
        .map(|b| impact(&b.graph, &seeds, options.include_type_only, cancel))
        .transpose()?;
    let deleted_impact = before
        .map(|b| impact(&b.graph, &deleted, options.include_type_only, cancel))
        .transpose()?;
    let mut tests = BTreeMap::new();
    for (side, result) in [
        ("current", Some(&current_impact)),
        ("baseline", baseline_impact.as_ref()),
        ("baseline-deleted", deleted_impact.as_ref()),
    ] {
        for file in result
            .into_iter()
            .flat_map(|v| v["candidateTests"].as_array())
            .flatten()
        {
            tests.insert((side.to_string(),file.as_str().unwrap_or("").to_string()),json!({"file":file,"snapshot":side,"reason":"Static reverse import path to a changed source","executed":false}));
        }
    }
    let mut semantic_incomplete = false;
    let mut semantic_tests_truncated = false;
    let semantic = if let Some(runtime) = options.runtime {
        let current_semantic = current.semantics(runtime, cancel);
        let baseline_semantic = before.map(|b| b.semantics(runtime, cancel)).transpose();
        match (current_semantic, baseline_semantic) {
            (Ok(after), Ok(before)) => {
                let outside_compiler =
                    |report: &Value| report["filesOutsideCompilerScope"].as_u64().unwrap_or(0);
                semantic_incomplete = after["status"] != "complete"
                    || outside_compiler(&after) > 0
                    || before
                        .as_ref()
                        .is_some_and(|r| r["status"] != "complete" || outside_compiler(r) > 0);
                let api = before.as_ref().map(|b| api_diff(b, &after));
                let export_seeds = |side: &str| -> BTreeSet<&str> {
                    api.as_ref()
                        .and_then(|value| value["changes"].as_array())
                        .into_iter()
                        .flatten()
                        .filter_map(|row| row[side]["target"].as_str())
                        .collect()
                };
                let current_symbols = symbols::impact(
                    &after,
                    &seeds,
                    &export_seeds("after"),
                    options.include_type_only,
                    cancel,
                )?;
                let before_symbols = before
                    .as_ref()
                    .map(|b| {
                        symbols::impact(
                            b,
                            &seeds,
                            &export_seeds("before"),
                            options.include_type_only,
                            cancel,
                        )
                    })
                    .transpose()?;
                let deleted_symbols = before
                    .as_ref()
                    .map(|b| {
                        let removed = api
                            .as_ref()
                            .and_then(|value| value["changes"].as_array())
                            .into_iter()
                            .flatten()
                            .filter(|row| row["kind"] == "removed")
                            .filter_map(|row| row["before"]["target"].as_str())
                            .collect();
                        symbols::impact(b, &deleted, &removed, options.include_type_only, cancel)
                    })
                    .transpose()?;
                for (side, data) in [
                    ("current", Some(&current_symbols)),
                    ("baseline", before_symbols.as_ref()),
                    ("baseline-deleted", deleted_symbols.as_ref()),
                ] {
                    if let Some(data) = data {
                        semantic_tests_truncated |= data["candidateTestsTruncated"] == true;
                        for file in data["candidateTests"].as_array().into_iter().flatten() {
                            let identity = (
                                side.to_string(),
                                file.as_str().unwrap_or_default().to_string(),
                            );
                            tests.entry(identity).and_modify(|entry| {
                                entry["reason"] = json!("Static import path and compiler reference to changed code");
                            }).or_insert_with(|| json!({"file":file,"snapshot":side,"reason":"Compiler reference to changed code","executed":false}));
                        }
                    }
                }
                json!({"status":if semantic_incomplete{"incomplete"}else{"complete"},"currentSnapshotId":after["snapshotId"],"baselineSnapshotId":before.as_ref().map(|r|r["snapshotId"].clone()),"currentCoverage":after["coverage"],"currentFilesOutsideCompilerScope":outside_compiler(&after),"baselineFilesOutsideCompilerScope":before.as_ref().map(outside_compiler),"baselineCoverage":before.as_ref().map(|r|r["coverage"].clone()),"apiDiff":api,"symbolImpact":{"current":current_symbols,"baseline":before_symbols,"deleted":deleted_symbols},"fileFallback":semantic_incomplete})
            }
            _ => {
                checkpoint(cancel)?;
                semantic_incomplete = true;
                json!({"status":"unavailable","fileFallback":true,"reason":"Requested compiler evidence could not be completed. File evidence remains available."})
            }
        }
    } else {
        json!({"status":"not-requested","reason":"Explicit file-only audit scope"})
    };
    let related_truncated = after_policy
        .findings
        .iter()
        .any(|f| f.related_files_truncated)
        || old_policy
            .as_ref()
            .is_some_and(|r| r.findings.iter().any(|f| f.related_files_truncated));
    let incomplete = policy_changed
        || after_policy.coverage.scan_warnings > 0
        || after_policy.coverage.baseline_warnings > 0
        || after_policy.coverage.unresolved_imports > after_policy.coverage.acknowledged_unresolved
        || after_policy.coverage.baseline_unresolved > 0
        || !after_policy.coverage.unevaluated_rules.is_empty()
        || semantic_incomplete
        || review_warnings > 0
        || before.is_some_and(|snapshot| !snapshot.graph.warnings.is_empty())
        || after_policy.status == "incomplete"
        || old_policy
            .as_ref()
            .is_some_and(|r| r.status == "incomplete")
        || findings_truncated
        || after_policy.findings_truncated
        || old_policy.as_ref().is_some_and(|r| r.findings_truncated)
        || related_truncated;
    let has_errors = after_policy.error_count > 0
        || reviewed_policy_on_current
            .as_ref()
            .is_some_and(|r| r.error_count > 0);
    let status = if has_errors {
        "failed"
    } else if incomplete {
        "incomplete"
    } else {
        "passed"
    };
    checkpoint(cancel)?;
    Ok(
        json!({"schemaVersion":1,"report":"CodeVerse Structural Change Audit","status":status,"exitCode":if status=="failed"{1}else if status=="incomplete"{2}else{0},"mode":if before.is_some(){"reviewed-baseline"}else{"current-snapshot"},"baselineCommit":commit,"baselineSnapshotId":before.map(|b|&b.graph.snapshot_id),"currentSnapshotId":current.graph.snapshot_id,"blockingFindings":blocking.len(),"currentPolicyErrors":after_policy.error_count,"reviewedPolicyErrors":reviewed_policy_on_current.as_ref().map(|r|r.error_count),"blockingFindingsTruncated":after_policy.findings_truncated||reviewed_policy_on_current.as_ref().is_some_and(|r|r.findings_truncated),"policy":{"currentFingerprint":current_rules.fingerprint,"baselineFingerprint":baseline_rules.as_ref().map(|r|&r.fingerprint),"changed":policy_changed,"reviewRequired":policy_changed,"baselineAvailable":baseline_rules.is_some(),"currentRules":after_policy.rules,"baselineRules":old_policy.as_ref().map(|r|&r.rules),"currentAcknowledgements":after_policy.allow_unresolved,"baselineAcknowledgements":old_policy.as_ref().map(|r|&r.allow_unresolved)},"findings":findings,"totalFindings":total_findings,"findingsTruncated":findings_truncated,"changes":{"files":changed.iter().take(250).collect::<Vec<_>>(),"totalFiles":changed.len(),"filesTruncated":changed.len()>250,"addedDependencies":added_edges.iter().take(250).collect::<Vec<_>>(),"totalAddedDependencies":added_edges.len(),"removedDependencies":removed_edges.iter().take(250).collect::<Vec<_>>(),"totalRemovedDependencies":removed_edges.len(),"newCycleGroups":added_cycles.iter().take(250).collect::<Vec<_>>(),"totalNewCycleGroups":added_cycles.len(),"removedCycleGroups":removed_cycles.iter().take(250).collect::<Vec<_>>(),"totalRemovedCycleGroups":removed_cycles.len()},"impact":{"current":current_impact,"baseline":baseline_impact,"deleted":deleted_impact},"testCandidates":tests.values().take(250).collect::<Vec<_>>(),"totalTestCandidatesRetained":tests.len(),"testCandidatesIncomplete":tests.len()>250||semantic_tests_truncated||current_impact["candidateTestsTruncated"]==true||baseline_impact.as_ref().is_some_and(|v|v["candidateTestsTruncated"]==true)||deleted_impact.as_ref().is_some_and(|v|v["candidateTestsTruncated"]==true),"testsExecuted":false,"gitChanges":git_changes,"semantic":semantic,"coverage":{"current":after_policy.coverage,"baseline":old_policy.as_ref().map(|r|&r.coverage),"reviewWarnings":review_warnings,"incomplete":incomplete,"relatedEvidenceTruncated":related_truncated,"semanticRequired":options.runtime.is_some()},"limitations":["Static structural evidence is not a prediction of runtime failures or test success.","Test files are path/import candidates; no project tests or scripts execute.","Report paths are relative, but names/specifiers/signatures may still be sensitive.","Git renames are additions/deletions. Source snapshots are bounded and non-atomic.","Current and baseline policies are retained separately; changed policy prevents a silent clean pass.","Symbol impact uses compiler-backed references and calls. File impact remains available independently."]}),
    )
}

pub fn markdown(report: &Value) -> String {
    let escape = |value: &Value| {
        value
            .as_str()
            .unwrap_or("")
            .chars()
            .map(|c| {
                if matches!(c, '\r' | '\n') {
                    " ".into()
                } else if matches!(
                    c,
                    '&' | '<' | '>' | '|' | '`' | '*' | '_' | '[' | ']' | '(' | ')' | '#' | '\\'
                ) {
                    format!("&#{};", c as u32)
                } else {
                    c.to_string()
                }
            })
            .collect::<String>()
    };
    let mut lines = vec![
        "# CodeVerse Structural Change Audit".into(),
        format!("Status: {}", escape(&report["status"])),
        format!("Snapshot: {}", escape(&report["currentSnapshotId"])),
        format!("Baseline: {}", escape(&report["baselineCommit"])),
        format!("Policy changed: {}", report["policy"]["changed"]),
        "Candidate tests were not executed.".into(),
    ];
    for item in report["findings"].as_array().into_iter().flatten() {
        lines.push(format!(
            "- {} / {}: {} — {}:{}",
            escape(&item["state"]),
            escape(&item["finding"]["severity"]),
            escape(&item["finding"]["ruleId"]),
            escape(&item["finding"]["file"]),
            item["finding"]["line"]
        ));
        lines.push(escape(&item["finding"]["message"]));
    }
    lines.push(format!(
        "Retained findings: {}; total: {}; truncated: {}",
        report["findings"].as_array().map_or(0, Vec::len),
        report["totalFindings"],
        report["findingsTruncated"]
    ));
    lines.push(format!(
        "Policy fingerprints: baseline {} / current {}",
        escape(&report["policy"]["baselineFingerprint"]),
        escape(&report["policy"]["currentFingerprint"])
    ));
    lines.push("## Changed source files".into());
    for file in report["changes"]["files"].as_array().into_iter().flatten() {
        lines.push(format!(
            "- {}: {}",
            escape(&file["kind"]),
            escape(&file["file"])
        ));
    }
    lines.push(format!(
        "Total changed files: {}; list truncated: {}",
        report["changes"]["totalFiles"], report["changes"]["filesTruncated"]
    ));
    for side in ["current", "baseline", "deleted"] {
        let result = &report["impact"][side];
        if result.is_null() {
            continue;
        }
        lines.push(format!("## Impact evidence: {side}"));
        lines.push(format!(
            "Affected: {}; retained rows truncated: {}",
            result["totalAffected"], result["rowsTruncated"]
        ));
        for row in result["rows"].as_array().into_iter().flatten().take(100) {
            lines.push(format!(
                "- {} ({} imports)",
                escape(&row["file"]),
                row["distance"]
            ));
            for step in row["path"].as_array().into_iter().flatten() {
                lines.push(format!(
                    "  - {}:{} imports {}{}",
                    escape(&step["source"]),
                    step["line"],
                    escape(&step["target"]),
                    if step["typeOnly"] == true {
                        " (type-only)"
                    } else {
                        ""
                    }
                ));
            }
        }
    }
    lines.push("## Candidate tests — not executed".into());
    for item in report["testCandidates"].as_array().into_iter().flatten() {
        lines.push(format!(
            "- {}: {}",
            escape(&item["snapshot"]),
            escape(&item["file"])
        ));
    }
    lines.push(format!(
        "Semantic scope: {}",
        escape(&report["semantic"]["status"])
    ));
    if let Some(changes) = report["semantic"]["apiDiff"]["changes"].as_array() {
        lines.push("## Public API difference candidates".into());
        for c in changes {
            lines.push(format!(
                "- {}: {} / {}",
                escape(&c["kind"]),
                escape(&c["file"]),
                escape(&c["name"])
            ));
        }
    }
    lines.push(format!("Incomplete coverage: {}. Markdown retains at most 100 impact rows/view and 40 steps/path; JSON carries full retained totals and truncation metadata.",report["coverage"]["incomplete"]));
    lines.join("\n\n") + "\n"
}
