import { spawn, execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Run only our built example, with fixed arguments and disposable synthetic input.
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'tests/artifacts/benchmarks');
await mkdir(output, { recursive: true });
execFileSync('cargo', ['build', '--locked', '-p', 'codeverse-core', '--example', 'benchmark'], {
  cwd: root,
  stdio: 'inherit',
});
const binary = path.join(
  root,
  `target/debug/examples/benchmark${os.platform() === 'win32' ? '.exe' : ''}`,
);
const js = ts.transpileModule(await readFile(path.join(root, 'src/impact.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
await writeFile(path.join(output, 'impact.mjs'), js);
const { analyzeImpact } = await import(
  new URL('../tests/artifacts/benchmarks/impact.mjs', import.meta.url)
);
const samples = [];
for (const count of [100, 500, 1000, 2000, 2001]) {
  for (const width of [1, 8]) {
    const child = spawn(binary, [String(count), String(width)], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const chunks = [];
    child.stdout.on('data', (data) => chunks.push(data));
    // Windows reports the OS-maintained peak working set, polled before exit.
    // Null on unsupported hosts; this is a lower bound if the last peak is missed.
    let peakWorkingSetBytes = null;
    let sampling = false;
    const timer =
      os.platform() === 'win32'
        ? setInterval(() => {
            if (sampling) return;
            sampling = true;
            const probe = spawn(
              'powershell.exe',
              [
                '-NoProfile',
                '-Command',
                `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).PeakWorkingSet64`,
              ],
              { windowsHide: true },
            );
            let value = '';
            probe.stdout.on('data', (data) => {
              value += data;
            });
            probe.on('error', () => {
              sampling = false;
            });
            probe.on('close', () => {
              const bytes = Number(value.trim());
              if (bytes > 0) peakWorkingSetBytes = Math.max(peakWorkingSetBytes ?? 0, bytes);
              sampling = false;
            });
          }, 250)
        : null;
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    if (timer) clearInterval(timer);
    if (code !== 0) throw new Error(`Benchmark exited ${code}`);
    const result = JSON.parse(Buffer.concat(chunks).toString());
    const graph = result.graph;
    const impactMs = [];
    let affected = 0;
    for (let run = 0; run < 5; run++) {
      const start = performance.now();
      const impact = analyzeImpact(graph, ['src/f0000.ts']);
      for (const row of impact.rows) impact.trace(row.file);
      affected = impact.rows.length;
      impactMs.push(performance.now() - start);
    }
    await writeFile(path.join(output, `${count}-${width}.json`), JSON.stringify(graph));
    delete result.graph;
    result.actual = {
      files: graph.files.length,
      dependencies: graph.dependencies.length,
      cycles: graph.cycles.length,
      unresolved: graph.dependencies.filter((e) => e.kind === 'unresolved').length,
      warnings: graph.warnings,
    };
    result.impact = { seeds: ['src/f0000.ts'], affected, traversalAndAllPathsMs: impactMs };
    result.peakWorkingSetBytes = peakWorkingSetBytes;
    samples.push(result);
    console.log(`${count} files, width ${width}: ${result.runs[0].ms.toFixed(1)} ms first scan`);
  }
}
const version = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', cwd: root }).trim();
await writeFile(
  path.join(output, 'results.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      measuredAt: new Date().toISOString(),
      environment: {
        os: os.type(),
        release: os.release(),
        architecture: os.arch(),
        cpu: os.cpus()[0]?.model,
        logicalCpus: os.cpus().length,
        totalMemoryBytes: os.totalmem(),
        node: process.version,
        rust: version('rustc', ['--version']),
        cargo: version('cargo', ['--version']),
        sourceCommit: version('git', ['rev-parse', 'HEAD']),
        profile: 'debug',
      },
      limitations: [
        'First scan is not an OS cold-cache measurement.',
        'Warm scans reuse the process and OS cache, with no application cache.',
        'Memory is a polled Windows process peak working set lower bound, not allocator size or native app memory; null means unavailable.',
        'Memory polling and other desktop activity can affect timings.',
        'Impact measurement includes materializing every evidence path, not rendering.',
        'Render/interaction timings are measured separately in Chromium, not WebView2.',
        'Cancellation is requested in the first parsing callback; latency excludes discovery.',
        'Synthetic dependency density is bounded to 1 or 8 outgoing internal imports per file.',
      ],
      samples,
    },
    null,
    2,
  ) + '\n',
);
