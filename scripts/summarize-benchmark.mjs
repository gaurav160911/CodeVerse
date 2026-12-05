import { readFile, writeFile } from 'node:fs/promises';
const dir = new URL('../docs/benchmarks/', import.meta.url);
const scans = JSON.parse(await readFile(new URL('results.json', dir), 'utf8'));
const renders = JSON.parse(await readFile(new URL('render.json', dir), 'utf8'));
const stats = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return `${sorted[Math.floor(sorted.length / 2)].toFixed(1)} (${sorted[0].toFixed(1)}–${sorted.at(-1).toFixed(1)})`;
};
const rows = scans.samples.map((s) => {
  const r = renders.samples.filter(
    (r) => r.count === s.fixture.count && r.width === s.fixture.width,
  );
  return `| ${s.fixture.count} / ${s.fixture.width} | ${s.actual.files} | ${s.runs[0].ms.toFixed(1)} | ${stats(s.runs.slice(1).map((r) => r.ms))} | ${s.rescanMs.toFixed(1)} | ${s.cancelLatencyMs.toFixed(2)} | ${stats(s.impact.traversalAndAllPathsMs)} | ${stats(r.map((r) => r.renderMs))} | ${stats(r.map((r) => r.selectionMs))} | ${s.peakWorkingSetBytes === null ? 'unavailable' : (s.peakWorkingSetBytes / 1048576).toFixed(1)} | ${s.actual.warnings.length} |`;
});
await writeFile(
  new URL('README.md', dir),
  `# Measured stability baseline

Measured ${scans.measuredAt} on ${scans.environment.cpu}, ${scans.environment.logicalCpus} logical CPUs, ${(scans.environment.totalMemoryBytes / 1073741824).toFixed(1)} GiB RAM, ${scans.environment.os} ${scans.environment.release} ${scans.environment.architecture}. ${scans.environment.rust}; Node ${scans.environment.node}. Rust **debug** profile. Chromium ${renders.browser}, development frontend. Base source commit: ${scans.environment.sourceCommit}, with the benchmark and stability changes in this checkpoint.

Reproduce with npm run benchmark, then npm run benchmark:render. Raw results stay in tests/artifacts/benchmarks; copy results.json and render.json here before running node scripts/summarize-benchmark.mjs to refresh this record. The generator creates disposable temporary source trees and removes only those trees through tempfile. It uses no downloaded project tools. Fixture generator version 1, seed 0 (deterministic modular arithmetic, no random number generator). Width is outgoing internal imports/file; each graph has a ring cycle, an unresolved relative import every 97 files, and an ignored source. The 2,001-file cases exercise partial coverage.

All timings are milliseconds. Repeated metrics show **median (min–max)**: three warm scans and three renders/selections, five impact traversals including every path. First scan and edited rescan are single observations. Selection uses a DOM click and two animation frames; it excludes physical pointer movement. Rendering starts after graph JSON is loaded and ends when the expected bounded node count and viewport transform exist; it is not a GPU completion measurement.

| Files / width | Analyzed | First | Warm | Edited rescan | Cancel latency | Impact + paths | Render | Select | Peak MiB lower bound | Warnings |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

${scans.limitations.map((s) => `- ${s}`).join('\n')}
- Warm scans still read and parse every file. Temp-file creation precedes the first measurement and warms the OS cache.
- One process per size/shape; four scan observations, one edited rescan, one cooperative cancellation. First callback cancellation measures an early checkpoint, not the worst parser/filesystem delay.
- Memory polling uses Windows PeakWorkingSet64 and can miss the final high-water mark. The first 100-file samples may finish before a poll. No unsupported-host memory estimate is fabricated.
- Graph rendering is capped at 250 nodes. These results do not measure rendering 2,000 nodes or native WebView2 interaction.
- Desktop activity, native build and filesystem/cache contention were present. Treat this as a reproducible starting record, not a release performance guarantee or cross-machine comparison.

Next-version performance target: repeat on this machine/profile and investigate a warm-scan median more than 25% above this recorded baseline before accepting added semantic overhead. Preserve the 250-node display bound and publish semantic overhead separately. Gather three independent process launches per fixture and release-profile/native memory measurements before setting user-facing latency promises. See [stability gate](../STABILITY.md) for remaining release checks.
`,
);
