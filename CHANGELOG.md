# Changelog

## 1.0.0 — Genesis candidate

- Add Windows x64 EXE/MSI packaging with an offline WebView2 installer, pinned Node and TypeScript resources, runtime integrity checks, package checksums, and a candidate CI workflow.
- Record platform, signing, and install validation separately from local build results.

## 0.9.0 — Studio

- Add a project dashboard, navigation rail, keyboard search, source tabs, bookmarks, side-by-side source comparison, light and dark themes, and resizable/collapsible panels.
- Persist the theme, layout, bookmarks, and recent folder shortcuts locally. A recent folder seeds the native picker, which still asks the user to confirm.

## 0.8.0 — Language adapters

- Add manifest-based Python and Rust module analysis, syntactic declarations, exact-line preview, and per-language coverage across desktop and headless workflows.
- Add explicit language scope to Guardian and audit commands. JS/TS retains its pinned compiler; Python and Rust compiler relationships remain outside the scope.

## 0.7.0 — Structural Change Audit

- Add a deterministic codeverse-audit engine/CLI that combines current/baseline file changes, dependency/cycle deltas, snapshot-specific impact evidence, test-path candidates, Guardian finding deltas and compiler public API candidates.
- Preserve current/reviewed policy identities and evaluate reviewed policy on current source; changed or unavailable baseline policy cannot silently pass.
- Add explicit current-only/file-only scopes, complete/error/incomplete exit contracts, bounded JSON/Markdown, error precedence under finding truncation, and real Git/index preservation tests.

- Add the desktop audit workbench with reviewed policy fingerprints, separate current and committed source, filters, pagination, cancellation, and exports. Include a real Git fixture and dedicated audit contract checks in CI.

See [implementation status](docs/STATUS.md) for verification and release gates.

## 0.6.0 — Semantic Intelligence

- Add a pinned TypeScript 5.9.3 / Node 25.8.1 offline compiler worker with manifest-only project reads, local config data, standard libraries, integrity checks, memory/output bounds, deadline and cancellation.
- Extract compiler-bound declarations, references and call/construction evidence. Follow aliases/re-exports, retain distinct scopes/overloads, distinguish type-only and candidate dispatch, and expose unresolved targets and diagnostics.
- Add a native symbol explorer, search/kind/evidence filters, interactive bounded reverse-impact map, exact source navigation, reviewed-baseline API differences, and local JSON/Markdown reports.
- Add the headless codeverse-semantic CLI, prepared runtime packaging commands, real compiler-generated browser example, worker comparison fixtures, Rust transport/freshness tests and UI/browser coverage.

See docs/SEMANTICS.md and VERIFICATION.md for supported scope and measured overhead. Incomplete projects remain visibly incomplete. Compatibility changes are candidates; runtime behavior, project type correctness, workspace/package discovery and complete project-reference semantics are not claimed. No installer/signature or remote 0.6 workflow is claimed.

## 0.5.1 — Measured Stability

- Add disposable deterministic scan fixtures at 100/500/1,000/2,000 files, two dependency densities and 2,001-file partial-coverage cases. Measure repeated scans, edited rescan, cooperative cancellation, peak working-set samples and real impact traversal.
- Measure the bounded React Flow graph and selection through a dedicated Chromium harness; retain raw measurements, environment, method and limitations.
- Deduplicate identical shared-config diagnostics while retaining incomplete coverage; add a public-sample-derived regression.
- Give stale Guardian evidence the correct recovery action, with a line-highlight regression test.
- Align the native development URL with Vite's IPv4 binding; add the fixture regression to CI and track the supplied roadmap and release gate.

Native baseline reuse, fresh-source checking, failure/cancellation preservation and both report exports were exercised on Windows. See docs/STABILITY.md for the gate result and deferred measurement limitations. Compiler-backed semantics, unified audit and additional language adapters are not implemented in this candidate.

## 0.5.0 — Architecture Guardian

- Share a validated Rust rules engine between desktop checks and a headless `codeverse-check` CLI.
- Add forbidden dependency boundaries, forbidden static import specifiers, all/new cycle-group policy, distinct internal fanout limits, type-only policy and advisory/error severities.
- Report incomplete coverage for scan warnings, unresolved imports or missing baselines; require explicit acknowledgements for known unsupported asset imports.
- Inspect findings and exact source evidence in the app, retain reviewed baseline context for repeated checks, show configuration fingerprints, and export bounded JSON/Markdown reports.
- Enforce CodeVerse's own rules through a checked-in GitHub Actions architecture job. Local self-check passes with explicit CSS/JSON acknowledgements.
- Generate browser Guardian examples using the actual Rust checker and add engine, CLI, interface and real-browser regression checks, including TSX grammar compatibility.

