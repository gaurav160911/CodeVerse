import { readFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');
const json = async (file) => JSON.parse(await read(file));
const version = (await json('package.json')).version;
const lock = await json('package-lock.json');
const cargo = (await read('Cargo.lock')).replaceAll('\r\n', '\n');
const rust = async (file) => (await read(file)).match(/^version = "([^"]+)"/m)?.[1];
const versions = [
  lock.version,
  lock.packages[''].version,
  (await json('src-tauri/tauri.conf.json')).version,
  await rust('src-tauri/Cargo.toml'),
  await rust('crates/codeverse-core/Cargo.toml'),
  ...['codeverse', 'codeverse-core'].map(
    (name) => cargo.match(new RegExp('name = "' + name + '"\nversion = "([^"]+)"'))?.[1],
  ),
];
if (!versions.every((value) => value === version))
  throw new Error('CodeVerse release versions do not match');
console.log('CodeVerse version ' + version);
