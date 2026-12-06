# Studio and Windows packaging

## Studio

Use the **Dashboard** to check the scan snapshot, coverage, reviewed commit, and bookmarked files. **Ctrl+K** or **Command+K** searches workspaces, file paths, static declarations, and findings from the current audit. Use the arrow keys to select, Enter to open and Escape to return. Source tabs stay in the session. The **Change Intelligence** workspace can show the same file from both snapshots side by side. Exports are explicit local saves through each workspace. The bundled browser demo is read-only.

Theme, panel dimensions and visibility, recent folder shortcuts, and source bookmarks use versioned local preferences. **Settings** resets the layout or clears the shortcuts and bookmarks. A recent path starts the native folder picker at that path. Folder confirmation is required again, and the app takes a fresh scan.

## Windows x64 candidate

From a clean source checkout, use Node 25.8.1, npm, Rust and the MSVC/Windows SDK tools. The build-time Tauri bundler can fetch Microsoft's offline WebView2 installer. Use:

```powershell
npm ci
npm run verify:versions
npm run package:windows
```

The default recipe creates the per-user NSIS setup EXE and WiX MSI under `target/release/bundle`, with `SHA256SUMS.txt` and an asset manifest once the selected packages build. Use `npm run package:windows -- --exe-only` or `--msi-only` to produce an individual format. These packages include the offline WebView2 installer and the pinned Node 25.8.1/TypeScript 5.9.3 resources and licenses. Rust, Node, npm, and a local development server are unnecessary for end users. Git comparison uses an existing Git installation outside the selected repository. File exploration and current-only audits can run without Git.

An unsigned candidate can prompt a trust decision on Windows. Use checksums from the same reviewed build to check transferred bytes. No signing, automatic update server, or public publication is configured.

## Release verification

Read [current status](STATUS.md) before distributing a package. For each advertised package, capture installer hashes, native launch, offline analysis in a clean test profile without development tools, preview and export, upgrade preference retention, and uninstall/repository preservation. Release criteria include a reviewed tag, observed CI for the exact source, and verified lifecycle coverage for every advertised platform. Windows x64 is the local candidate target. macOS and Linux remain source/CI compatibility targets until native packaging and install checks establish support.
