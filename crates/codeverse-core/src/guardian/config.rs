use globset::{GlobBuilder, GlobSet, GlobSetBuilder};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::File,
    io::Read,
    path::{Component, Path},
};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    #[default]
    Error,
    Warning,
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RuleKind {
    ForbidDependency,
    ForbidSpecifiers,
    NoCycles,
    MaxFanout,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Rule {
    pub id: String,
    pub kind: RuleKind,
    #[serde(default)]
    pub severity: Severity,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub specifiers: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_type_only: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub new_only: Option<bool>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RulesFile {
    pub schema_version: u32,
    #[serde(default)]
    pub allow_unresolved: Vec<String>,
    pub rules: Vec<Rule>,
}
pub(super) struct CompiledRule {
    pub rule: Rule,
    pub from: GlobSet,
    pub targets: GlobSet,
}
pub struct Ruleset {
    pub(super) config: RulesFile,
    pub(super) compiled: Vec<CompiledRule>,
    pub(super) allow_unresolved: GlobSet,
    pub fingerprint: String,
    pub path: String,
}

fn patterns(values: &[String], paths: bool, max: usize) -> Result<GlobSet, String> {
    if values.len() > max {
        return Err(format!("At most {max} patterns are allowed per scope"));
    }
    let mut builder = GlobSetBuilder::new();
    for pattern in values {
        if pattern.is_empty()
            || pattern.len() > 256
            || pattern.chars().any(char::is_control)
            || pattern.contains('\\')
            || (paths
                && (pattern.starts_with('/')
                    || pattern.contains(':')
                    || pattern.split('/').any(|p| p == ".." || p == ".")))
        {
            return Err("Patterns must be bounded relative globs with forward slashes; no traversal or control characters".into());
        }
        builder.add(
            GlobBuilder::new(pattern)
                .literal_separator(true)
                .backslash_escape(false)
                .build()
                .map_err(|e| format!("Invalid glob: {e}"))?,
        );
    }
    builder
        .build()
        .map_err(|e| format!("Cannot compile rule patterns: {e}"))
}
impl Ruleset {
    pub fn parse(content: &str) -> Result<Self, String> {
        if content.len() > 65_536 {
            return Err("Rules configuration exceeds 64 KiB".into());
        }
        let config: RulesFile =
            serde_json::from_str(content).map_err(|e| format!("Invalid rules JSON: {e}"))?;
        if config.schema_version != 1 || config.rules.is_empty() || config.rules.len() > 64 {
            return Err("Use schemaVersion 1 with between 1 and 64 rules".into());
        }
        let allow_unresolved = patterns(&config.allow_unresolved, false, 32)?;
        let mut seen = HashSet::new();
        let mut compiled = vec![];
        for rule in &config.rules {
            if rule.id.is_empty()
                || rule.id.len() > 64
                || !rule
                    .id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                || !seen.insert(&rule.id)
            {
                return Err(
                    "Rule IDs must be unique ASCII names of 1–64 letters, digits, '-' or '_'"
                        .into(),
                );
            }
            if rule.description.as_ref().is_some_and(|s| s.len() > 500) {
                return Err(format!("Rule {} description exceeds 500 bytes", rule.id));
            }
            let has_from = rule.from.as_ref().is_some_and(|v| !v.is_empty());
            let valid = match rule.kind {
                RuleKind::ForbidDependency => {
                    has_from
                        && rule.to.as_ref().is_some_and(|v| !v.is_empty())
                        && rule.specifiers.is_none()
                        && rule.max.is_none()
                        && rule.new_only.is_none()
                }
                RuleKind::ForbidSpecifiers => {
                    has_from
                        && rule.specifiers.as_ref().is_some_and(|v| !v.is_empty())
                        && rule.to.is_none()
                        && rule.max.is_none()
                        && rule.new_only.is_none()
                }
                RuleKind::NoCycles => {
                    rule.from.is_none()
                        && rule.to.is_none()
                        && rule.specifiers.is_none()
                        && rule.max.is_none()
                }
                RuleKind::MaxFanout => {
                    has_from
                        && rule.max.is_some_and(|n| n <= 2000)
                        && rule.to.is_none()
                        && rule.specifiers.is_none()
                        && rule.new_only.is_none()
                }
            };
            if !valid {
                return Err(format!(
                    "Rule {} has missing or incompatible fields for its kind",
                    rule.id
                ));
            }
            compiled.push(CompiledRule {
                rule: rule.clone(),
                from: patterns(rule.from.as_deref().unwrap_or(&[]), true, 16)?,
                targets: patterns(
                    rule.to
                        .as_deref()
                        .or(rule.specifiers.as_deref())
                        .unwrap_or(&[]),
                    rule.kind == RuleKind::ForbidDependency,
                    16,
                )?,
            });
        }
        Ok(Self {
            fingerprint: crate::content_hash(content),
            path: "codeverse.rules.json".into(),
            config,
            compiled,
            allow_unresolved,
        })
    }

    pub fn read(root: impl AsRef<Path>, relative: &str) -> Result<Self, String> {
        let root = root.as_ref().canonicalize().map_err(|e| e.to_string())?;
        let relative_path = Path::new(relative);
        if relative.is_empty()
            || relative.len() > 256
            || relative_path
                .components()
                .any(|p| !matches!(p, Component::Normal(_)))
        {
            return Err(
                "Rules path must be relative to the selected root, without traversal".into(),
            );
        }
        let path = root
            .join(relative_path)
            .canonicalize()
            .map_err(|e| format!("Cannot open rules configuration: {e}"))?;
        if !path.starts_with(&root) {
            return Err("Rules configuration must stay inside the selected root".into());
        }
        let file = File::open(path).map_err(|e| e.to_string())?;
        if !file.metadata().map_err(|e| e.to_string())?.is_file() {
            return Err("Rules configuration is not a regular file".into());
        }
        let mut bytes = vec![];
        file.take(65_537)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        let content = String::from_utf8(bytes).map_err(|_| "Rules configuration must be UTF-8")?;
        let mut rules = Self::parse(&content)?;
        rules.path = relative.replace('\\', "/");
        Ok(rules)
    }
    pub fn rules(&self) -> &[Rule] {
        &self.config.rules
    }
}
