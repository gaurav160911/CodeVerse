import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const arguments_ = process.argv.slice(2);
const source = arguments_[1];
if (
  arguments_.length &&
  (arguments_.length !== 2 || arguments_[0] !== '--source' || !/^[0-9a-f]{40}$/.test(source))
) {
  throw new Error('Use --source FULL_GIT_SHA to require a clean build from that revision');
}
const version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const bundle = path.join(root, 'target', 'release', 'bundle');
const manifest = JSON.parse(await readFile(path.join(bundle, 'assets.json'), 'utf8'));
if (
  manifest.schemaVersion !== 1 ||
  manifest.version !== version ||
  manifest.platform !== 'windows-x64' ||
  manifest.signed !== false ||
  manifest.node !== '25.8.1' ||
  !Array.isArray(manifest.assets) ||
  manifest.assets.length !== 2
) {
  throw new Error('Expected two Windows x64 candidate assets for ' + version);
}
if (source && (manifest.commit !== source || manifest.workingTreeDirty !== false)) {
  throw new Error('Windows candidate was not built from the expected clean source');
}
const formats = new Map([
  [`nsis/CodeVerse_${version}_x64-setup.exe`, '4d5a'],
  [`msi/CodeVerse_${version}_x64_en-US.msi`, 'd0cf11e0a1b11ae1'],
]);
const lines = [];
for (const item of manifest.assets) {
  const magic = formats.get(item.file);
  if (!magic || !/^[0-9a-f]{64}$/.test(item.sha256)) {
    throw new Error('Unexpected or duplicate candidate asset');
  }
  formats.delete(item.file);
  const file = path.join(bundle, item.file);
  const header = Buffer.alloc(magic.length / 2);
  const handle = await open(file, 'r');
  try {
    await handle.read(header);
  } finally {
    await handle.close();
  }
  const info = await stat(file);
  if (!info.isFile() || info.size !== item.bytes || header.toString('hex') !== magic) {
    throw new Error('Installer format or size mismatch for ' + item.file);
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== item.sha256) throw new Error('SHA-256 mismatch for ' + item.file);
  lines.push(item.sha256 + '  ' + item.file);
  console.log(item.file + '  ' + info.size + ' bytes  ' + item.sha256);
}
const checksums = (await readFile(path.join(bundle, 'SHA256SUMS.txt'), 'utf8'))
  .trim()
  .split(/\r?\n/);
if (checksums.length !== lines.length || !lines.every((line) => checksums.includes(line))) {
  throw new Error('SHA256SUMS.txt differs from the candidate asset manifest');
}
