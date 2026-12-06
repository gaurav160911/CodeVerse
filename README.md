# CodeVerse

CodeVerse is a local-first desktop explorer for JavaScript, TypeScript, Python, and Rust repositories.

CodeVerse maps dependencies, explains downstream impact, and checks architecture policy against reviewed Git snapshots. Tauri and Rust run the analysis locally. React renders source, graphs, and evidence. Accounts, uploads, telemetry, and AI services are unnecessary.

![CodeVerse Studio audit and committed source](docs/previews/codeverse-studio-audit.png)

Project reports and earlier interface previews are in [docs](docs/README.md). The historical reports describe their respective checkpoints; the current stability record documents the completed Windows Guardian checks.

The implementation sequence is tracked in [the roadmap record](docs/IMPLEMENTATION.md). Read the [semantic runtime, evidence and limitations](docs/SEMANTICS.md) before using compiler analysis. The earlier [stability record](docs/STABILITY.md) retains [measured benchmarks](docs/benchmarks/README.md).

The [Structural Change Audit](docs/AUDIT.md) traces file and compiler-backed impact, including deleted baseline evidence. The [language matrix](docs/LANGUAGES.md) describes supported static resolution and the separate JS/TS compiler scope. [Studio and Windows installation](docs/GENESIS.md) cover keyboard navigation, local preferences, packaging, and release validation.

See [current implementation status](docs/STATUS.md) for completed checkpoints, verification and remaining roadmap work.

## Features

- Native folder selection and manual rescanning; Git initialization is optional.
- Tree-sitter parsing of static ES imports, type-only imports, side-effect imports, and re-exports.
- Relative dependency resolution, extension substitution, and directory indexes.
- TypeScript/JavaScript alias resolution from nearest `tsconfig.json`/`jsconfig.json`, with local config inheritance, `paths` patterns, fallback targets, and `baseUrl`.
- Circular dependency groups, cyclic-edge highlighting, and a cycles-only view.
- Opt-in native file watching, debounced automatic rescans, scan progress, and cooperative cancellation.
- Directory clusters with aggregated connections and click-to-drill-down navigation.
- Function/class/method declaration graphs and named call, construction, and inheritance candidates, explicitly labelled as syntactic estimates.
- Potential impact analysis through direct and transitive reverse file dependencies.
- Impact Radar: multi-file change sets, deterministic importer paths, explicit type-only policy, test-path candidates, and source-line evidence.
- Snapshot fingerprints, previews that detect edits since scanning, and Markdown/JSON impact report exports.
- Interactive graph with pan, zoom, drag, minimap, file search, and one-hop connection focus.
- Syntax-highlighted read-only source, declaration outlines, import lists, and reverse importer navigation.
- Self-contained SVG export of the visible architecture, retaining dragged node positions.
- Internal, external/package-or-alias, and unresolved relationships with visible diagnostics.
- Bundled browser example and a headless Rust analysis CLI.

## Quick start

