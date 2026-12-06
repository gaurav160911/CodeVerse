import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('The Windows release recipe currently targets Windows x64.');
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const node = process.execPath;
const tauri = path.resolve('node_modules/@tauri-apps/cli/tauri.js');
const flag = process.argv[2];
if (
  process.argv.length > 3 ||
  (flag && !['--exe-only', '--msi-only', '--portable-preflight'].includes(flag))
)
  throw new Error('Use --exe-only, --msi-only, or --portable-preflight for a restricted build.');
const portable = flag === '--portable-preflight';
const formats = [
  ['nsis', '.exe'],
  ['msi', '.msi'],
].filter(([format]) =>
  flag === '--exe-only' ? format === 'nsis' : flag === '--msi-only' ? format === 'msi' : true,
);

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Package command failed: ' + args.join(' '));
}

run(node, ['scripts/verify-versions.mjs']);
run(node, ['scripts/prepare-semantic.mjs']);
const configs = [
  '--config',
  'src-tauri/semantic.conf.json',
  '--config',
  'src-tauri/release.windows.conf.json',
];
const bundle = portable
  ? ['--no-bundle']
  : ['--bundles', formats.map(([format]) => format).join(',')];
run(node, [tauri, 'build', '--ci', '--no-sign', ...bundle, ...configs, '--', '--locked']);

if (!portable) {
  const directory = path.resolve('target/release/bundle');
  const version = JSON.parse(await readFile('package.json', 'utf8')).version;
  function git(...args) {
    const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true });
    return result.status === 0 ? result.stdout.trim() : null;
  }
  const status = git('status', '--porcelain');
  const assets = [];
  for (const [format, extension] of formats) {
    const folder = path.join(directory, format);
    const files = (await readdir(folder)).filter(
      (name) => name.includes('_' + version + '_') && name.endsWith(extension),
    );
    if (files.length !== 1) throw new Error('Expected one ' + format + ' installer for ' + version);
    const name = path.join(folder, files[0]);
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(name)) hash.update(bytes);
    assets.push({
      file: format + '/' + files[0],
      sha256: hash.digest('hex'),
      bytes: (await stat(name)).size,
    });
  }
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, 'SHA256SUMS.txt'),
    assets.map(({ file, sha256 }) => sha256 + '  ' + file).join('\n') + '\n',
  );
  await writeFile(
    path.join(directory, 'assets.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        version,
        platform: 'windows-x64',
        signed: false,
        node: process.versions.node,
        commit: git('rev-parse', 'HEAD'),
        workingTreeDirty: status === null ? null : Boolean(status),
        assets,
      },
      null,
      2,
    ) + '\n',
  );
}
