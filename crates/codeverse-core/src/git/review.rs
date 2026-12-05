use super::{BaselineCandidate, GitChange, GitSnapshot, LocalGit};
use crate::{Graph, Repository, ScanProgress};
use serde::Serialize;
use std::sync::atomic::AtomicBool;

pub struct GitReview {
    pub baseline: GitSnapshot,
    pub current: Repository,
    pub candidate: BaselineCandidate,
    pub changes: Vec<GitChange>,
    pub warnings: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewGraph {
    pub id: String,
    pub baseline_commit: BaselineCandidate,
    pub baseline: Graph,
    pub current: Graph,
    pub changes: Vec<GitChange>,
    pub warnings: Vec<String>,
}
impl GitReview {
    pub fn graph(&self, id: String) -> ReviewGraph {
        ReviewGraph {
            id,
            baseline_commit: self.candidate.clone(),
            baseline: self.baseline.repository.graph.clone(),
            current: self.current.graph.clone(),
            changes: self.changes.clone(),
            warnings: self.warnings.clone(),
        }
    }
}
impl LocalGit {
    pub fn compare(
        &self,
        candidate: &BaselineCandidate,
        cancel: &AtomicBool,
        mut progress: impl FnMut(ScanProgress),
    ) -> Result<GitReview, String> {
        let head = self.inspect("HEAD", cancel)?.commit;
        if head != candidate.head {
            return Err("HEAD changed after baseline review; review the baseline again".into());
        }
        let before_changes = self.changes(&candidate.commit, cancel)?;
        let baseline = self.snapshot(&candidate.commit, cancel, &mut progress)?;
        let current = self.current(cancel, &mut progress)?;
        let changes = self.changes(&candidate.commit, cancel)?;
        if self.inspect("HEAD", cancel)?.commit != head {
            return Err("HEAD changed during comparison; compare again".into());
        }
        let warnings = if before_changes == changes {
            vec![]
        } else {
            vec![
                "Git path statuses changed during analysis; compare again for a fresh review"
                    .into(),
            ]
        };
        Ok(GitReview {
            baseline,
            current,
            candidate: candidate.clone(),
            changes,
            warnings,
        })
    }
}
