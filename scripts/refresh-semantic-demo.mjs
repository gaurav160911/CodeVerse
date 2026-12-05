import { spawnSync, execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
execFileSync(
  'cargo',
  ['build', '--locked', '-p', 'codeverse-core', '--bin', 'codeverse-semantic'],
  { cwd: root, stdio: 'inherit' },
);
const result = spawnSync(
  `${root}/target/debug/codeverse-semantic${process.platform === 'win32' ? '.exe' : ''}`,
  ['examples/constellation'],
  { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
);
if (![0, 2].includes(result.status)) throw Error(result.stderr);
const report = JSON.parse(result.stdout);
if (!report.symbols) throw Error(result.stdout);
await writeFile(
  new URL('../src/demo-semantic.json', import.meta.url),
  JSON.stringify(report, null, 2) + '\n',
);
