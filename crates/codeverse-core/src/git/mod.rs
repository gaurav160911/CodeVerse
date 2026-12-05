//! Read-only Git review. Never checkout, fetch, execute filters, or alter the index.
pub(crate) mod process;
mod review;
mod snapshot;
pub use review::{GitReview, ReviewGraph};

use crate::{checkpoint, Repository, ScanProgress};
use serde::Serialize;
pub use snapshot::GitSnapshot;
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::AtomicBool,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BaselineCandidate {
    pub requested: String,
    pub commit: String,
    pub subject: String,
    pub head: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitChange {
    pub path: String,
    pub status: String,
}

pub struct LocalGit {
    root: PathBuf,
    executable: PathBuf,
}

fn installed_git(root: &Path) -> Result<PathBuf, String> {
    let name = if cfg!(windows) { "git.exe" } else { "git" };
    std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .filter_map(|dir| dir.join(name).canonicalize().ok())
        .find(|path| path.is_file() && !path.starts_with(root))
        .ok_or_else(|| {
            "Install Git and make it available on PATH outside the selected repository".into()
        })
}

impl LocalGit {
    pub fn open(root: impl AsRef<Path>, cancel: &AtomicBool) -> Result<Self, String> {
        let root = root.as_ref().canonicalize().map_err(|e| e.to_string())?;
        let git = Self {
            executable: installed_git(&root)?,
            root,
        };
        let top = git.text(&["rev-parse", "--show-toplevel"], cancel)?;
        let top = Path::new(top.trim())
            .canonicalize()
            .map_err(|e| e.to_string())?;
        if top != git.root {
            return Err("Select the Git repository's top-level folder to review changes".into());
        }
        if git
            .text(&["rev-parse", "--is-bare-repository"], cancel)?
            .trim()
            != "false"
        {
            return Err("Choose a Git working tree, not a bare repository".into());
        }
        Ok(git)
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(&self.executable);
        command.current_dir(&self.root);
        for (name, _) in std::env::vars_os() {
            if name
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("GIT_")
            {
                command.env_remove(name);
            }
        }
        command
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .env("GIT_NO_REPLACE_OBJECTS", "1");
        command.args([
            "--no-pager",
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.untrackedCache=false",
            "-c",
            "submodule.recurse=false",
            "-c",
            "protocol.allow=never",
        ]);
        command.args(args);
        command
    }

    fn bytes(
        &self,
        args: &[&str],
        input: Vec<u8>,
        cap: usize,
        cancel: &AtomicBool,
    ) -> Result<Vec<u8>, String> {
        process::run(self.command(args), input, cap, cancel)
    }
    fn text(&self, args: &[&str], cancel: &AtomicBool) -> Result<String, String> {
        String::from_utf8(self.bytes(args, vec![], 1_048_576, cancel)?)
            .map_err(|_| "Git metadata is not UTF-8".into())
    }

    /// Resolve once for review. Later operations use only the reviewed immutable ID.
    pub fn inspect(
        &self,
        revision: &str,
        cancel: &AtomicBool,
    ) -> Result<BaselineCandidate, String> {
        let revision = revision.trim();
        if revision.is_empty() || revision.len() > 256 || revision.chars().any(char::is_control) {
            return Err("Enter a local commit, branch, or tag of at most 256 characters".into());
        }
        let expression = format!("{revision}^{{commit}}");
        let commit = self
            .text(
                &["rev-parse", "--verify", "--end-of-options", &expression],
                cancel,
            )?
            .trim()
            .to_string();
        validate_commit(&commit)?;
        let subject = self
            .text(
                &[
                    "show",
                    "--no-patch",
                    "--no-show-signature",
                    "--format=%s",
                    &commit,
                    "--",
                ],
                cancel,
            )?
            .trim()
            .chars()
            .take(300)
            .collect();
        let head = self
            .text(&["rev-parse", "--verify", "HEAD"], cancel)?
            .trim()
            .to_string();
        Ok(BaselineCandidate {
            requested: revision.into(),
            commit,
            subject,
            head,
        })
    }

    pub fn changes(&self, commit: &str, cancel: &AtomicBool) -> Result<Vec<GitChange>, String> {
        validate_commit(commit)?;
        let data = self.bytes(
            &[
                "diff",
                "--name-status",
                "-z",
                "--no-renames",
                "--no-ext-diff",
                "--no-textconv",
                "--ignore-submodules=all",
                commit,
                "--",
            ],
            vec![],
            4 * 1_048_576,
            cancel,
        )?;
        let fields: Vec<_> = data.split(|b| *b == 0).filter(|s| !s.is_empty()).collect();
        if !fields.len().is_multiple_of(2) {
            return Err("Unexpected Git change output".into());
        }
        let mut changes = vec![];
        for pair in fields.as_chunks::<2>().0 {
            changes.push(GitChange {
                status: String::from_utf8_lossy(pair[0]).into_owned(),
                path: String::from_utf8(pair[1].to_vec()).map_err(|_| "Git paths must be UTF-8")?,
            });
        }
        let untracked = self.bytes(
            &["ls-files", "--others", "--exclude-standard", "-z"],
            vec![],
            4 * 1_048_576,
            cancel,
        )?;
        for path in untracked.split(|b| *b == 0).filter(|s| !s.is_empty()) {
            changes.push(GitChange {
                status: "?".into(),
                path: String::from_utf8(path.to_vec()).map_err(|_| "Git paths must be UTF-8")?,
            });
        }
        changes.sort_by(|a, b| a.path.cmp(&b.path).then(a.status.cmp(&b.status)));
        if changes.len() > 10_000 {
            return Err(
                "More than 10,000 changed paths; narrow the repository before reviewing".into(),
            );
        }
        checkpoint(cancel)?;
        Ok(changes)
    }

    pub fn current(
        &self,
        cancel: &AtomicBool,
        progress: impl FnMut(ScanProgress),
    ) -> Result<Repository, String> {
        Repository::scan_with(&self.root, cancel, progress)
    }
}

fn validate_commit(commit: &str) -> Result<(), String> {
    if !matches!(commit.len(), 40 | 64) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Expected a reviewed, full Git commit ID".into());
    }
    Ok(())
}
