use super::GuardianReport;
fn escape(text: impl std::fmt::Display) -> String {
    text.to_string()
        .replace(['\r', '\n'], " ")
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('`', "\\`")
        .replace('[', "\\[")
        .replace(']', "\\]")
        .replace('|', "\\|")
}
impl GuardianReport {
    pub fn markdown(&self) -> String {
        let mut lines = vec![
            "# CodeVerse Architecture Guardian".into(),
            format!("Repository: {}", escape(&self.repository)),
            format!("Status: {}", self.status),
            format!("Snapshot: {}", self.snapshot_id),
            format!(
                "Rules: {} ({})",
                escape(&self.config_path),
                self.config_fingerprint
            ),
            format!(
                "Errors: {}; warnings: {}; total findings: {}",
                self.error_count, self.warning_count, self.total_findings
            ),
            format!("Findings truncated: {}", self.findings_truncated),
            format!(
                "Coverage: {} files; {} scan warnings; {} unresolved imports ({} acknowledged)",
                self.coverage.files,
                self.coverage.scan_warnings,
                self.coverage.unresolved_imports,
                self.coverage.acknowledged_unresolved
            ),
            String::new(),
        ];
        if let Some(commit) = &self.baseline_commit {
            lines.push(format!("Reviewed baseline: {commit}"));
        }
        if !self.coverage.unevaluated_rules.is_empty() {
            lines.push(format!(
                "Unevaluated rules: {}",
                self.coverage.unevaluated_rules.join(", ")
            ));
        }
        for item in &self.findings {
            lines.push(format!(
                "- {:?} [{}] {}{}: {}",
                item.severity,
                escape(&item.rule_id),
                escape(item.file.as_deref().unwrap_or("repository")),
                item.line.map_or(String::new(), |n| format!(":{n}")),
                escape(&item.message)
            ));
            if !item.cycle_files.is_empty() {
                lines.push(format!(
                    "  Related files: {}{}",
                    item.cycle_files
                        .iter()
                        .map(escape)
                        .collect::<Vec<_>>()
                        .join(", "),
                    if item.related_files_truncated {
                        " (partial)"
                    } else {
                        ""
                    }
                ));
            }
        }
        lines.push(String::new());
        lines.extend(self.limitations.iter().map(|s| format!("- {s}")));
        lines.join("\n") + "\n"
    }
}
