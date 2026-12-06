# CodeVerse product website

Run `npm ci` at the repository root, then `node scripts/build-website.mjs`. The generated static website is in `target/genesis-site`. Serve that directory over HTTP. The source lives here and the native desktop entry point stays at the repository root.

The build copies an actual Studio capture and builds the bundled browser demo into the same static output. Browser evidence comes from the checked-in fixtures. The website links to GitHub Releases and the installation guide. Candidate assets are managed through the repository’s verification workflow.

A host can serve the generated directory under a subpath because the demo uses relative asset URLs. Preview the landing, bundled demo, documentation links, and download status before any deployment.
