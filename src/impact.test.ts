import { describe, expect, it } from 'vitest';
import { analyzeImpact, impactReport } from './impact';
import type { Dependency, RepositoryGraph } from './types';
function edge(
  source: string,
  target: string,
  typeOnly: boolean | undefined = false,
  line = 1,
): Dependency {
  return {
    source,
    target,
    specifier: `./${target}`,
    kind: 'internal',
    typeOnly,
    evidence:
      typeOnly === undefined
        ? undefined
        : [{ line, column: 1, endLine: line, syntax: 'import', typeOnly }],
  };
}
function graph(dependencies: Dependency[], extra: string[] = []): RepositoryGraph {
  const ids = [
    ...new Set([
      ...extra,
      ...dependencies.flatMap((e) => [e.source, ...(e.target ? [e.target] : [])]),
    ]),
  ].sort();
  return {
    name: 'test-repo',
    root: 'C:\\private\\repo',
    snapshotId: 'snapshot',
    files: ids.map((id) => ({ id, bytes: 1, language: 'ts' })),
    dependencies,
    cycles: [],
    symbols: [],
    symbolRelations: [],
    warnings: [],
  };
}
describe('Impact Radar evidence', () => {
  it('traces a deterministic transitive chain and excludes the changed file', () => {
    const analysis = analyzeImpact(
      graph([edge('app.ts', 'service.ts', false, 8), edge('service.ts', 'core.ts', false, 3)]),
      ['core.ts'],
    );
    expect(analysis.rows.map((r) => r.file)).toEqual(['service.ts', 'app.ts']);
    expect(analysis.trace('app.ts').map((s) => [s.source, s.target, s.evidence?.line])).toEqual([
      ['app.ts', 'service.ts', 8],
      ['service.ts', 'core.ts', 3],
    ]);
    expect(analysis.rows[1]).toMatchObject({
      root: 'core.ts',
      distance: 2,
      evidenceKind: 'value-imports',
    });
  });
  it('prefers a known value route over a shorter explicit type-only route', () => {
    const analysis = analyzeImpact(
      graph([
        edge('app.ts', 'core.ts', true, 1),
        edge('app.ts', 'service.ts', false, 2),
        edge('service.ts', 'core.ts', false, 3),
      ]),
      ['core.ts'],
    );
    expect(analysis.rows.find((r) => r.file === 'app.ts')).toMatchObject({
      distance: 2,
      evidenceKind: 'value-imports',
    });
    expect(analysis.trace('app.ts')[0].evidence?.line).toBe(2);
  });
  it('can exclude explicit type-only edges and reports type-mediated evidence honestly', () => {
    const input = graph([edge('app.ts', 'types.ts', true), edge('spec.test.ts', 'app.ts')]);
    const all = analyzeImpact(input, ['types.ts']);
    expect(all.rows).toHaveLength(2);
    expect(all.rows.every((r) => r.evidenceKind === 'type-mediated')).toBe(true);
    expect(all.rows.find((r) => r.file === 'spec.test.ts')?.testCandidate).toBe(true);
    expect(analyzeImpact(input, ['types.ts'], false).rows).toHaveLength(0);
  });
  it('handles multiple seeds, cycles and invalid targets without including seeds twice', () => {
    const input = graph([
      edge('a.ts', 'b.ts'),
      edge('b.ts', 'a.ts'),
      edge('app.ts', 'a.ts'),
      edge('app.ts', 'b.ts'),
    ]);
    input.dependencies.push(edge('ghost.ts', 'a.ts'));
    const analysis = analyzeImpact(input, ['b.ts', 'a.ts', 'a.ts', 'deleted.ts']);
    expect(analysis.roots).toEqual(['a.ts', 'b.ts']);
    expect(analysis.missingRoots).toEqual(['deleted.ts']);
    expect(analysis.rows).toHaveLength(1);
    expect(analysis.rows[0].root).toBe('a.ts');
    expect(analysis.trace('a.ts')).toEqual([]);
  });
  it('labels legacy metadata as unclassified and exposes scan coverage limits', () => {
    const legacy = edge('app.ts', 'core.ts');
    delete legacy.typeOnly;
    delete legacy.evidence;
    const input = graph([legacy]);
    input.warnings = ['private root C:\\private'];
    input.dependencies.push({
      source: 'app.ts',
      target: null,
      specifier: './missing',
      kind: 'unresolved',
    });
    const analysis = analyzeImpact(input, ['core.ts']);
    expect(analysis.rows[0].evidenceKind).toBe('unclassified');
    expect(analysis.coverage).toMatchObject({ unresolved: 1, warnings: 1, unclassifiedEdges: 1 });
    const exported = impactReport(input, analysis, 'json');
    expect(exported).not.toContain('private');
    expect(exported).not.toContain('private root');
  });
  it('uses a value-import occurrence when the same specifier also has type-only imports', () => {
    const mixed = edge('app.ts', 'core.ts', false, 7);
    mixed.evidence?.unshift({ line: 1, column: 1, endLine: 1, syntax: 'import', typeOnly: true });
    mixed.occurrences = 9;
    mixed.evidenceTruncated = true;
    const trace = analyzeImpact(graph([mixed]), ['core.ts']).trace('app.ts');
    expect(trace[0].evidence?.line).toBe(7);
    expect(trace[0].occurrences).toBe(9);
    expect(trace[0].evidenceTruncated).toBe(true);
  });
  it('exports bounded JSON with complete totals and escaped Markdown filenames', () => {
    const input = graph([edge('app.ts', 'core.ts'), edge('other.ts', 'core.ts')]);
    const analysis = analyzeImpact(input, ['core.ts']);
    const data = JSON.parse(impactReport(input, analysis, 'json', 1));
    expect(data.totals.affected).toBe(2);
    expect(data.exportedRows).toBe(1);
    expect(data.truncated).toBe(true);
    expect(data).not.toHaveProperty('root');
    expect(data.files[0].trace).toHaveLength(1);
    input.name = '<script>[bad](https://example.test)';
    const md = impactReport(input, analysis, 'md');
    expect(md).not.toContain('<script>');
    expect(md).toContain('\\[bad\\]');
  });
  it('keeps long paths iterative and marks trace export truncation', () => {
    const deps = Array.from({ length: 80 }, (_, i) => edge(`f${i}.ts`, `f${i + 1}.ts`));
    const input = graph(deps);
    const analysis = analyzeImpact(input, ['f80.ts']);
    expect(analysis.trace('f0.ts')).toHaveLength(80);
    const exported = JSON.parse(impactReport(input, analysis, 'json'));
    const row = exported.files.find((r: { file: string }) => r.file === 'f0.ts');
    expect(row.trace).toHaveLength(40);
    expect(row.traceTruncated).toBe(true);
  });
});
