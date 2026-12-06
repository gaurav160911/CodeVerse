//! Data-only architecture policy shared by desktop and headless CI.
mod config;
mod report;
use crate::{checkpoint, intelligence, Dependency, DependencyKind, Graph};
pub use config::{Rule, RuleKind, RulesFile, Ruleset, Severity};
use serde::Serialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::atomic::AtomicBool,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub rule_id: String,
    pub severity: Severity,
    pub kind: RuleKind,
    pub message: String,
    pub file: Option<String>,
    pub target: Option<String>,
    pub specifier: Option<String>,
    pub line: Option<usize>,
    pub cycle_files: Vec<String>,
    pub cycle_size: usize,
    pub related_files_truncated: bool,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    pub files: usize,
    pub internal_dependencies: usize,
    pub unresolved_imports: usize,
    pub acknowledged_unresolved: usize,
    pub scan_warnings: usize,
    pub baseline_warnings: usize,
    pub baseline_unresolved: usize,
    pub unevaluated_rules: Vec<String>,
    pub languages: Vec<crate::LanguageCoverage>,
    pub unsupported_source_files: usize,
    pub excluded_by_language: usize,
    pub selected_languages: Vec<&'static str>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardianReport {
    pub schema_version: u32,
    pub report: String,
    pub repository: String,
    pub status: String,
    pub snapshot_id: String,
    pub baseline_snapshot_id: Option<String>,
    pub baseline_commit: Option<String>,
    pub config_path: String,
    pub config_fingerprint: String,
    pub rules: Vec<Rule>,
    pub allow_unresolved: Vec<String>,
    pub error_count: usize,
    pub warning_count: usize,
    pub total_findings: usize,
    pub findings_truncated: bool,
    pub findings: Vec<Finding>,
    pub coverage: Coverage,
    pub limitations: Vec<String>,
}
impl GuardianReport {
    pub fn exit_code(&self) -> i32 {
        if self.error_count > 0 {
            1
        } else if self.status == "incomplete" {
            2
        } else {
            0
        }
    }
}

fn evidence(edge: &Dependency) -> Option<usize> {
    edge.evidence
        .iter()
        .find(|e| edge.type_only || !e.type_only)
        .or(edge.evidence.first())
        .map(|e| e.line)
}
fn finding(rule: &Rule, file: Option<String>, message: String) -> Finding {
    Finding {
        rule_id: rule.id.clone(),
        severity: rule.severity,
        kind: rule.kind,
        message,
        file,
        target: None,
        specifier: None,
        line: None,
        cycle_files: vec![],
        cycle_size: 0,
        related_files_truncated: false,
    }
}
fn selected(edge: &Dependency, rule: &Rule) -> bool {
    rule.include_type_only.unwrap_or(true) || !edge.type_only
}
fn cycles(graph: &Graph, rule: &Rule) -> Vec<intelligence::Cycle> {
    if rule.include_type_only.unwrap_or(true) {
        graph.cycles.clone()
    } else {
        let edges = graph
            .dependencies
            .iter()
            .filter(|e| !e.type_only)
            .cloned()
            .collect::<Vec<_>>();
        intelligence::cycles(&graph.files, &edges)
    }
}