For a Windows candidate package and its verification status, see [Studio and Windows installation](docs/GENESIS.md). For a source checkout, install Node.js **22.12+**, npm, and current stable Rust. Windows requires MSVC C++ build tools, the Windows SDK, and WebView2. Consult [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for platform setup.

From this project directory:

```sh
npm ci
npm run desktop
```

Choose **Open repository**, select a project folder, and click a file or graph node. Arrows point **from the importing file to the imported file**. **Focus connections** shows direct imports and importers. Use **Rescan repository** after editing files externally.

Switch between **File map**, **Directory clusters**, and **Functions & classes**. Click a cluster to inspect its files. **Cycles only** isolates mutually dependent groups. Select a file and enable **Impact of selection** to show its potential transitive importers; this does not predict runtime breakage. **Auto refresh** enables the native file watcher. **Cancel scan** cancels analysis at the next checkpoint and pauses watching, preserving the previous successful graph. Folder-picker cancellation is handled by the native dialog. **Export SVG** saves the current visible view through a native save dialog, or downloads it in browser mode.

For a first run, select `examples/constellation`: seven files and nine internal dependencies. It is an analysis fixture, not a separately runnable application.

Open **Impact Radar**, select files in the change set, and choose an affected importer. The evidence panel follows imports back to a changed file and opens its import line. Known ordinary value-import routes take priority over type-mediated routes, even when longer; this describes syntax, not guaranteed runtime execution. Toggle explicit type-only imports, search results, or filter direct/transitive, test-path candidates, and cycle members. **Export Markdown** and **JSON** save a snapshot report. Selecting files does not edit them or run tests. Reports omit the absolute root and source contents; relative paths, repository name and module specifiers still appear, so review them before sharing.

To try the interface without desktop prerequisites:

```sh
npm ci
npm run dev
```

Open Vite's local address and choose **Explore an example**. Browser mode reads only the bundled sample; local-folder analysis requires the desktop app.

## Change Intelligence

Open a Git repository's **top-level folder**, choose **Change Intelligence**, enter a local branch/tag/commit (default `HEAD`) and click **Review baseline**. Inspect the resolved full commit and subject, then **Compare this commit**. Automatic refresh pauses. The comparison reads staged, unstaged and readable untracked files without checkout, fetch, hooks, index writes, external diff drivers or text-conversion filters. Git must already be installed on PATH outside the chosen project.

Review changed source files, added/removed dependencies and introduced/removed cycle groups. **Impact evidence** offers current importers, baseline importers and **Deleted-file importers (baseline)**. Removed graph files can also reflect changed ignore rules or scan exclusions, so inspect the Git changed-path list. Imports from a deleted module remain inspectable in the retained baseline. Source access expires after a successful repository refresh; compare again. Export review JSON/Markdown locally for sharing after checking relative paths and module specifiers.

Renames are deletion/addition. Graph diffs use CRLF-normalized source hashes, ignoring line-ending-only changes; preview freshness still uses raw hashes. Configuration-only resolution changes seed impact through the changed importer. Unsupported syntax, partial scans and unresolved imports can hide additional impact. Cycle differences compare SCC member sets, not individual elementary cycles. Git object snapshots read raw committed bytes, bypassing checkout filters such as LFS or custom filters. Comparisons are bounded, non-atomic snapshots, not runtime failure predictions or hosted PR checks.

The browser includes one immutable Git review, generated from the real constellation fixture. Use `HEAD` or `bundled-baseline`; this does not inspect your browser's filesystem. Regenerate it with `node scripts/refresh-review-demo.mjs` after fixture/parser changes, then format the JSON.

Headless local review:

```sh
cargo run --locked -p codeverse-core --bin codeverse-review -- /path/to/repo --inspect main
cargo run --locked -p codeverse-core --bin codeverse-review -- /path/to/repo --commit FULL_REVIEWED_COMMIT_ID
```

This developer CLI emits graphs, including the current absolute root. The UI's exported review reports omit it. Review output before sharing.

Git review budgets: 100,000 tree entries; 2,000 supported source blobs; 256 config/ignore data blobs; 1 MiB/source; 64 KiB/config data; 40 MiB batch output; 8 MiB tree output; 10,000 changed paths. Each Git command has a cooperative-cancellation check and 20-second deadline. Baseline sources are held in a private temporary directory until the review expires; only source/config data is materialized, and nothing is executed. Ordinary analysis scan budgets still apply.

## Architecture Guardian

Add `codeverse.rules.json` in the selected root, open **Architecture Guardian** and choose **Run architecture checks**. Configuration is strict JSON data, never executable code. Edit it externally and rerun; the app rescans current source, pauses watching and records the source/config fingerprints. Findings link to manifest-restricted source lines. Reports export locally as JSON or Markdown. Invalid/missing configuration and cancelled checks preserve the previous graph/result.

```json
{
  "schemaVersion": 1,
  "allowUnresolved": ["**/*.css", "**/*.json"],
  "rules": [
    {
      "id": "ui-boundary",
      "kind": "forbid-dependency",
      "from": ["src/domain/**"],
      "to": ["src/ui/**"],
      "includeTypeOnly": false
    },
    {
      "id": "no-node",
      "kind": "forbid-specifiers",
      "from": ["src/browser/**"],
      "specifiers": ["node:*", "fs", "child_process"]
    },
    { "id": "cycles", "kind": "no-cycles", "newOnly": false },
    { "id": "coupling", "kind": "max-fanout", "severity": "warning", "from": ["src/**"], "max": 12 }
  ]
}
```

Rules use case-sensitive forward-slash globs (`*`, `**`, `?`, classes and brace alternatives); `*` does not cross directories. Each rule ID is unique, severity defaults to `error`, and explicit type-only imports are included unless `includeTypeOnly` is false. Scope fields must fit the rule kind; unknown fields are rejected. `max-fanout` counts distinct resolved internal targets, not statements or packages. `forbid-specifiers` checks raw static import strings, including external/unresolved imports; it does not install packages. `no-cycles` evaluates SCC groups after the rule's type-only filter.

For `no-cycles` with `newOnly: true`, first compare a reviewed commit in Change Intelligence, then enable **Use reviewed baseline** in Guardian. Without a baseline that rule remains unevaluated and prevents a pass. Repeated checks can reuse that baseline while the Guardian context remains active. Other successful scans/repository changes invalidate source and baseline tokens; recompare when prompted. Current checks always use freshly scanned source and the current rules file, rather than a stale comparison graph.

Headless checks and CI:

```sh
cargo run --locked -p codeverse-core --bin codeverse-check -- /path/to/repo --format json
cargo run --locked -p codeverse-core --bin codeverse-check -- /path/to/repo --config config/architecture.json --format md
cargo run --locked -p codeverse-core --bin codeverse-check -- /path/to/repo --baseline FULL_REVIEWED_COMMIT_ID
```

Exit codes are **0** for evaluated policy with no errors (advisory warnings may remain), **1** for rule errors, and **2** for incomplete coverage or invalid configuration/operation. Operational/configuration errors emit an `invalid` JSON envelope even when Markdown was requested. A known rule error takes precedence over incomplete coverage, but coverage remains visible. The checked-in GitHub Actions architecture job applies the repository's own rules. It is configured for future pushes/PRs; no remote workflow run or publication is claimed.

Scan warnings, unacknowledged unresolved imports and missing required baselines prevent a clean pass. `allowUnresolved` explicitly acknowledges known unsupported asset imports; it is not automatic suppression. Known external modules remain outside internal-dependency checks. Passing means the configured rules passed over the covered static dependency graph, not complete architectural correctness, execution safety or a successful project test suite.

Limits: 64 KiB configuration, 1–64 rules, 16 globs per scope, 32 unresolved acknowledgements, 256 bytes/glob, 500 bytes/description, 1,000 retained findings and 40 related cycle files/finding. All matches are counted even when displayed findings truncate. Invalid patterns, incompatible rule fields and root escapes fail visibly. No custom scripts, live policy editor, automatic fixes, suppression comments, hosted PR posting or semantic compiler rules are implemented.

## Verification

```sh
npm run check
npx playwright install chromium
npm run test:e2e
cargo test -p codeverse-core --locked
cargo test --workspace --locked
cargo check -p codeverse --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo fmt --all --check
npm run format:check
```

Rust integration tests cover real parsing/filesystem behavior, resolution, ignore rules, invalid inputs, resource limits, and preview restrictions. Component tests cover opening, cancellation, failures, search, stale responses, and safe source rendering. Playwright tests use the actual graph in Chromium. A Unix-only test checks symlink exclusion and external symlink replacement.

CI is configured for core tests on Linux/Windows, browser tests on Linux, and desktop compilation on Windows. These jobs have not been run remotely merely by creating this repository. Browser tests do not automate the OS folder picker; see the native checklist in [CONTRIBUTING.md](CONTRIBUTING.md).

Workspace tests require platform desktop prerequisites. They include a real native-watcher filesystem test. `npm run demo:refresh` regenerates the browser fixture with the Rust analyzer; it requires Rust and replaces machine-specific root metadata with `bundled-example`.

## Headless analysis

The Rust core runs without frontend dependencies or WebView libraries:

```sh
cargo run -p codeverse-core --bin codeverse-analyze -- examples/constellation
```

This prints a JSON graph. File IDs are relative paths; `root` contains the absolute local directory. Review that field before sharing exported JSON.

## Scope and limits

| Area            | Behavior                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Files           | UTF-8 `.js`, `.jsx`, `.mjs`, `.cjs`, `.ts`, `.tsx`, `.mts`, `.cts`                                                        |
| Syntax          | Static ES imports and `export … from`; includes type-only dependencies                                                    |
| Resolution      | Exact path, JS→TS substitution, extensions/indexes, nearest config `paths` and `baseUrl`                                  |
| Extension order | `.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs`, `.cjs`                                                              |
| Exclusions      | Hidden files, symlinks, ignore patterns, `node_modules`, `.git`, `target`, `dist`, `build`, `coverage`, `.next`, `vendor` |
| Scan budgets    | 2,000 candidate files; 1 MiB per file; 32 MiB total source; 100,000 walked entries                                        |
| Rendering       | First 250 matching files, with a visible notice; search/focus reveals others                                              |
| Preview         | Current on-disk source, restricted to the active scan manifest and 1 MiB per file                                         |
| Highlighting    | JS/JSX/TS/TSX tokens; plain text above 64 KiB of characters or 2,000 lines                                                |
| Config budgets  | 64 KiB/config; nesting 64; inheritance depth 16; 16 bases/config; 512 load attempts; 128 discovered configs               |
| Symbol budgets  | 500 declarations/file; 10,000 declarations/scan; 5,000 candidates/file; 50,000 retained candidates/scan                   |
| SVG export      | Visible nodes/edges only, including search/focus/limit effects; self-contained vectors; native save capped at 8 MiB       |

Alias resolution implements a bounded subset of [TypeScript paths](https://www.typescriptlang.org/tsconfig/paths.html): exact/single-wildcard patterns, specificity, ordered targets, inherited declaration origins, and `baseUrl`. It selects the nearest `tsconfig.json` or `jsconfig.json` by directory. Local relative `extends` works, including arrays; package/absolute extends, project-reference discovery, alternate config filenames without an extends chain, and include/exclude-based project assignment are unsupported. Only files in the scanned manifest can become internal targets. Workspace packages, package exports, assets, escaped module specifiers, and bundler query suffixes are not resolved. Unmatched bare specifiers remain **package / alias**; matched but missing aliases are **unresolved**.

CommonJS `require`, TypeScript import-equals, and dynamic `import()` are not analyzed. Symbol graphs cover named function/class declarations, named class methods, function-valued variables, local named calls, direct named/default imports, construction, and simple inheritance. Namespace imports, re-export binding chains, anonymous functions, dynamic dispatch, overload/type resolution, and lexical shadowing are not fully resolved; relationships are **syntactic candidates**, not confirmed runtime calls. Top-level calls without an enclosing declaration are omitted. Symbol relationships may be partial when budgets are reached.

Circular diagnostics report strongly connected groups, including self-imports. A group can contain many individual cycles; type-only imports participate. Impact is potential file-level reachability and includes type-only imports. Watching uses native events followed by a full rescan, not incremental parsing; generated/hidden/dependency events are filtered, but OS watcher coverage and resource usage remain platform-dependent. Cancellation is cooperative between bounded units and does not interrupt an in-flight filesystem call or parser operation. The scan has file and traversal budgets. Analysis is recomputed on refresh. Change Intelligence reads a reviewed local Git commit, not hosted pull-request history.

The graph is a snapshot; previews read current source and compare its SHA-256 fingerprint with the scanned content. A changed preview offers a rescan; previews are not continuously polled. Evidence line numbers belong to the scanned snapshot and may move after edits. Rescan or enable watching after changes. Impact Radar's manually selected change sets do not compare Git revisions or choose actual tests to execute; Change Intelligence provides a separate reviewed Git comparison with deleted-file evidence. Neither performs semantic/type checking. At most 64 representative import locations per source/specifier are retained, with total occurrences and truncation recorded. Reports contain at most 250 affected files and 40 evidence steps per path, with explicit truncation. Project scripts and configuration are never executed. See [DESIGN.md](DESIGN.md) for security boundaries and remaining filesystem race risks. Exports write only to the chosen destination.

## Structure and dependencies

```text
crates/codeverse-core/  Parser, resolver, scanner, preview manifest, CLI, tests
src-tauri/             Native picker, active session, commands/configuration
src/                   React explorer, graph layout, desktop client, UI tests
examples/constellation/ Real source fixture used by the browser demo
tests/e2e/             Chromium workflow tests
.github/workflows/     Continuous integration
```

The core uses pinned Tree-sitter JS/TS, Python, and Rust grammars, `ignore`, Serde, and JSON5 parsing for config comments/trailing commas. The shell adds Tauri, `rfd`, and `notify`; the UI uses React Flow, Lucide icons, and Prism tokenization. Both lockfiles are included. Plain CSS and a token-based source viewer keep the interface independent of a heavyweight editor.

## Next milestones

1. Measured performance/resource benchmarks and stronger resolution coverage.
2. Measured larger fixtures, project-reference/config selection and stronger semantic symbol bindings.
3. Native workflow validation on macOS/Linux, signed installers and public distribution.

See [CONTRIBUTING.md](CONTRIBUTING.md). MIT licensed. CodeVerse is a working name; trademark and package-name availability have not been checked.
