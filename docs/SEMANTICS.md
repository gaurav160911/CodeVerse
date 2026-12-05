# Semantic Intelligence implementation

The semantic engine uses the pinned TypeScript 5.9.3 compiler API and a pinned local Node 25.8.1 runtime. It complements the Rust static file graph. Compiler bindings identify static declaration targets; they do not establish runtime dispatch, behavioral compatibility or type correctness. Public API differences are candidate review items.

## Run offline

Install locked frontend dependencies using npm ci and use Node 25.8.1 for preparation. Run npm run semantic:prepare once; it copies the existing runtime, compiler, standard libraries, worker and redistribution notices into the ignored semantic-runtime directory. It does not download a runtime or load any selected project's tools. Other Node versions remain usable for the existing file explorer, but preparation refuses to package an unverified runtime version.

Use npm run desktop:semantic for the desktop workflow, or cargo run --locked -p codeverse-core --bin codeverse-semantic -- /local/project for JSON. Add --baseline FULL_REVIEWED_COMMIT_ID after inspecting a local commit with codeverse-review to compare public APIs. The CLI exits 0 for complete declared coverage or 2 for incomplete/unavailable/invalid input. Existing CLIs are preserved.

npm run build:semantic prepares the runtime and requests an unbundled optimized desktop build with local semantic resources. The companion directory must stay alongside the executable; this is not a signed installer. Preparation and analysis are distinct: analysis runs offline after the trusted resources are prepared. If resources are unavailable, the app shows an error and preserves the previous file graph.

## Trust boundary and bounds

Rust checks current source against the active manifest/fingerprints, then transmits approved contents and canonical-contained config data as JSON. The worker's custom compiler host resolves source/config exclusively from this in-memory map. Bundled standard libraries come only from its resource directory. It does not delegate reads to ts.sys, load project plugins, execute scripts, fetch modules or emit files. Node runs with read permission limited to its trusted resource directory, a 256 MiB old-space setting, and inherited NODE_OPTIONS/NODE_PATH removed. This permission model is defense in depth, not a secure sandbox against a compromised runtime or hostile concurrent local filesystem.

Input: 2,000 sources, 1 MiB/file, 32 MiB source, 128 configs of at most 64 KiB, 36 MiB protocol input. Output: 8 MiB, 10,000 declarations/exports, 50,000 module records/relations, 200 diagnostics, signatures capped at 2,000 characters for declaration display and 8,000 for API evidence, 200 API properties. Truncation is explicit and prevents complete coverage. A Rust process lease rejects overlap; cancellation kills the child and preserves prior successful state. The shared process transport has a 20-second wall deadline, concurrent capped pipes and no shell.

The generated runtime manifest records versions and SHA-256 checksums for the executable, compiler and worker. Checks detect accidental local changes; the manifest is not a signed authenticity guarantee. Trusted distribution files and standard library directory must remain under application ownership. Node and TypeScript licenses are copied into the package. Source archives exclude generated runtime binaries.

## Supported evidence and limitations

- Nearest tsconfig/jsconfig compiler options, local config inheritance and alias paths operate over the supplied virtual data. Absolute/package-based extends, package files, project references outside the manifest and generated sources remain unavailable. Include/exclude settings do not silently remove source that the file scanner already approved. Diagnostic and snapshot coverage remain visible.
- Named functions, methods, classes, interfaces, type aliases, enums and variables have snapshot-scoped IDs and source ranges. Aliases/re-exports resolve to original compiler declarations; overloads retain distinct declarations. Anonymous default declarations are represented as default. Parameters, destructured bindings and dynamic property/namespace behavior are outside the advertised declaration subset.
- References and defensible call/construct bindings link only to approved declaration IDs. Uncertain instance/interface/computed dispatch is candidate evidence. Unavailable/out-of-manifest call targets remain unresolved. Static literal dynamic imports and unshadowed CommonJS require are separate module evidence; computed strings remain unresolved.
- Reverse symbol reachability is potential impact, with an explicit type-only and candidate policy, deterministic representative paths, 250 retained affected entries and 40 steps/path. The map retains at most 30 affected entries. File-level Impact Radar remains available when symbol evidence is partial.
- Public exports are compared by export file/name and normalized compiler type/call/member signatures, not snapshot-scoped IDs. Added/removed exports and signature changes preserve their respective snapshot evidence. Renames are removal/addition. Exact semantic compatibility, runtime dispatch and tests are not inferred.
- Symbols imported under multiple configuration contexts can have incomplete project attribution. Workspace packages and package exports are not discovered by reading arbitrary node_modules. No semantic completeness claim is made for unavailable dependencies.

## Evidence

The worker comparison suite exercises alias/re-export binding, distinct scopes, overloads, arrows, construction, type-only references, uncertain dispatch, literal/computed/shadowed imports, virtual inheritance, malformed/unavailable projects, deterministic public signatures, inert source and traversal rejection. Rust tests validate canonical input, freshness, stable API identity, actual offline transport and cooperative cancellation. Browser tests use actual Rust/compiler-generated constellation evidence, not invented symbols.

The constellation sample is intentionally incomplete: JSX/config and out-of-manifest call targets produce visible diagnostics/coverage. Do not treat the example as a complete compiler project. Runtime packaging adds roughly 108 MB on the measured Windows host; small-process startup and library loading dominate the three-file/small-project workflow. Raw timing observations are retained with the milestone verification record. Windows native observations are recorded only after actually exercising them.