impl Ruleset {
    pub fn evaluate(
        &self,
        current: &Graph,
        baseline: Option<&Graph>,
        cancel: &AtomicBool,
    ) -> Result<GuardianReport, String> {
        checkpoint(cancel)?;
        let mut findings = vec![];
        let mut errors = 0;
        let mut warnings = 0;
        let mut total = 0;
        let mut unevaluated = vec![];
        let mut record = |finding: Finding| {
            total += 1;
            if finding.severity == Severity::Error {
                errors += 1
            } else {
                warnings += 1
            }
            if findings.len() < 1000 {
                findings.push(finding);
            }
        };
        for compiled in &self.compiled {
            checkpoint(cancel)?;
            let rule = &compiled.rule;
            match rule.kind {
                RuleKind::ForbidDependency | RuleKind::ForbidSpecifiers => {
                    for (index, edge) in current.dependencies.iter().enumerate() {
                        if index % 1024 == 0 {
                            checkpoint(cancel)?;
                        }
                        if !selected(edge, rule) || !compiled.from.is_match(&edge.source) {
                            continue;
                        }
                        let matched = if rule.kind == RuleKind::ForbidDependency {
                            edge.kind == DependencyKind::Internal
                                && edge
                                    .target
                                    .as_ref()
                                    .is_some_and(|target| compiled.targets.is_match(target))
                        } else {
                            compiled.targets.is_match(&edge.specifier)
                        };
                        if matched {
                            let mut item = finding(
                                rule,
                                Some(edge.source.clone()),
                                format!(
                                    "{} imports {}, which this rule forbids",
                                    edge.source,
                                    edge.target.as_deref().unwrap_or(&edge.specifier)
                                ),
                            );
                            item.target = edge.target.clone();
                            item.specifier = Some(edge.specifier.clone());
                            item.line = evidence(edge);
                            record(item);
                        }
                    }
                }
                RuleKind::NoCycles => {
                    if rule.new_only.unwrap_or(false) && baseline.is_none() {
                        unevaluated.push(rule.id.clone());
                        continue;
                    }
                    let old: BTreeSet<Vec<String>> = if rule.new_only.unwrap_or(false) {
                        cycles(baseline.ok_or("Baseline unavailable")?, rule)
                            .into_iter()
                            .map(|mut c| {
                                c.files.sort();
                                c.files
                            })
                            .collect()
                    } else {
                        BTreeSet::new()
                    };
                    for mut cycle in cycles(current, rule) {
                        checkpoint(cancel)?;
                        cycle.files.sort();
                        if old.contains(&cycle.files) {
                            continue;
                        }
                        let mut item = finding(
                            rule,
                            cycle.files.first().cloned(),
                            format!(
                                "{}circular dependency group contains {} files",
                                if rule.new_only.unwrap_or(false) {
                                    "New "
                                } else {
                                    ""
                                },
                                cycle.files.len()
                            ),
                        );
                        item.cycle_size = cycle.files.len();
                        item.related_files_truncated = cycle.files.len() > 40;
                        item.cycle_files = cycle.files.into_iter().take(40).collect();
                        record(item);
                    }
                }
                RuleKind::MaxFanout => {
                    let mut fanout: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
                    for (index, edge) in current.dependencies.iter().enumerate() {
                        if index % 1024 == 0 {
                            checkpoint(cancel)?;
                        }
                        if edge.kind == DependencyKind::Internal
                            && selected(edge, rule)
                            && compiled.from.is_match(&edge.source)
                        {
                            if let Some(target) = edge.target.as_deref() {
                                fanout.entry(&edge.source).or_default().insert(target);
                            }
                        }
                    }
                    let max = rule.max.ok_or("Fanout limit unavailable")?;
                    for (source, targets) in fanout {
                        if targets.len() > max {
                            record(finding(
                                rule,
                                Some(source.into()),
                                format!(
                                    "{source} imports {} distinct internal files; limit is {max}",
                                    targets.len()
                                ),
                            ));
                        }
                    }
                }
            }
        }
        findings.sort_by(|a, b| {
            a.rule_id
                .cmp(&b.rule_id)
                .then(a.file.cmp(&b.file))
                .then(a.specifier.cmp(&b.specifier))
        });
        let unresolved = current
            .dependencies
            .iter()
            .filter(|e| e.kind == DependencyKind::Unresolved)
            .collect::<Vec<_>>();
        let acknowledged = unresolved
            .iter()
            .filter(|e| self.allow_unresolved.is_match(&e.specifier))
            .count();
        let needs_baseline = self
            .config
            .rules
            .iter()
            .any(|r| r.kind == RuleKind::NoCycles && r.new_only.unwrap_or(false));
        let baseline_warnings = if needs_baseline {
            baseline.map_or(0, |g| g.warnings.len())
        } else {
            0
        };
        let baseline_unresolved = if needs_baseline {
            baseline.map_or(0, |g| {
                g.dependencies
                    .iter()
                    .filter(|e| {
                        e.kind == DependencyKind::Unresolved
                            && !self.allow_unresolved.is_match(&e.specifier)
                    })
                    .count()
            })
        } else {
            0
        };
        let incomplete = !current.warnings.is_empty()
            || unresolved.len() > acknowledged
            || baseline_warnings > 0
            || baseline_unresolved > 0
            || !unevaluated.is_empty();
        checkpoint(cancel)?;
        Ok(GuardianReport {schema_version:1,report:"CodeVerse Architecture Guardian".into(),repository:current.name.clone(),status:if errors>0{"failed"}else if incomplete{"incomplete"}else{"passed"}.into(),snapshot_id:current.snapshot_id.clone(),baseline_snapshot_id:baseline.map(|g|g.snapshot_id.clone()),baseline_commit:None,config_path:self.path.clone(),config_fingerprint:self.fingerprint.clone(),rules:self.config.rules.clone(),allow_unresolved:self.config.allow_unresolved.clone(),error_count:errors,warning_count:warnings,total_findings:total,findings_truncated:total>findings.len(),findings,coverage:Coverage {files:current.files.len(),internal_dependencies:current.dependencies.iter().filter(|e|e.kind==DependencyKind::Internal).count(),unresolved_imports:unresolved.len(),acknowledged_unresolved:acknowledged,scan_warnings:current.warnings.len(),baseline_warnings,baseline_unresolved,unevaluated_rules:unevaluated,languages:current.languages.clone(),unsupported_source_files:current.unsupported_source_files,excluded_by_language:current.excluded_by_language,selected_languages:current.selected_languages.clone()},limitations:vec!["Rules inspect the supported static dependencies listed in language coverage. Runtime and unsupported relation kinds are outside policy scope.".into(),"Dependency boundaries use resolved internal targets; specifier rules inspect raw static import strings.".into(),"Known external imports are outside internal-boundary checks. Unresolved exceptions are explicit policy acknowledgements.".into(),"Cycle rules compare SCC member sets; explicit type-only filtering describes syntax, not compiler emit.".into(),"Results belong to source/config snapshots. Rescan after edits; files can change during analysis.".into(),"Reports retain up to 1,000 findings and 40 related cycle files; full counts and truncation remain visible.".into()]})
    }
}
