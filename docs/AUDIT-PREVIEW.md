# Historical Change Auditor headless preview

The [current audit guide](AUDIT.md) covers the integrated workbench and CLI.

This is a tested engine/CLI slice for the proposed v0.7 milestone, shipped alongside v0.6 source. It is not a completed v0.7 release. The desktop audit workbench, semantic reference blast-radius integration, configurable test path conventions and dedicated remote audit CI acceptance workflow remain pending. v0.8 language adapters have not started. No AI service is required or contacted.

## Commands and exits

Inspect a local Git baseline with codeverse-review first, then pass its complete commit ID:

```sh
cargo run --locked -p codeverse-core --bin codeverse-audit -- /local/project --baseline FULL_REVIEWED_COMMIT_ID
cargo run --locked -p codeverse-core --bin codeverse-audit -- /local/project --current
```

Compiler evidence is requested by default; prepare the trusted pinned runtime as described in [SEMANTICS.md](SEMANTICS.md). An unavailable or incomplete requested worker produces incomplete coverage, not an automatic clean downgrade. An explicit --file-only option declares an audit of the existing bounded file graph and rules. That scope may pass without semantic analysis; its report explicitly records not-requested semantic evidence. --config accepts a root-contained relative policy path, --runtime explicitly selects a trusted runtime directory, and --format json|md selects local output. A CLI runtime path is trusted executable code, not project configuration.

Exit 0: configured scope evaluated without blocking policy findings and with sufficient declared coverage. Exit 1: current or reviewed-policy errors are present; incomplete coverage remains visible. Exit 2: incomplete coverage, invalid input/policy, unavailable operation or exceeded report budget. Invalid operations always emit a JSON error envelope, including when Markdown was requested. Exactly one of --baseline or --current is required; duplicate options, branch shorthand as a reviewed baseline, and unknown flags fail.

## What the preview implements

- Compares normalized source hashes, resolved dependency identity and SCC member sets. Configuration-only retargeting seeds impact even when source hashes match. Renames remain deletion/addition; ignored or over-budget files can appear as graph removals.
- Classifies findings by stable rule/dependency identity as new, existing or resolved, with the correct snapshot side and original evidence. A line-number shift alone does not introduce a new violation. Truncated cycle evidence is unclassified, not guessed.
- Retains baseline and current policy fingerprints, rules and unresolved acknowledgements. Any policy fingerprint change requires review. It also evaluates the reviewed policy on current source, so weakening the current policy cannot hide an existing reviewed boundary violation. Missing/invalid baseline policy prevents a clean baseline audit.
- Calculates deterministic reverse imports with value-route preference, type-only policy, direct/transitive distances and original import lines. Deleted-module impact is computed separately against the retained baseline so modified importers are not accidentally hidden as seeds.
- Lists test path/import candidates with reasons and snapshot views. Candidates are not executed tests or coverage predictions. Candidate identities are (snapshot view, relative path); the same test can appear in baseline/current/deleted views. Each impact result carries full candidate counts and truncation. The aggregate reports retained candidate count explicitly.
- Includes actual compiler API changes across both snapshots when requested, retaining snapshot IDs and completeness status. Reverse semantic-reference impact is available separately in Semantic Intelligence but is not yet expanded into this unified audit report.
- Supports an explicit current-only snapshot audit without Git history; findings are labelled current instead of pretending they were newly introduced. New-only cycle rules without a baseline remain unevaluated and incomplete.

## Bounds and interpretation

Scanner, preview, Git object and process budgets are preserved. The audit accepts at most 100,000 dependency records per snapshot. It retains 1,000 combined findings, 250 file/dependency/cycle entries, 250 affected rows and test candidates per view, and 40 path steps. Counts and truncation remain visible. Markdown retains at most 100 impact rows/view. The CLI rejects JSON reports over 8 MiB before claiming a completed report. File and finding lists can truncate while full graph evaluation still completes; analysis incompleteness is reported separately. Rule errors retain exit-code precedence even if advisory findings fill the retained list before an error appears.

Reports omit absolute repository roots and raw source. Relative paths, import strings, public signatures and project policy data remain and should be reviewed before sharing. The static ES-import file graph retains its documented CommonJS/dynamic-import limitations; file-only mode is explicitly that scope. Compiler diagnostics, missing packages/project attribution and source freshness can prevent a complete semantic result. Structural reachability does not establish behavioral safety, test success, security, authorship or runtime dispatch.

## Verification

The audit integration suite covers finding deltas/line shifts, deterministic output, policy weakening, deleted modules with modified callers, configuration-only alias changes, incomplete scans, unavailable requested compiler, explicit file scope, cancellation, report/path/type bounds, Markdown escaping, late-error precedence after 1,000 advisory findings, real compiler API differences, current-only CLI exit contracts, and real Git baseline preservation. The real Git test compares the index tree and porcelain status before/after and checks working source bytes. The compiler test is run explicitly with --include-ignored after preparing the runtime. Tests do not execute any analyzed repository's scripts.

Continue with the desktop workbench and shared source-session integration, full semantic impact/test-candidate consolidation, dedicated CLI pass/fail/incomplete CI fixture job, native evidence/export checks and a reviewed v0.7 checkpoint before enabling polyglot adapters.
