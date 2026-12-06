# CodeVerse Genesis status

**v1.0.0 Windows x64 candidate** · 6 December 2026

The stabilization branch repairs clean npm installs and a Linux compiler-runtime size regression. Windows and Linux core verification, frontend tests, compiler and audit checks, and a Windows installer workflow are configured. The exact remote build evidence is available by commit in the [verification branch Actions runs](https://github.com/gaurav160911/CodeVerse/actions?query=branch%3Arelease%2Fgenesis-verification).

| Area                   | Latest evidence                                                                                                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source and docs        | [Genesis release report](../GENESIS_RELEASE_REPORT.md), [release notes](RELEASE_NOTES_v1.0.0.md), [roadmap](../ROADMAP.md)                                                                                                 |
| Workspaces             | Local Rust, Vitest, worker, and Chromium suites. Native WebView gallery uses actual bundled fixture data. [Media](MEDIA.md)                                                                                                |
| Language support       | JS/TS compiler subset; Python and Rust static file evidence and declared limits. [Language matrix](LANGUAGES.md)                                                                                                           |
| Windows packaging      | EXE and MSI build with offline WebView2 and compiler resources; package workflow checks source and hashes. MSI administrative extraction passed a real Git audit using the extracted compiler. [Install guide](GENESIS.md) |
| Privacy and security   | Dependency advisory results, runtime and subprocess boundaries, export and integrity review. [Security review](SECURITY_REVIEW.md)                                                                                         |
| Website and onboarding | Local-source landing and bundled demo, plus a prepared external [evaluation protocol](EVALUATION.md).                                                                                                                      |

Clean-VM offline installation, upgrade, full native exports and uninstall still require lifecycle testing. Signing and stable publication remain pending. Windows x64 is the only installer target being validated. macOS and Linux desktop packages have no independent native validation here.
