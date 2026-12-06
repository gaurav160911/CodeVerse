# CodeVerse

**Understand before you change.**

CodeVerse is an open-source, local-first studio for software architecture and structural change review. Open a repository, map its dependencies, and follow source evidence from a proposed change to the files and symbols it could affect.

[![Verify CodeVerse](https://github.com/gaurav160911/CodeVerse/actions/workflows/ci.yml/badge.svg)](https://github.com/gaurav160911/CodeVerse/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/github/license/gaurav160911/CodeVerse)](LICENSE)

[Get CodeVerse](#install) · [Quick start](#quick-start) · [Language support](#language-support) · [Architecture](#architecture) · [Contribute](CONTRIBUTING.md)

![CodeVerse Studio showing change-audit evidence and source from a reviewed Git baseline](docs/media/12-committed-audit-evidence.webp)

## What you can do

| Workspace                   | Developer workflow                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Architecture Explorer**   | Learn how an unfamiliar repository fits together. Explore modules and directory clusters, follow importers, inspect source, and locate dependency cycles.                    |
| **Impact Radar**            | Start with files you plan to edit. Trace direct and transitive import paths and open the source evidence behind them.                                                        |
| **Change Intelligence**     | Approve a full local Git commit, compare the graph against your working tree, and inspect changes to imports, cycles, or deleted modules. Read matching source side by side. |
| **Architecture Guardian**   | Apply a project policy for dependency boundaries, fanout, forbidden specifiers, and cycle groups. Inspect findings in Studio or enforce the same rules in CI.                |
| **Semantic Intelligence**   | Use the bundled TypeScript compiler to inspect JS/TS declarations, references and public API change candidates. Coverage and confidence appear beside the evidence.          |
| **Structural Change Audit** | Combine a reviewed baseline, policy fingerprints, graph changes, downstream evidence and candidate tests into a local JSON or Markdown report.                               |

Studio adds keyboard navigation, recent folder shortcuts, source tabs, bookmarks, and persistent themes and layout. Press **Ctrl+K** or **⌘K** to search. Browse [more Studio screenshots](docs/MEDIA.md) and the [evaluation guide](docs/EVALUATION.md).

## Install

**Windows x64 is the Genesis candidate target.** The EXE and MSI include the offline WebView2 installer and the pinned JS/TS compiler runtime. The installed application can run without Node.js, npm, Rust, or a development server. Install Git separately if you need baseline comparisons.

- Check [GitHub Releases](https://github.com/gaurav160911/CodeVerse/releases) for published downloads. Use the [candidate builds](https://github.com/gaurav160911/CodeVerse/actions/workflows/windows-candidate.yml) to find any successful installer artifact. GitHub requires sign-in for Actions artifact downloads.
- Follow the [Windows build, installation, and verification guide](docs/GENESIS.md) when building from source. Verify the matching `SHA256SUMS.txt` before using a package.
- macOS and Linux remain source compatibility targets. See [current status](docs/STATUS.md) for confirmed CI, native checks, signing, and release gates.

## Quick start

1. Open CodeVerse and choose **Open repository**, or choose **Explore an example** to try bundled evidence. For Git review, select the repository’s top-level folder.
2. Select a node to read its source. Arrows point from the importing file to the target. Use **Focus connections** or **Directory clusters** to narrow the view.
3. Open **Impact Radar** to trace a change, or use **Change Intelligence** to review the full ID of a local Git baseline before comparing it.
4. With a `codeverse.rules.json` policy, run **Architecture Guardian**. For a reviewed change audit, open **Structural Change Audit**, inspect the policy fingerprints, and approve the audit. Save reports from the relevant workspace.

**Try it in a browser.** Run `npm ci` and `npm run dev`, then open the printed local address. Browser mode uses read-only bundled fixtures. Native mode reads selected local folders and uses OS dialogs.

## Language support

| Language   | Static dependency evidence                                    | Declarations                             | Compiler relationships |
| ---------- | ------------------------------------------------------------- | ---------------------------------------- | ---------------------- |
| JavaScript | Imports, re-exports, and supported aliases                    | Supported subset                         | Supported subset       |
| TypeScript | Imports, re-exports, type-only imports, and supported aliases | Supported subset                         | Supported subset       |
| Python     | Local package/module imports with bounded search roots        | Syntax preview for functions and classes | Outside scope          |
| Rust       | Conventional Cargo file modules and supported `use` paths     | Top-level syntax preview                 | Outside scope          |

The [language matrix](docs/LANGUAGES.md) lists resolver limits and reproducible fixtures. The [semantic guide](docs/SEMANTICS.md) explains compiler scope, uncertainty, and resources.

## CLI

Run these examples from a source checkout. A reviewed baseline accepts a full commit ID only.

```sh
cargo run --locked -p codeverse-core --bin codeverse-analyze -- /path/to/repo
cargo run --locked -p codeverse-core --bin codeverse-review -- /path/to/repo --inspect HEAD
cargo run --locked -p codeverse-core --bin codeverse-check -- /path/to/repo --languages js,ts --format json
cargo run --locked -p codeverse-core --bin codeverse-audit -- /path/to/repo --baseline FULL_REVIEWED_COMMIT_ID --format json
cargo run --locked -p codeverse-core --bin codeverse-audit -- /path/to/repo --current --file-only --format md
```

For Guardian and Audit, exit `0` means the declared scope passed, `1` means policy errors, and `2` means an invalid operation or incomplete coverage. See [the audit guide](docs/AUDIT.md) and [example Guardian policies](codeverse.rules.json).

## Architecture

```mermaid
flowchart LR
    Studio["React / TypeScript Studio"] -->|Scoped IPC| Shell["Tauri desktop"]
    Shell --> Core["Shared Rust analysis core"]
    CLI["Headless CLI"] --> Core
    Core -->|Bounded reads| Source["Selected local repository"]
    Core -->|Read-only review| Git["Local Git objects"]
    Core -->|Authorized JS/TS source manifest| Compiler["Bundled TypeScript compiler"]
    Core --> Evidence["Graph, findings, and source evidence"]
```

Tauri 2 handles native selection and export. Rust and Tree-sitter handle bounded scanning and language resolution. React Flow visualizes dependencies, and Prism highlights read-only source. The compiler worker uses a pinned TypeScript/Node runtime and a virtual source host. [Design and security boundaries](DESIGN.md)

## Privacy and limits

Analysis stays on the machine. CodeVerse needs no account, hosted AI API, product telemetry, or repository uploads. Repository code, build hooks, and tests are never executed by the analyzer. Reports can include file paths, names, and specifiers, so review them before sharing. [Security policy](SECURITY.md)

Coverage is bounded by the scan scope, parser support, and unresolved imports. Dynamic behavior, macro expansion, runtime dependency injection, and several workspace layouts can fall outside the model. A passing policy applies to the evidence it evaluated. CodeVerse is a local developer tool with documented filesystem race limits.

## Performance

Reproduce the synthetic scan and graph measurements with `npm run benchmark` followed by `npm run benchmark:render`. The dense 2,000-file Windows fixture recorded a 2.17 s warm debug-scan median and a 546 ms median render for a 250-node view. Fixture shape, run counts, hardware, and measurement limitations are in the [verification record](docs/STATUS.md) and [benchmark method](docs/benchmarks/README.md).

## Develop

Use Node **25.8.1** to prepare the offline compiler, Rust, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Then run:

```sh
npm ci
npm run desktop:semantic
```

The [contributor guide](CONTRIBUTING.md) lists the complete checks and fixture conventions. See the [roadmap](ROADMAP.md), [changelog](CHANGELOG.md), and [MIT license](LICENSE) for planned work, release history, and terms.
