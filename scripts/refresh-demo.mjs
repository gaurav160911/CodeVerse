import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const graph = JSON.parse(
  execFileSync(
    'cargo',
    [
      'run',
      '-p',
      'codeverse-core',
      '--bin',
      'codeverse-analyze',
      '--locked',
      '--',
      'examples/constellation',
    ],
    { encoding: 'utf8' },
  ),
);
graph.root = 'bundled-example';
writeFileSync(
  new URL('../src/demo-analysis.json', import.meta.url),
  JSON.stringify(graph, null, 2) + '\n',
);
