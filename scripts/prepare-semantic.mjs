import { chmod, copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'semantic-runtime');
const compiler = path.join(root, 'node_modules/typescript');
const version = JSON.parse(await readFile(path.join(compiler, 'package.json'), 'utf8')).version;
if (version !== '5.9.3') throw Error('Semantic worker requires TypeScript 5.9.3');
if (process.versions.node !== '25.8.1')
  throw Error(
    'Semantic runtime preparation requires pinned Node 25.8.1; file analysis remains available',
  );
await mkdir(path.join(output, 'lib'), { recursive: true });
const libraries = (await readdir(path.join(compiler, 'lib')))
  .filter((name) => /^lib[\w.]*\.d\.ts$/.test(name))
  .sort();
for (const name of libraries)
  await copyFile(path.join(compiler, 'lib', name), path.join(output, 'lib', name));
await copyFile(path.join(compiler, 'lib/typescript.js'), path.join(output, 'typescript.cjs'));
await copyFile(path.join(compiler, 'LICENSE.txt'), path.join(output, 'TYPESCRIPT-LICENSE.txt'));
await copyFile(path.join(root, 'semantic/worker.cjs'), path.join(output, 'worker.cjs'));
const runtime = process.platform === 'win32' ? 'node.exe' : 'node';
await copyFile(process.execPath, path.join(output, runtime));
if (process.platform !== 'win32') await chmod(path.join(output, runtime), 0o755);
await copyFile(
  path.join(root, 'semantic/NODE-LICENSE-v25.8.1.txt'),
  path.join(output, 'NODE-LICENSE.txt'),
);
const hashes = {};
for (const file of [
  runtime,
  'typescript.cjs',
  'worker.cjs',
  'NODE-LICENSE.txt',
  'TYPESCRIPT-LICENSE.txt',
  ...libraries.map((file) => 'lib/' + file),
])
  hashes[file] = createHash('sha256')
    .update(await readFile(path.join(output, file)))
    .digest('hex');
await writeFile(
  path.join(output, 'runtime.json'),
  JSON.stringify(
    {
      schemaVersion: 2,
      node: process.versions.node,
      typescript: version,
      platform: process.platform,
      architecture: process.arch,
      runtime,
      hashes,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  `Prepared offline semantic runtime: TypeScript ${version}, Node ${process.versions.node}`,
);
