# Local verification

## v1.0.0 candidate

See the [current implementation report](docs/STATUS.md) for local results across Audit, language adapters, Studio, and Windows packaging. The checks below retain their historical scope.

## Historical headless audit preview

Eleven additional audit integration tests pass, including the real prepared compiler/API test run explicitly with --include-ignored. The final workspace regression, strict Clippy and formatting checks cover the preview. Total verified functional/fixture tests across this source are 130: 57 core integration tests (including the two prepared-runtime cases), one benchmark fixture test, four desktop tests, 52 Vitest tests, seven Chromium workflows and nine compiler-worker scenarios. The separate Chromium measurement test is additional. Frontend workflows are unchanged by the headless preview and retain their v0.6 verification.

The audit tests verify current/baseline finding states, preserved source lines, policy changes/acknowledgements and reviewed-policy enforcement, deleted-file proof with modified callers, alias-only retargeting, test candidates, type/path/report bounds, Markdown escaping, error precedence after advisory truncation, real Git/index/worktree preservation, unavailable compiler coverage, cancellation and API snapshot identities. This does not verify a desktop audit workbench: none is implemented. v0.7 is incomplete, and v0.8 adapters are not implemented. See [preview scope](docs/AUDIT-PREVIEW.md).

## v0.6.0 — Semantic Intelligence

The compiler comparison suite covers nine scenarios (including anonymous default declarations and unsupported project references/config contexts). Rust adds two manifest/API tests and one prepared-runtime roundtrip/cancellation test, explicitly run with --include-ignored. Vitest adds five traversal/report/UI tests; Chromium adds one real compiler-example workflow. Full observed totals after verification: 119 functional/fixture tests, plus the separate graph measurement test. Build, workspace tests, Clippy, formatting and the local self-policy are required for this checkpoint; no remote run for these local changes is claimed.

Windows native observations: the packaged resource runtime ran against the controlled three-file repository; the symbol explorer showed real compiler declarations/references and opened current source. After approving baseline 5ce047b7568a29ca99f7688311031317a1e834ec, semantic analysis showed four API candidates (one added export, one removed export, two changed signatures), labelled baseline/current incomplete. The removed legacy export opened committed source from its immutable baseline. Native semantic export dialogs and native semantic cancellation were not separately exercised; browser exports and Rust process cancellation passed, while the shared native save mechanism and session cancellation were exercised in 0.5.1. These are explicit remaining native validation items.

Three debug headless observations for the seven-file constellation fixture were 3,309.6, 3,129.9 and 3,115.9 ms, including startup, runtime integrity hashing, compiler library load and OS cache effects. Prepared Windows resources occupied 107,710,670 bytes. This is a small incomplete fixture, not a large-repository semantic performance claim. See [raw observations](docs/semantic-measurements.json) and [supported scope](docs/SEMANTICS.md).

## v0.5.1 — Measured Stability

