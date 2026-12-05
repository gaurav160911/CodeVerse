import { it, expect } from 'vitest';
import {
  semanticImpact,
  semanticReport,
  type SemanticReport,
  type SemanticRelation,
} from './semantic';
import { demoSemantic } from './demo-semantic';
import { demoGraph } from './demo';
const range = { file: 'a.ts', line: 1, column: 1, endLine: 1, endColumn: 2 };
it('distinguishes candidate/type paths, handles cycles and retains source evidence', () => {
  const report = {
    ...demoSemantic,
    symbols: ['a', 'b', 'c'].map((id) => ({
      id,
      name: id,
      kind: 'FunctionDeclaration',
      signature: '()',
      resolution: 'compiler-resolved' as const,
      ...range,
    })),
    relations: [
      {
        source: 'b',
        target: 'a',
        kind: 'call',
        resolution: 'compiler-resolved',
        reason: null,
        typeOnly: true,
        ...range,
      },
      {
        source: 'c',
        target: 'b',
        kind: 'call',
        resolution: 'candidate',
        reason: 'dispatch',
        typeOnly: false,
        ...range,
      },
      {
        source: 'a',
        target: 'c',
        kind: 'call',
        resolution: 'compiler-resolved',
        reason: null,
        typeOnly: false,
        ...range,
      },
    ],
  } as SemanticReport;
  expect(semanticImpact(report, 'a', false, true).total).toBe(0);
  expect(semanticImpact(report, 'a', true, false).total).toBe(1);
  const result = semanticImpact(report, 'a', true, true);
  expect(result.total).toBe(2);
  expect(result.trace('c').path.map((e) => e.source)).toEqual(['c', 'b']);
  expect(result.trace('c').truncated).toBe(false);
});
it('caps displayed impact and paths without losing complete totals', () => {
  const symbols = Array.from({ length: 301 }, (_, i) => ({
    id: String(i),
    name: String(i),
    kind: 'FunctionDeclaration',
    signature: '()',
    resolution: 'compiler-resolved' as const,
    ...range,
  }));
  const relations: SemanticRelation[] = symbols.slice(1).map((s, i) => ({
    source: s.id,
    target: String(i),
    kind: 'reference',
    resolution: 'compiler-resolved',
    reason: null,
    typeOnly: false,
    ...range,
  }));
  const result = semanticImpact({ ...demoSemantic, symbols, relations }, '0');
  expect(result.total).toBe(300);
  expect(result.rows).toHaveLength(250);
  expect(result.truncated).toBe(true);
  expect(result.trace('300').path).toHaveLength(40);
  expect(result.trace('300').truncated).toBe(true);
});
it('exports snapshot evidence without machine roots or raw source', () => {
  const run = {
    id: 'run',
    current: { ...demoGraph, root: 'C:/private/project' },
    report: demoSemantic,
    baselineReport: null,
    apiDiff: null,
    baselineCommit: null,
  };
  const json = semanticReport(run, 'json');
  expect(json).not.toContain('C:/private');
  expect(JSON.parse(json).current.engine.version).toBe('5.9.3');
  expect(semanticReport(run, 'md')).toContain('Coverage: incomplete');
});
