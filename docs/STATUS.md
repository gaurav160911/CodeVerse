# CodeVerse implementation report

6 December 2026 · Windows x64 · Application version 1.0.0

| Milestone                      | Delivered locally                                                                                                                                                                                | Verification                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| v0.7.0 Structural Change Audit | Reviewed Git and policy fingerprints, finding deltas, dependency and cycle differences, file and compiler-reference paths, candidate tests, snapshot-restricted source, and JSON/Markdown export | Real Git and compiler fixtures, CLI exit-contract checks, Chromium audit and download                    |
| v0.8.0 Language adapters       | Python and Rust static dependency resolution, syntax declarations, coverage and language filters, shared file and Git budgets, and scoped Guardian/audit CLI                                     | Mixed fixture, JS/TS regression suite, fixed-commit read-only Click and byteorder scans                  |
| v0.9.0 Studio                  | Search and navigation, dashboard, recent project shortcuts, bookmarks, local theme/layout, source tabs, side-by-side source and retained analysis workflows                                      | Chromium keyboard, preference persistence, comparison, graph and export workflows with real fixture data |
| v1.0.0 Genesis candidate       | Unsigned Windows x64 EXE and MSI build and checksum recipe, offline WebView2 and compiler resources, artifact verification workflow, and installation documentation                              | Windows build and local verification. Release approval includes the remaining gates below.               |

## Automated verification

The local suite passed 65 Rust/native/benchmark fixture tests, 52 frontend tests, 10 Chromium workflows, and 9 compiler-worker tests. The pinned compiler tests ran explicitly. Workspace Clippy with warnings denied, Rust formatting, TypeScript/Vite production build, version consistency and the scoped JS/TS architecture self-policy passed. The current CI workflows have no observed run on a published release tag.

The controlled Git fixture kept Node, npm and Rust off the test process PATH. The headless audit used the bundled runtime located under a directory with spaces and a non-ASCII name, returned exit 0, and retained two compiler-resolved paths involving the deleted declaration. A policy-byte mismatch was also surfaced as an incomplete result before the fixture was made byte-identical across snapshots.

A separate Chromium rendering benchmark passed. On Windows x64 with a Ryzen 7 8845HS, the synthetic 2,000-file fixture with eight imports per file had a 2.17 s warm debug-scan median, a 546 ms median render for the capped 250-node graph, and a 62.6 ms selection median. The scan sampled a 52.4 MiB peak working-set lower bound. These observations cover the development render and debug scan on this host. The repeatable commands are npm run benchmark and npm run benchmark:render.

The public fixture results and their commits are in [Language adapters](LANGUAGES.md). Under PEP package-root and Cargo conventional module limits, scope gaps are reported. Compiler-backed evidence covers JavaScript/TypeScript. The document [Structural Change Audit](AUDIT.md) explains scope, coverage and the CLI exit contract.

## Location and release gates

The installers were built from clean source commit `65c10e4`. Both SHA-256 hashes and byte counts match the asset manifest. Administrative extraction of the final MSI verified all 105 compiler resource hashes. Running the headless audit against the extracted resources passed without Node, npm, or Rust on PATH. The native folder picker and scan were observed in a Windows launch of the candidate payload. Full installation, native workflow export, upgrade, and uninstall coverage await a clean test environment.

The installer outputs are `target/release/bundle/nsis/CodeVerse_1.0.0_x64-setup.exe` and `target/release/bundle/msi/CodeVerse_1.0.0_x64_en-US.msi`. SHA-256 checksums and machine-readable metadata are under `target/release/bundle`. The prepared runtime and generated installer assets stay outside Git. See [Studio and Windows packaging](GENESIS.md).

Public release approval awaits a clean offline VM install/upgrade/uninstall matrix, signing, and an observed CI run on the release source. macOS and Linux native packages and verification remain open. The browser workflow fixtures supplement native smoke checks. External usability sessions, a public landing page and workflow video remain release work.
