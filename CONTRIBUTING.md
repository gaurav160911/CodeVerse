# Contributing

Use the setup and verification commands in [README.md](README.md). Keep changes focused on local repository exploration. Add parser/resolver fixtures for language changes and integration tests for filesystem changes. Keep Rust wire fields and `src/types.ts` synchronized.

Run `npm run format` and `cargo fmt --all`. Keep the core independent of Tauri. Document new analysis limitations or permissions in `DESIGN.md`. Never execute selected repository scripts/configuration.

## Native smoke test

1. Run `npm run desktop` with Tauri prerequisites installed.
2. Open `examples/constellation`; confirm seven files and nine connections.
3. Select `src/app.ts`; confirm three imports, source text, and navigation to `Header.tsx`.
4. Search `theme`, clear search, focus/clear focus, drag a node, pan, and zoom.
5. Reopen the picker and cancel; confirm the repository remains visible.
6. Open an empty folder, confirm the empty message, then return to the example.
7. Edit a copy of the example externally and rescan. Delete an already scanned file and confirm its preview fails gracefully.
8. Enable **Auto refresh**, add/edit/delete a source file, and confirm the graph updates while surviving selection/search remain intact. Disable watching and confirm subsequent edits require a manual rescan.
9. During a sufficiently large scan, confirm phase/file progress and use **Cancel scan**. Confirm the previous successful repository remains available and watching is paused.
10. Test a nearest tsconfig alias and a known import cycle; inspect the circular group and **Cycles only** filter. Check **Impact of selection** against reverse imports.
11. Switch to directory clusters, drill down, and switch to functions/classes. Confirm dashed symbol edges are described as candidates. Inspect highlighted source and declaration-line navigation.
12. Drag a node, export SVG through the native save dialog, and verify the vectors retain the arrangement. Cancel a second export and confirm no file is written.
13. Open **Impact Radar**, select multiple changed files, inspect direct/transitive evidence, toggle type-only imports, and open an exact import line. Confirm the change set survives returning from the source viewer.
14. Export Markdown and JSON through native save dialogs; parse JSON and verify snapshot ID, policy, evidence, totals and truncation. Cancel an export and confirm the app remains usable.
15. With watching disabled, modify a fixture after scanning and then load its preview. Confirm the stale-source notice appears, rescan, and confirm it clears. Never use an unrelated project for write-based smoke checks.
16. Create a fixture rules file with a forbidden dependency and a new-only cycle rule. Compare its Git baseline, run Guardian with that baseline, inspect both violations and exact source, then rerun using the retained baseline. Export and parse Guardian JSON.
17. Run `codeverse-check` against passing, failing, incomplete and invalid fixtures and verify exit codes 0/1/2. Confirm advisory warnings can pass, while scan warnings, unacknowledged unresolved imports and missing required baselines cannot. Run the repository's own rules before submitting changes.

Repeat on each platform before claiming native support. Browser tests do not automate the OS folder picker. Release signing/installers need separate validation; bundling is disabled for this MVP.

## Pull requests

Describe the user-visible change, policy changes, tests run, and limitations. Never include private repository source, machine-specific root paths, credentials, dependency folders, or build artifacts.

After editing the bundled sample, regenerate `src/demo-analysis.json` with `npm run demo:refresh` and format the result. Keep absolute machine paths out of that fixture. Browser tests use the generated graph; native tests analyze the source directly.
