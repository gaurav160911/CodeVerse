# Genesis release stabilization report

**Disposition** — v1.0.0 Windows x64 prerelease candidate. The release workflow prepares Actions artifacts. Stable publication remains gated on a clean Windows lifecycle test and maintainer review of signing and distribution.

## Changes and files

- Repaired the invalid locked dependency and updated actions, controlled checkout credentials, prepared semantic resources in Windows verification, and restored clean package installation. `package-lock.json`, `.github/workflows/`.
- Fixed runtime verification for the official Linux executable, while retaining individual and aggregate size bounds, canonical containment, and hash verification. `crates/codeverse-core/src/semantic.rs`.
- Added exact-source Windows asset verification and an administrative MSI resource smoke test. `scripts/verify-windows-assets.mjs`, `scripts/smoke-windows-msi.ps1`.
- Updated product presentation, release notes, evaluation protocol, templates, and evidence. `README.md`, `ROADMAP.md`, `docs/`, `.github/ISSUE_TEMPLATE/`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- Prepared a static product website with the real bundled browser demo. `website/`, `scripts/build-website.mjs`.

## CI failure analysis

The run on `a6d0c2d` reached `npm ci` and failed in Frontend, Semantic, Audit and Desktop. The lockfile contained an invalid `dom-accessibility-api` version and tarball path, `0.6.06`. Restoring the original version and tarball, `0.5.16`, made the clean install succeed. [Original GitHub run](https://github.com/gaurav160911/CodeVerse/actions/runs/47610737518)

The first verification run passed installation and exposed a separate Linux runtime failure. Semantic tests reported “Invalid compiler resource location or size”, and Audit lost compiler-backed evidence. The official `node-v25.8.1-linux-x64/bin/node` is 128,665,128 bytes. The old 120 MiB ceiling was 125,829,120 bytes. The resource verifier now has a 256 MiB executable ceiling, 16 MiB limit per other file, and a 320 MiB aggregate ceiling. [First verification run](https://github.com/gaurav160911/CodeVerse/actions/runs/47622705228)

The next run passed all seven application verification jobs. The chained Windows installer job failed at version consistency because the Cargo.lock matcher assumed LF on a CRLF checkout. An isolated CRLF copy reproduced the failure. The matcher now normalizes CRLF, and Git attributes establish consistent text line endings for fresh checkouts. [Windows candidate preflight run](https://github.com/gaurav160911/CodeVerse/actions/runs/47623553432)

### Local verification

A fresh install, version check, production build, 52 Vitest tests, 9 worker tests, 65 Rust workspace tests including compiler cases, 10 Chromium workflows, strict Clippy, and formatting passed during the stabilization. The focused semantic and audit run repeated all 15 cases after the runtime-bound change. The local audit of the extracted MSI used a real Git baseline, verified 105 runtime hashes, and recovered two deleted-symbol paths with developer tools absent from PATH.

### Remote and artifact verification

Use [the verification branch’s Actions runs](https://github.com/gaurav160911/CodeVerse/actions?query=branch%3Arelease%2Fgenesis-verification) and match the run SHA to the generated asset manifest. The package workflow requires both installers, SHA-256, exact source identity, and the MSI resource smoke report. Download artifacts while the run retains them. The [current status](docs/STATUS.md) distinguishes independently observed results from pending gates.

### Performance

The recorded dense 2,000-file Windows synthetic fixture measured 2.17 s warm debug-scan median, 546 ms median graph render at the 250-node display cap, 62.6 ms median selection, and a 52.4 MiB sampled peak working-set lower bound. These observations apply to the recorded development runs. See [benchmark setup and prior observations](docs/benchmarks/README.md).

## Release procedures and remaining gates

1. Review the verification branch and match the green run, source commit, and candidate asset manifest. Download and checksum the EXE/MSI from the exact run. The [installation guide](docs/GENESIS.md) documents the commands.
2. In an isolated Windows x64 VM, establish a fresh Windows user with no developer tools. Obtain the exact installers while online, then disconnect networking. Recorded MSI administrative extraction supplements this test.
3. Exercise EXE and MSI installation, launch, folder selection, semantic analysis, audit, native JSON and Markdown export, restart persistence, upgrade from a controlled prior package, and uninstall. Verify repositories survive removal and record app data retention explicitly.
4. Review the [security report](docs/SECURITY_REVIEW.md) and use protected signing credentials or label an unsigned distribution. No certificate was supplied for this stabilization.
5. Review distribution, repository metadata, and the locally prepared website before publication. Run the [developer evaluation protocol](docs/EVALUATION.md) with consenting participants and public or synthetic repositories.
6. Advertise macOS or Linux desktop installers after independent native build and lifecycle verification. The core CI matrix is separate evidence.

[Release notes](docs/RELEASE_NOTES_v1.0.0.md) · [Media gallery](docs/MEDIA.md) · [Language matrix](docs/LANGUAGES.md)
