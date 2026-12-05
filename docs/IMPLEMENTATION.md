# Roadmap execution record

The supplied December 5 implementation plan proposes stability (0.5.1), compiler-backed JS/TS evidence (0.6), a unified deterministic change auditor (0.7), and individually verified language adapters (0.8). Its baseline lacks the initial publication that subsequently happened: commit 8f9e9b0 is on GitHub and its remote workflow passed. The document is a proposed specification, not evidence that these future features exist.

| Milestone                 | Current state                              | Acceptance evidence                                                                                                                         |
| ------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.5.1 stability           | Local milestone complete; ready for review | [Stability record](STABILITY.md), [raw benchmarks and method](benchmarks/README.md)                                                         |
| 0.6 semantic intelligence | Planned; not implemented                   | Requires reviewed 0.5.1 gate, pinned offline compiler worker, manifest-only source/config contract, comparison fixtures and native fallback |
| 0.7 change auditor        | Planned; not implemented                   | Requires shared desktop/CLI engine, baseline/current policy and finding deltas, coverage-preserving exit codes, semantic evidence from 0.6  |
| 0.8 language adapters     | Planned; not implemented                   | Preserve JS/TS; validate Python and Rust independently, publish capability matrix; Java/Go/C++ remain deferred until supported by evidence  |

The plan's review at each version gate is retained. No semantic or polyglot capability is advertised on the basis of a schema or parser alone. There is no AI API requirement, telemetry, project script execution, automatic test execution or automatic code modification in this scope. MyFocus and BoliPiece are excluded from compatibility sampling at the user's request; only CodeVerse and public fixtures are used.

For 0.6, first prototype the pinned TypeScript compiler API against approved, bounded JSON inputs and compare aliases, re-exports, scopes, overloads and unresolved dispatch with golden fixtures. Resolve packaging and cancellation before wiring desktop commands. For 0.7, preserve baseline policy identity and report policy weakening explicitly. For 0.8, introduce the adapter contract before enabling each language and expose incomplete coverage in Guardian and audit results.
