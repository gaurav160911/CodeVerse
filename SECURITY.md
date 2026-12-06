# Security and privacy

CodeVerse analyzes the selected source manifest locally. It reads Git snapshots through a locally installed Git and uses a bundled compiler for JS/TS evidence. It does not run package installers, build scripts, project commands, hooks, or project tests.

Report a suspected vulnerability privately through the repository's **Security** tab when private reporting is enabled. Include the CodeVerse version, operating system, affected workflow, and a small synthetic reproduction. Remove credentials, personal paths, and proprietary source before sharing diagnostic files. Use a regular issue for ordinary reproducible defects.

The desktop process trusts its own installer, runtime resources, OS and the operator's choice of repository. Canonical path checks reduce accidental traversal. A concurrent local process can still replace source between containment checking and file reading. See [the design and residual risks](DESIGN.md#security-considerations).
