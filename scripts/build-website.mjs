import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'target', 'genesis-site');
const assets = path.join(output, 'assets');
await mkdir(assets, { recursive: true });
for (const file of ['index.html', 'styles.css']) {
  await copyFile(path.join(root, 'website', file), path.join(output, file));
}
await copyFile(path.join(root, 'app-icon.svg'), path.join(assets, 'codeverse.svg'));
await copyFile(
  path.join(root, 'docs', 'media', '12-committed-audit-evidence.webp'),
  path.join(assets, 'studio-audit.webp'),
);
const build = spawnSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build',
    '--base',
    './',
    '--outDir',
    path.join(output, 'demo'),
    '--emptyOutDir',
  ],
  { cwd: root, stdio: 'inherit' },
);
if (build.error) throw build.error;
if (build.status !== 0) throw new Error('Browser demo build failed');
const demo = await readFile(path.join(output, 'demo', 'index.html'), 'utf8');
if (!demo.includes('./assets/')) throw new Error('The built demo requires portable asset URLs');
console.log('Static website and browser demo prepared in target/genesis-site.');
