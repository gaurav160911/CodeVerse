const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../semantic-runtime');
test('project references and multiple compiler contexts remain incomplete', () => {
  const r = analyze(
    { 'a.ts': 'export const a=1;', 'nested/b.ts': 'export const b=2;' },
    { 'tsconfig.json': '{"references":[{"path":"./nested"}]}', 'nested/tsconfig.json': '{}' },
  );
  assert.equal(r.status, 'incomplete');
  assert.ok(r.diagnostics.some((d) => d.code === 90001));
  assert.ok(r.diagnostics.some((d) => d.code === 90002));
});
test('anonymous default declarations bind through a default import', () => {
  const r = analyze({
    'a.ts': 'export default function(x:number){return x;}',
    'b.ts': "import fn from './a'; export const result=fn(1);",
  });
  const symbol = r.symbols.find((s) => s.name === 'default');
  assert.ok(symbol);
  assert.ok(r.relations.some((e) => e.kind === 'call' && e.target === symbol.id));
});
function analyze(files, configs = {}) {
  const result = spawnSync(
    path.join(root, process.platform === 'win32' ? 'node.exe' : 'node'),
    [
      '--permission',
      `--allow-fs-read=${root}`,
      '--max-old-space-size=256',
      path.join(root, 'worker.cjs'),
    ],
    {
      input: JSON.stringify({
        schemaVersion: 1,
        snapshotId: 'fixture',
        files: Object.entries(files).map(([id, content]) => ({ id, content })),
        configs,
      }),
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: '' },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
test('compiler follows aliases and re-exports to declarations, with distinct local scopes', () => {
  const r = analyze(
    {
      'src/a.ts': 'export function same(x:number){return x;}',
      'src/barrel.ts': "export {same as rename} from './a';",
      'src/b.ts':
        "import {rename} from '@/barrel'; export function run(){function same(){return 0;} same(); return rename(1);}",
    },
    {
      'tsconfig.json': JSON.stringify({
        compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } },
      }),
    },
  );
  assert.equal(
    r.status,
    'complete',
    JSON.stringify({
      diagnostics: r.diagnostics,
      unresolved: r.relations.filter((e) => e.resolution === 'unresolved'),
    }),
  );
  const functions = r.symbols.filter((s) => s.name === 'same');
  assert.equal(functions.length, 2);
  assert.notEqual(functions[0].id, functions[1].id);
  const a = functions.find((s) => s.file === 'src/a.ts');
  assert.ok(
    r.relations.some(
      (e) =>
        e.file === 'src/b.ts' &&
        e.kind === 'call' &&
        e.target === a.id &&
        e.resolution === 'compiler-resolved',
    ),
  );
  assert.ok(
    r.exports.some(
      (e) => e.exportFile === 'src/barrel.ts' && e.name === 'rename' && e.target === a.id,
    ),
  );
});
test('overloads, arrow calls and construction retain compiler source ranges', () => {
  const r = analyze({
    'a.ts':
      'export function f(x:string):string; export function f(x:number):number; export function f(x:any){return x;} export const arrow=(x:number)=>x; export class Box {} export const use=()=>{f(1);arrow(2);return new Box();};',
  });
  assert.equal(r.status, 'complete');
  for (const name of ['arrow', 'Box']) {
    const s = r.symbols.find((s) => s.name === name);
    assert.ok(r.relations.some((e) => e.target === s.id && ['call', 'construct'].includes(e.kind)));
  }
  assert.ok(r.relations.every((e) => e.line >= 1 && e.column >= 1));
});
test('type-only references and uncertain dispatch are labeled separately', () => {
  const r = analyze({
    'types.ts': 'export interface API {run():number;}',
    'use.ts': "import type {API} from './types'; export function run(x:API){return x.run();}",
  });
  assert.ok(r.relations.some((e) => e.typeOnly && e.kind === 'reference'));
  assert.ok(
    r.relations.some(
      (e) => e.kind === 'call' && e.resolution === 'candidate' && e.reason.includes('Dispatch'),
    ),
  );
});
test('literal require and dynamic imports resolve; computed and shadowed imports remain unresolved', () => {
  const r = analyze({
    'a.ts': 'export const a=1;',
    'b.ts':
      "declare const require:any; require('./a'); import('./a'); const name='a'; import(name);",
  });
  assert.ok(
    r.modules.some(
      (m) => m.syntax === 'require' && m.target === null && m.reason.includes('shadowed'),
    ),
  );
  assert.ok(r.modules.some((m) => m.syntax === 'dynamic-import' && m.target === 'a.ts'));
  assert.ok(
    r.modules.some((m) => m.specifier === null && m.reason === 'Computed module expression'),
  );
  assert.equal(r.status, 'incomplete');
  const common = analyze({ 'a.ts': 'export const a=1;', 'b.js': "const a=require('./a');" });
  assert.ok(
    common.modules.some((m) => m.syntax === 'require' && m.target === 'a.ts'),
    JSON.stringify(common.modules),
  );
});
test('config inheritance is virtual; malformed code and unavailable packages are incomplete', () => {
  const r = analyze(
    { 'src/a.ts': 'export const a=1;', 'src/b.ts': "import {a} from '@/a'; export const b=a;" },
    {
      'config/base.json': '{"compilerOptions":{"baseUrl":"..","paths":{"@/*":["src/*"]}}}',
      'tsconfig.json':
        '{"extends":"./config/base.json","compilerOptions":{"plugins":[{"name":"./do-not-execute.cjs"}]}}',
    },
  );
  assert.equal(r.status, 'complete');
  assert.ok(r.modules.some((m) => m.target === 'src/a.ts'));
  const bad = analyze({ 'a.ts': "import {x} from 'not-installed'; export function (" });
  assert.equal(bad.status, 'incomplete');
  assert.ok(bad.diagnostics.length);
});
test('public signatures detect member changes and output is deterministic', () => {
  const files = {
    'a.ts': 'export interface Shape {readonly x:number;} export const fn=(x:number)=>x;',
  };
  const a = analyze(files),
    b = analyze(files);
  assert.deepEqual(a, b);
  const c = analyze({
    'a.ts': 'export interface Shape {readonly x:string;} export const fn=(x:number)=>x;',
  });
  assert.notEqual(
    a.exports.find((e) => e.name === 'Shape').signature,
    c.exports.find((e) => e.name === 'Shape').signature,
  );
});
test('project source and plugin-looking text never execute; traversal is rejected', () => {
  const r = analyze({ 'a.ts': "throw new Error('MUST NOT EXECUTE'); export const safe=1;" });
  assert.ok(r.symbols.some((s) => s.name === 'safe'));
  assert.equal(r.status, 'incomplete');
  const invalid = spawnSync(
    path.join(root, process.platform === 'win32' ? 'node.exe' : 'node'),
    [path.join(root, 'worker.cjs')],
    {
      input: JSON.stringify({
        schemaVersion: 1,
        snapshotId: 'x',
        files: [{ id: '../outside.ts', content: '' }],
      }),
      encoding: 'utf8',
    },
  );
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /Invalid source manifest/);
});
