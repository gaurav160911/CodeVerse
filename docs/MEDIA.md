# Genesis media gallery

The captures below show the actual Windows CodeVerse application with its read-only bundled fixtures. The app renders real analyzer, compiler, policy, and Git review output. Capture the app in an isolated profile before opening private repositories.

| Workspace               | Capture                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Architecture Explorer   | [File map and source](media/01-architecture-explorer.webp)                                                                                                   |
| Interactive graph       | [Focused dependencies](media/02-focused-graph.webp)                                                                                                          |
| Studio dashboard        | [Dark](media/03-studio-dark.webp) · [Light](media/04-studio-light.webp)                                                                                      |
| Mixed-language project  | [Native language coverage and Python source](media/13-mixed-languages.webp)                                                                                  |
| Impact Radar            | [Import evidence path](media/05-impact-radar.webp)                                                                                                           |
| Semantic Explorer       | [Compiler-resolved declaration](media/06-semantic-explorer.webp)                                                                                             |
| Change Intelligence     | [Reviewed baseline and file differences](media/07-change-intelligence.webp)                                                                                  |
| Source comparison       | [Committed and current source](media/08-source-comparison.webp)                                                                                              |
| Architecture Guardian   | [Policy findings](media/09-architecture-guardian.webp)                                                                                                       |
| Structural Change Audit | [Policy approval](media/10-review-audit-policy.webp) · [Findings](media/11-audit-findings.webp) · [Committed source](media/12-committed-audit-evidence.webp) |

[Structural review GIF](media/structural-review.gif) · [Repository social preview](media/social-preview.png)

The GIF steps through the actual native WebView, from the architecture graph through Git baseline review to committed audit evidence. The screenshot generator is `scripts/capture-studio-gallery.mjs`. Pass the loopback WebView debug port of a disposable local CodeVerse instance. The shipping app configuration does not open this port. Gallery captures and frame PNGs are written under `target/genesis-gallery`. FFmpeg encodes the published WebP and GIF derivatives.
