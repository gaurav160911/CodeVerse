# 0.5.1 measured stability

Status: local milestone complete for the declared measured scope; remote publication pending. Base commit 8f9e9b056b7dc221e49248728846e0f3b14767ca; changes are in the local 0.5.1 milestone checkpoint. App manifests and both lockfiles are synchronized to 0.5.1. Date: 2026-12-05, Asia/Kolkata. The uploaded plan is proposed scope; this record states observed results.

## Implemented and measured

- Deterministic disposable fixtures: 100, 500, 1,000, 2,000 and 2,001 sources; widths 1 and 8, ring cycles, unresolved relative imports and ignored sources. Real scans, edited rescan and cancellation are measured, with one generator correctness test in CI.
- Three warm runs per fixture and five impact traversals including path materialization. Four scans/process include a first scan with a warm OS cache. Native memory is not inferred from a browser heap measurement: Windows process peak working set samples are lower bounds and null means unavailable.
- Actual bounded graph rendering and selection: 30 Chromium measurements, with the same stable view options used by the app. See [method, medians, ranges and raw results](benchmarks/README.md). Debug scans at 2,000 files showed approximately 1.19 seconds warm median at width 1 and 4.02 seconds at width 8. These are observations on this host, not latency promises.
- Exact duplicate shared-config warnings are deduplicated; distinct warnings still prevent clean Guardian coverage. A public sample reproduced the defect and a controlled regression now protects it.
- Stale Guardian evidence requests a fresh Guardian check, suppresses outdated line highlighting and retains source freshness checks. No renderer filesystem access was added.

## Native Windows observations

Controlled Git fixture baseline: 5ce047b7568a29ca99f7688311031317a1e834ec. The working tree has a deleted legacy module, changed callers, a service/feature cycle, an alias config, a forbidden dependency rule and an advisory fanout rule. No unrelated project was modified.

| Check                                   | Observed result                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OS folder picker                        | Opened the controlled repository                                                                                                                         |
| Inspect and approve full baseline       | Resolved and explicitly confirmed the full commit                                                                                                        |
| Git compare                             | Four source changes, two added and one removed dependency, one new cycle group                                                                           |
| Guardian bound to reviewed baseline     | Two errors, one advisory, three rules; no unresolved imports or scan warnings                                                                            |
| Import evidence                         | service.ts line 1 opened the alias import                                                                                                                |
| Freshness                               | After an external edit, reopening source showed a stale notice; evidence line highlighting was suppressed                                                |
| Native report dialogs                   | JSON and Markdown saved; parsed/inspected both for fingerprints, baseline identity, rule evidence, and absence of raw source/absolute root               |
| Invalid configuration preserves results | Invalid rules JSON shown; prior findings and snapshot 326330d668420cb1 remained visible                                                                  |
| Native cancellation preserves results   | Cancelled a 2,000-source synthetic check during analysis; previous three-file graph, findings and snapshot remained visible with the cancellation notice |
| Repeated approved-baseline check        | Passed: after an edit, the new snapshot became 604d52fa58470578 while baseline 5ce047b7568a and all three findings were retained                         |

Sanitized native exports are retained as [JSON](benchmarks/guardian-native.json) and [Markdown](benchmarks/guardian-native.md). They deliberately describe a failing fixture, not CodeVerse's self-policy. Source changes triggered a native development rebuild during verification, which resets the active session; that is not evidence of successful session-preservation checks.

## Public compatibility samples

Only CodeVerse and public samples are authorized. MyFocus and BoliPiece were not inspected.

1. CodeVerse base commit 8f9e9b0 plus this candidate: 55 JS/TS sources, 190 dependency records, zero scan warnings. Selected evidence: GuardianPanel imports ReviewSource and guardian utilities; DependencyGraph imports architecture and graph; those imports resolve to their expected local files. CSS/JSON imports remain acknowledged unsupported assets in the self-policy. This is source comparison, not independent compiler verification.
2. [sindresorhus/is](https://github.com/sindresorhus/is/tree/e9c026c611c1160eaad50da00be4e676b626018f), commit e9c026c611c1160eaad50da00be4e676b626018f: downloaded source only, no dependency installation or project commands executed; worktree clean after scanning. Five sources, eighteen dependency records. Inspected source/index.ts lines 1–30: multiline type import resolves to source/types.ts; keysOf resolves to source/utilities.ts. test/test.ts resolves ../source/index.ts and ../source/utilities.ts. Node/package specifiers remain external. Package-based extends @sindresorhus/tsconfig is unsupported: one distinct warning after the fix (two duplicate warnings before). This sample is incomplete coverage and must not be reported as a clean compatibility pass.

Public source is not vendored into this project. Reproduce by checking out the recorded commit in a disposable directory and running codeverse-analyze against it. No builds/scripts from that project are needed. Larger independent samples and compiler comparisons remain necessary before broader resolution claims.

## Verification and release decision

Observed: 43 core integration tests, one benchmark fixture test, four desktop tests, 47 Vitest tests, six existing Chromium workflows = 101 functional/fixture tests. One additional Chromium measurement test passes. Production build and workspace Clippy with warnings denied pass. Cargo reports filesystem hard-link cache fallback warnings on this host; no Clippy code warning is suppressed. Local Guardian self-policy passes with explicit asset acknowledgements. Formatting is checked after saving documentation.

The published base commit's [remote workflow](https://github.com/gaurav160911/CodeVerse/actions/runs/47487970000) was observed completed with success through GitHub's API on December 5. This does not verify candidate changes remotely. No tag, installer, signing or new remote publication is claimed.

Gate decision: pass for this stability checkpoint, with the measurement limitations below explicitly deferred. Native repeated baseline, failure and cancellation checks completed; versions synchronized. Review this milestone before starting 0.6 as requested by the execution plan. Cold-cache runs, release-profile/native memory, larger public samples, and independently repeated process launches remain performance limitations, not invented measurements. No semantic worker or new adapter is enabled past this gate.
