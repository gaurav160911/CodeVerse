# Structural Change Audit

Open a local repository containing a `codeverse.rules.json` Guardian policy. For a Git comparison, use **Change Intelligence** to review a ref, inspect the full commit and subject, and compare that commit. Open **Structural Change Audit**, choose the scope, select **Review policy**, then choose **Run approved audit** after checking the current and committed SHA-256 fingerprints. The current scope runs policy against the worktree. The reviewed scope uses a retained local Git comparison and checks that HEAD remains the reviewed HEAD. Re-review after a baseline, HEAD, or policy change. A cancelled or failed request preserves the last completed result while its snapshot remains available.

The workbench reports changed files and edges, cycle delta, existing/new/resolved violations, API change candidates and downstream file and symbol paths. Removed declarations and their callers can link to the committed source. Use the kind, severity, state, language, type, and coverage filters. Select a path step or finding to open its exact source snapshot. A changed working file is flagged when previewed. Reports include bounded evidence, independent truncation fields, and coverage. Candidate tests are identified by static paths and names. CodeVerse never runs project tests.

Compiler paths use resolved JS/TS references. File evidence is retained separately and remains accessible when compiler coverage is incomplete. Git snapshots are bounded and can change during a scan of the working tree. Dynamic behavior, unmodeled languages, dependencies excluded from the selected scope, and source outside the manifest limit what the report can establish. File paths, signatures, policy text, and specifiers can be sensitive in exported reports.

## CLI and CI

```sh
cargo run --locked -p codeverse-core --bin codeverse-audit -- /path/to/project --baseline FULL_REVIEWED_COMMIT_ID --format json
cargo run --locked -p codeverse-core --bin codeverse-audit -- /path/to/project --current --file-only --languages js,ts --format md
```

`--value-only` excludes type-only routes. `--config` selects a relative data-only policy file. `--runtime` accepts a trusted explicit executable-resource directory. If requested compiler evidence is unavailable, the audit reports incomplete coverage.

| Exit | Meaning                                                                                   |
| ---- | ----------------------------------------------------------------------------------------- |
| 0    | Evaluated scope passed                                                                    |
| 1    | One or more policy errors, including reviewed-policy errors when current rules are weaker |
| 2    | Invalid operation or incomplete coverage without a reported policy error                  |

For the real read-only browser example, select **Explore an example**, open the audit, review its fixed policy, and run the bundled file-only report. The demo reads its shipped manifest only. The repository CI audit job checks the same engine and CLI contracts with the prepared compiler.
