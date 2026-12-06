# Language adapters

| Language                  | Static imports                                                   | Declaration evidence                                                                | Compiler-backed references                        |
| ------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| JavaScript and TypeScript | Verified for supported import and alias forms                    | Verified for supported compiler declarations and syntax candidates                  | Verified subset with the prepared pinned compiler |
| Python                    | Verified subset of static local module resolution                | Preview for functions and classes, with public top-level names as export candidates | Unsupported                                       |
| Rust                      | Verified subset of conventional Cargo file modules and use paths | Preview for named top-level declarations                                            | Unsupported                                       |
| Java, Go, C, and C++      | Unsupported                                                      | Unsupported                                                                         | Unsupported                                       |

The graph, Guardian, and audit serialize scopes, file counts, and adapter coverage. Files recognized as another source language count outside coverage. The graph can filter by language, and Guardian and Audit accept `--languages js,ts,py,rs`. These filters and CLI scopes apply to whole language classes. Mixed projects retain separate module resolution, and JS/TS alone goes to the compiler. The dedicated semantic workspace reports its JS/TS scope. A mixed-project audit that requests compiler evidence reports the non-JS/TS scope as incomplete. An explicit file-only audit can evaluate supported local edges.

## Python

A single data-only `codeverse.analysis.json` can declare up to 16 ordered roots, relative to the selected repository. The default root is the selected directory. For a conventional source layout, create this file at the repository root:

```json
{ "schemaVersion": 1, "pythonRoots": ["src", "."] }
```

Absolute imports follow the declared roots, and relative imports require a recorded package with `__init__.py`. Verified evidence includes a direct module or package import, aliases, and `from . import module` when the corresponding local module exists. Namespace packages, runtime `sys.path` mutation, conditional import execution, dynamic imports, circular import runtime effects, and arbitrary re-export binding are outside the verified resolution model.

## Rust

The adapter registers `src/lib.rs` and `src/main.rs` next to a `Cargo.toml` and follows declared file modules resolved through `name.rs` or `name/mod.rs`. It handles straightforward `mod` and `use` statements, including `crate`, `self`, `super`, brace lists and aliases for manifest-local modules and supported named declarations. Files shared by multiple conventional crate roots retain ambiguous crate-relative coverage. Inline modules, feature-conditioned modules, `#[path]`, custom targets, integration crate roots, dependency/workspace metadata, procedural macros, generated code, and trait dispatch are outside this initial scope. Module registration reads known source paths and the presence of a manifest. It never starts Cargo or reads a user's global package store.

## Verification and budgets

The tested core fixture covers relative and absolute Python imports, aliases, missing modules, syntax errors, Rust module and grouped-use evidence, conditional and overridden paths, mixed-name collisions, separate cycle groups, checked source preview, deterministic snapshots, and cancellation. Python 0.25.0 and Rust 0.24.2 Tree-sitter grammars are pinned and MIT-licensed. All adapters share the 2,000-source, 32 MiB aggregate, 1 MiB/file, and 100,000-entry budgets. The baseline uses the same analyzers with manifest-restricted Git materialization.

Read-only public checks used [Click 8.1.8](https://github.com/pallets/click/tree/934813e4d421071a1b3db3973c02fe2721359a6e) and [byteorder 1.5.0](https://github.com/BurntSushi/byteorder/tree/ec068eefa042d494475db125c4b034bd8e9e34dd). Click produced 70 Python files and 58 internal edges with default roots. byteorder produced three Rust files and explicitly incomplete coverage around conditional modules and out-of-crate targets. The Rust positive edge/line assertions come from the controlled fixture.
