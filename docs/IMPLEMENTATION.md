# Historical roadmap execution record

The [current implementation report](STATUS.md) covers the completed local feature work and remaining public release gates.

The supplied December 5 implementation plan proposes stability (0.5.1), compiler-backed JS/TS evidence (0.6), a unified deterministic change auditor (0.7), and individually verified language adapters (0.8). Its baseline lacks the initial publication that subsequently happened: commit 8f9e9b0 is on GitHub and its remote workflow passed. The document is a proposed specification, not evidence that these future features exist.

| Milestone                 | Current state                                   | Acceptance evidence                                                                                                                        |
| ------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 0.5.1 stability           | Local milestone complete; ready for review      | [Stability record](STABILITY.md), [raw benchmarks and method](benchmarks/README.md)                                                        |
| 0.6 semantic intelligence | Implemented and verified locally                | [Semantic contract, runtime, limits](SEMANTICS.md); worker/Rust/UI/browser evidence in VERIFICATION.md                                     |
| 0.7 change auditor        | Headless engine/CLI preview; release incomplete | [Audit preview, implemented scope and remaining work](AUDIT-PREVIEW.md)                                                                    |
| 0.8 language adapters     | Planned; not implemented                        | Preserve JS/TS; validate Python and Rust independently, publish capability matrix; Java/Go/C++ remain deferred until supported by evidence |

The user authorized continuous implementation through the remaining milestones after reviewing the first stability result. Version gates remain verification checkpoints, without a separate pause after each release. No semantic or polyglot capability is advertised on the basis of a schema or parser alone. There is no AI API requirement, telemetry, project script execution, automatic test execution or automatic code modification in this scope. MyFocus and BoliPiece are excluded from compatibility sampling at the user's request; only CodeVerse and public fixtures are used.

For 0.6, first prototype the pinned TypeScript compiler API against approved, bounded JSON inputs and compare aliases, re-exports, scopes, overloads and unresolved dispatch with golden fixtures. Resolve packaging and cancellation before wiring desktop commands. For 0.7, preserve baseline policy identity and report policy weakening explicitly. For 0.8, introduce the adapter contract before enabling each language and expose incomplete coverage in Guardian and audit results.
