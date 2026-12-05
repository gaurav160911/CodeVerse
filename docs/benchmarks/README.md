# Measured stability baseline

Measured 2026-12-05T08:53:22.557Z on AMD Ryzen 7 8845HS w/ Radeon 780M Graphics, 16 logical CPUs, 15.3 GiB RAM, Windows_NT 10.0.26300 x64. rustc 1.99.0 (b940084d7 2026-09-28); Node v25.8.1. Rust **debug** profile. Chromium 159.0.8154.6, development frontend. Base source commit: 8f9e9b056b7dc221e49248728846e0f3b14767ca, with the benchmark and stability changes in this checkpoint.

Reproduce with npm run benchmark, then npm run benchmark:render. Raw results stay in tests/artifacts/benchmarks; copy results.json and render.json here before running node scripts/summarize-benchmark.mjs to refresh this record. The generator creates disposable temporary source trees and removes only those trees through tempfile. It uses no downloaded project tools. Fixture generator version 1, seed 0 (deterministic modular arithmetic, no random number generator). Width is outgoing internal imports/file; each graph has a ring cycle, an unresolved relative import every 97 files, and an ignored source. The 2,001-file cases exercise partial coverage.

All timings are milliseconds. Repeated metrics show **median (min–max)**: three warm scans and three renders/selections, five impact traversals including every path. First scan and edited rescan are single observations. Selection uses a DOM click and two animation frames; it excludes physical pointer movement. Rendering starts after graph JSON is loaded and ends when the expected bounded node count and viewport transform exist; it is not a GPU completion measurement.

| Files / width | Analyzed | First  | Warm                   | Edited rescan | Cancel latency | Impact + paths      | Render                | Select              | Peak MiB lower bound | Warnings |
| ------------- | -------- | ------ | ---------------------- | ------------- | -------------- | ------------------- | --------------------- | ------------------- | -------------------- | -------- |
| 100 / 1       | 100      | 59.2   | 55.8 (53.4–69.1)       | 107.1         | 0.13           | 2.2 (1.4–5.2)       | 190.2 (185.5–215.0)   | 35.9 (32.3–283.3)   | unavailable          | 0        |
| 100 / 8       | 100      | 145.0  | 144.2 (137.2–161.1)    | 148.3         | 0.14           | 0.8 (0.6–2.5)       | 598.2 (476.3–617.1)   | 46.3 (32.6–50.5)    | 8.9                  | 0        |
| 500 / 1       | 500      | 361.5  | 304.0 (290.9–344.0)    | 255.6         | 0.16           | 19.7 (17.1–21.9)    | 416.9 (348.0–449.7)   | 72.8 (59.4–83.2)    | 8.5                  | 0        |
| 500 / 8       | 500      | 522.6  | 515.7 (515.5–538.6)    | 534.1         | 0.20           | 5.4 (4.0–7.6)       | 1111.3 (713.8–1181.4) | 250.9 (125.5–263.4) | 13.9                 | 0        |
| 1000 / 1      | 1000     | 550.3  | 556.5 (518.1–563.7)    | 862.6         | 0.48           | 81.1 (73.9–93.6)    | 417.1 (415.0–567.3)   | 73.8 (65.2–81.9)    | 12.0                 | 0        |
| 1000 / 8      | 1000     | 1430.0 | 1972.9 (1689.1–1974.4) | 1948.1        | 0.28           | 17.9 (10.6–20.5)    | 744.2 (601.3–850.4)   | 80.5 (68.4–107.9)   | 29.9                 | 0        |
| 2000 / 1      | 2000     | 1058.8 | 1193.0 (1167.6–1497.4) | 1809.8        | 0.62           | 422.2 (396.1–452.4) | 330.0 (313.4–354.7)   | 59.5 (58.7–65.2)    | 16.1                 | 0        |
| 2000 / 8      | 2000     | 3912.4 | 4016.1 (3979.7–4024.1) | 3970.4        | 0.74           | 52.1 (48.7–59.6)    | 728.6 (692.4–868.3)   | 75.4 (67.5–206.3)   | 52.3                 | 0        |
| 2001 / 1      | 2000     | 1140.2 | 1937.9 (1826.2–2122.4) | 1929.5        | 0.66           | 1.0 (0.9–2.1)       | 281.9 (281.4–333.5)   | 47.1 (46.3–57.4)    | 16.0                 | 1        |
| 2001 / 8      | 2000     | 3361.4 | 4354.8 (4075.3–4950.3) | 4784.8        | 0.58           | 60.6 (58.7–80.4)    | 600.1 (556.3–703.4)   | 56.3 (55.3–68.4)    | 52.3                 | 1        |

- First scan is not an OS cold-cache measurement.
- Warm scans reuse the process and OS cache, with no application cache.
- Memory is a polled Windows process peak working set lower bound, not allocator size or native app memory; null means unavailable.
- Memory polling and other desktop activity can affect timings.
- Impact measurement includes materializing every evidence path, not rendering.
- Render/interaction timings are measured separately in Chromium, not WebView2.
- Cancellation is requested in the first parsing callback; latency excludes discovery.
- Synthetic dependency density is bounded to 1 or 8 outgoing internal imports per file.
- Warm scans still read and parse every file. Temp-file creation precedes the first measurement and warms the OS cache.
- One process per size/shape; four scan observations, one edited rescan, one cooperative cancellation. First callback cancellation measures an early checkpoint, not the worst parser/filesystem delay.
- Memory polling uses Windows PeakWorkingSet64 and can miss the final high-water mark. The first 100-file samples may finish before a poll. No unsupported-host memory estimate is fabricated.
- Graph rendering is capped at 250 nodes. These results do not measure rendering 2,000 nodes or native WebView2 interaction.
- Desktop activity, native build and filesystem/cache contention were present. Treat this as a reproducible starting record, not a release performance guarantee or cross-machine comparison.

Next-version performance target: repeat on this machine/profile and investigate a warm-scan median more than 25% above this recorded baseline before accepting added semantic overhead. Preserve the 250-node display bound and publish semantic overhead separately. Gather three independent process launches per fixture and release-profile/native memory measurements before setting user-facing latency promises. See [stability gate](../STABILITY.md) for remaining release checks.