No remote CI execution, hosted PR integration, automatic fixes, semantic compiler enforcement or executable configuration is claimed. Reports describe bounded static snapshots. Every successful scan invalidates older source sessions; context errors request a fresh review rather than reading unrelated files.

## 0.4.0 — Change Intelligence

- Review a resolved local Git commit before comparing it with staged, unstaged and readable untracked files. Pin the full commit ID and reject changed HEAD/repository context.
- Compare content, dependencies, resolution/type-policy changes and strongly connected cycle groups. Show added/removed dependencies and introduced/removed groups.
- Trace deleted-file importers using retained baseline source, including importers that were themselves modified. Open exact source evidence from either snapshot.
- Export bounded JSON/Markdown architecture review reports without absolute roots or raw source contents.
- Add a headless `codeverse-review` inspect/compare workflow and a read-only browser fixture generated from real Git objects and the Rust analyzer.
- Bound Git object reads, output, entry counts and command duration. Disable external diff/text conversion and filesystem-monitor commands; never checkout, fetch or change the index.
- Compare CRLF-normalized hashes for content differences while keeping raw hashes for preview freshness. Load the review workbench on demand.

The verified starting tree was v0.3.0; no v0.3.1 checkpoint was present. This update preserves its implementation. Renames are deletion/addition; graph removals can also reflect scan exclusions. Raw Git objects bypass checkout filters. No hosted pull-request integration, automatic test execution or semantic breakage prediction is claimed.

## 0.3.0 — Impact Radar

- Analyze a multi-file change set using deterministic reverse import traversal, with separate explicit type-only policy and preference for known value-import routes.
- Explain affected files with an interactive evidence path, import statement locations, direct/transitive filters, cycle indicators, and filename-based test candidates.
- Retain representative import locations, total occurrences, explicit import-kind classification, content hashes and a portable graph fingerprint.
- Detect source changes when loading a preview and offer a rescan before relying on snapshot line numbers.
- Export bounded Markdown/JSON reports through native save dialogs or local browser downloads, omitting absolute roots and source contents.
- Add parser, snapshot, preview, traversal, report, component, and real-browser regression checks.

Static reachability is potential impact. Value-import syntax is not proof of execution; test-path candidates are not an executable test plan. Git baseline comparison and semantic change analysis remain future work.

## 0.2.0 — Architecture Intelligence Update

- Resolve `compilerOptions.paths` and `baseUrl` in nearest `tsconfig.json`/`jsconfig.json`, including bounded local `extends`, exact/wildcard keys, target fallbacks, and inheritance diagnostics.
- Detect circular dependency groups with iterative strongly connected component analysis; highlight cyclic files and edges and provide a cycles-only view.
- Watch local files through the native OS watcher, debounce changes, queue a refresh during an active scan, and preserve selection/search during automatic refresh.
- Report scan phases and file progress, support cooperative cancellation, and retain the previous successful graph on cancellation or failure.
- Group the architecture by source directory, aggregate dependency counts, and drill down into a directory's file graph.
- Extract function, class, method, and function-valued variable declarations and show direct named call, construction, and inheritance candidates. These relationships are explicitly syntactic estimates.
- Trace direct and transitive reverse file dependencies for potential impact analysis.
- Highlight JS, JSX, TS, and TSX previews as React text tokens, with a plain-text fallback for large files.
- Export the visible architecture as a self-contained SVG using the current node positions, with a native save dialog on desktop and download in browser mode.
- Refresh the UI with architecture overview cards, graph-mode tabs, clearer nodes, cycle indicators, and analysis controls.

Known boundaries and test instructions are in README.md and DESIGN.md. No installer, Git history, semantic compiler binding, or complete TypeScript module-resolution implementation is claimed.

## 0.1.0 — Initial local-first explorer

Native folder selection, bounded JS/TS static import analysis, file-level dependency graph, search/focus, read-only preview, sample project, CLI, tests, and documentation.
