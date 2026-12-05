# CodeVerse Architecture Guardian

Repository: v04-smoke
Status: failed
Snapshot: e9dee0ad6049ed10e38b1ef203dd01f92858fd371dcefc4c822c5b224cf60f13
Rules: codeverse.rules.json (5cc08af78ab5208b8b946af96808c6a9d5bace89c8497b61f41649fbba085a75)
Reviewed baseline: 5ce047b7568a29ca99f7688311031317a1e834ec
Errors: 2; warnings: 1; total findings: 3
Findings truncated: false
Coverage: {"files":3,"internalDependencies":3,"unresolvedImports":0,"acknowledgedUnresolved":0,"scanWarnings":0,"baselineWarnings":0,"baselineUnresolved":0,"unevaluatedRules":[]}

- warning [fanout-advisory] src/service.ts: src/service.ts imports 1 distinct internal files; limit is 0
- error [no-new-cycles] src/feature.ts: New circular dependency group contains 2 files
  Related files: src/feature.ts, src/service.ts
- error [service-boundary] src/service.ts:1: src/service.ts imports src/feature.ts, which this rule forbids

- Rules inspect bounded static JS/TS imports, not runtime execution or semantic correctness.
- Dependency boundaries use resolved internal targets; specifier rules inspect raw static import strings.
- Known external imports are outside internal-boundary checks. Unresolved exceptions are explicit policy acknowledgements.
- Cycle rules compare SCC member sets; explicit type-only filtering describes syntax, not compiler emit.
- Results belong to source/config snapshots. Rescan after edits; files can change during analysis.
- Reports retain up to 1,000 findings and 40 related cycle files; full counts and truncation remain visible.