The current [stability record](docs/STABILITY.md) adds 101 passing functional/fixture tests and a separate Chromium measurement test, actual benchmark data, native Guardian baseline/source/freshness/report observations including native repeated baseline, failure and cancellation checks, with explicit measurement limitations. The v0.5.0 [remote workflow](https://github.com/gaurav160911/CodeVerse/actions/runs/47487970000) was observed successful for commit 8f9e9b0; candidate work has not run remotely. Historical verification below describes its checkpoint, not the latest gate state.

## v0.5.0 — Architecture Guardian

Verified locally on Windows on 2026-12-05 (Asia/Kolkata).

| Check                                                             | Result                                             |
| ----------------------------------------------------------------- | -------------------------------------------------- |
| Rust core integration and compatibility tests                     | 42 passed                                          |
| Desktop lifecycle/native watcher tests                            | 4 passed                                           |
| Vitest engine/component/lifecycle tests                           | 46 passed                                          |
| Playwright Chromium workflows                                     | 6 passed                                           |
| Total automated tests                                             | 98 passed                                          |
| Production frontend build                                         | Passed; review/Guardian workbenches load on demand |
| Windows desktop compilation and workspace Clippy, warnings denied | Passed                                             |
| Local equivalent of the CI architecture policy                    | Passed; no rule errors/warnings or scan warnings   |

New engine tests verify exact boundary/specifier evidence, mixed/type-only policy, cycle filtering, required baselines/new-group comparison, unique-target fanout, advisory severity, unresolved-import acknowledgements, partial-coverage status, invalid/unknown/duplicate configuration, root escapes, cancellation, bounded findings and escaped reports. CLI tests verify JSON output and exit codes for pass, violation and invalid configuration. A TSX compatibility regression checks the app entrypoint against the shipped grammar. Interface/browser tests verify actual Rust-generated example findings, severity filtering, exact-line source, incomplete status, error preservation and report download.

The local self-check explicitly acknowledges eight CSS/JSON imports through codeverse.rules.json. This is a declared analysis boundary, not complete resolution of those assets. The CI job is configured but has not run remotely. The user stopped desktop control with Escape while the final native Guardian workflow was being prepared; no Guardian native-interaction result is claimed. Windows compilation passed, while the earlier v0.4 real picker/Git review/deleted-source/native export workflow remains verified below.

Not claimed: Guardian baseline/source/export IPC smoke validation, native macOS/Linux GUI coverage, semantic compiler enforcement, hosted PR posting, automatic fixes/test execution, signing/installers, public publishing or large-repository performance benchmarks.

## v0.4.0 — Change Intelligence

Verified locally on Windows on 2026-12-05 (Asia/Kolkata). The starting tree identified itself as v0.3.0; no v0.3.1 checkpoint or commits were present.

| Check                                   | Result                                                 |
| --------------------------------------- | ------------------------------------------------------ |
| Rust core integration tests             | 33 passed                                              |
| Desktop lifecycle/native watcher tests  | 4 passed                                               |
| Vitest engine/component/lifecycle tests | 43 passed                                              |
| Playwright Chromium workflows           | 5 passed                                               |
| Total automated tests                   | 85 passed                                              |
| Production TypeScript/Vite build        | Passed; review workbench split into an on-demand chunk |
| Workspace Clippy with warnings denied   | Passed                                                 |
| Rust and frontend formatting            | Passed                                                 |

Git fixtures verify immutable reviewed IDs, staged/unstaged/untracked/deleted paths, unusual filenames, index/worktree preservation, independent baseline aliases and preview authorization, invalid options/non-Git/subdirectory rejection, cancellation, ignored/oversized files, disabled external diff/fsmonitor commands, changed-HEAD rejection and CRLF-normalized hashes. Component tests cover explicit baseline confirmation, invalidated candidates, source access, deleted-file proof, reports and cancellation/progress isolation. Graph-diff tests cover config-only resolution changes, cycle member identity, deleted importers that were also modified, sanitized export and truncation.

The real Chromium workflow reviews an actual Git-generated bundled baseline, reads a removed source file, displays a visible deleted-file evidence graph, opens its exact import line and downloads review JSON.

Native Windows verification opened a task-owned Git fixture through the OS picker, resolved and explicitly confirmed HEAD, compared current files, read committed source for a removed file, and saved a review through the native dialog. The exported JSON parsed with four changed source files, two added dependencies, one removed dependency, one new cycle group, one deleted-file importer and the reviewed full commit ID. The Git worktree remained modified as expected; no checkout/index replacement occurred.

No semantic breakage prediction, hosted PR integration, cross-platform GUI validation, signed installer, paid service or automatic test execution is claimed.

## v0.3.0 — Impact Radar

Verified locally on Windows on 2026-12-05 (Asia/Kolkata).

| Check                                                      | Result    |
| ---------------------------------------------------------- | --------- |
| Rust core integration tests                                | 26 passed |
| Desktop lifecycle/native watcher tests                     | 4 passed  |
| Vitest engine/component/lifecycle tests                    | 34 passed |
| Playwright Chromium workflows                              | 4 passed  |
| Total automated tests                                      | 68 passed |
| Production frontend build and Windows desktop launch/build | Passed    |
| Workspace Clippy with warnings denied; Rust formatting     | Passed    |

New checks cover import evidence locations, mixed/type-only syntax, bounded duplicate evidence with late value imports, portable snapshot IDs, edited-source preview detection and manifest restrictions. Impact tests exercise deterministic multi-root reachability, cycles, competing type/value paths, legacy metadata, filename-based test hints, sanitized exports and long-path truncation. Component checks exercise selection, filters, exact-line navigation and export. The real-browser workflow requires visible graph nodes and an edge, downloads JSON, opens a highlighted import line and preserves the change set.

The Windows app was also checked against a task-owned alias/cycle fixture through the real folder picker and IPC. Two selected changed files produced two affected importers and two known value-import routes; the evidence graph displayed the aliased path. Native JSON export completed through the OS save dialog and parsed as schema version 1, two changed files, two affected importers, a 64-character snapshot ID and source line 1, without an absolute-root field. With watching disabled, editing a fixture after scanning and opening its evidence source displayed the stale-preview/rescan notice.

The browser screenshot is visual evidence of the bundled example only. No installer, native Linux/macOS UI validation, Git baseline analysis, semantic change prediction, actual project test selection/execution or performance benchmark is claimed. Markdown native-dialog saving uses the same command as JSON but was not manually repeated; Markdown serialization is covered by automated tests.

## v0.2.0 — Architecture Intelligence Update

Verified locally on Windows on 2026-12-04 (Asia/Kolkata). These results supersede the v0.1 counts below.

| Check                                                | Result    |
| ---------------------------------------------------- | --------- |
| Rust core integration tests                          | 21 passed |
| Desktop lifecycle and native watcher tests           | 4 passed  |
| Vitest component, lifecycle, layout and export tests | 23 passed |
| Playwright real-browser workflows                    | 3 passed  |
| Total automated tests                                | 51 passed |
| Production frontend build and Windows desktop build  | Passed    |
| Workspace Clippy with warnings denied                | Passed    |

The new core tests cover config inheritance, wildcard specificity and fallbacks, nearest-config selection, path escape/invalid/deep config diagnostics, SCC groups, symbol candidates, and cancellation. Desktop tests include a real source write through the native OS watcher, event exclusions, exclusive scan leases, and prevention of result publication after cancellation. Frontend tests cover queued/debounced refreshes, preserved selection/search, old-root/progress filtering, watch errors, impact, clustering, cycles, safe highlighting, and escaped standalone SVG output.

The Windows app was also launched and checked through native UI and real IPC against a task-owned fixture:

- Three aliased source files resolved to three internal dependencies, with one circular group and zero unresolved imports.
- The progress interface appeared during the scan.
- Enabling automatic refresh and creating a fourth source file updated the native graph while preserving the selected source preview.
- Native SVG export completed through the OS save dialog; the resulting file parsed as valid SVG XML.

Browser workflows additionally verified directory drill-down, symbol candidates, highlighted source, potential-impact filtering, SVG download, graph selection, search/focus, zoom controls, and keyboard navigation. The updated preview is a browser screenshot, not evidence of native platform coverage.

Not claimed: full TypeScript compiler resolution, semantic symbol accuracy, native Linux/macOS UI validation, remote CI execution, hard real-time cancellation, signed installers, or large-repository performance benchmarks. Native cancellation result preservation is covered by automated core/session tests; a prolonged OS-driven cancellation workflow was not manually timed. Existing residual filesystem race risks remain documented in DESIGN.md.

## v0.1.0 — Initial implementation

Verified on Windows during the initial implementation, 2026-12-03–04 (Asia/Kolkata). Tools: Node.js 25.8.1, Rust 1.99.0, Chromium via Playwright. Dependency versions are recorded in the lockfiles.

| Check                                           | Result    |
| ----------------------------------------------- | --------- |
| Rust integration suite                          | 12 passed |
| Vitest layout/component suite                   | 11 passed |
| Playwright real-browser workflows               | 2 passed  |
| TypeScript and Vite production build            | Passed    |
| Full Windows desktop `cargo build -p codeverse` | Passed    |
| Workspace Clippy, all targets, warnings denied  | Passed    |
| Rust and frontend formatting                    | Passed    |
| Documentation/module check                      | Passed    |

Native smoke verification used the real Tauri window, native OS folder picker, and Rust IPC, rather than the browser demo:

- Selected `examples/constellation`: seven files and nine internal dependencies.
- Selected `src/app.ts`: three imports and its real source appeared in the inspector.
- Rescanned the selected folder: seven files and nine dependencies remained.
- Reopened and cancelled the picker: the previous graph remained and controls returned to the ready state.

The browser tests additionally exercised graph-node selection, source preview, search/clear, focus/clear, zoom controls, empty search, and keyboard file selection. No page exceptions were reported by the primary graph workflow.

Not claimed as verified: native Linux/macOS GUI behavior, the Unix-only symlink test on this Windows host, remote CI execution, release signing, installers, large-repository benchmarks, or a formal security audit. Local static scanner checks supplemented manual review; their language support does not cover the Rust implementation. Rust safety behavior is covered by integration tests and review, not inferred from those scanners.
