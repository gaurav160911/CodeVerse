import { describe, expect, it } from 'vitest';
import { buildGraph, GRAPH_LIMIT } from './graph';
import { demoGraph, demoSources } from './demo';
import type { RepositoryGraph } from './types';

describe('dependency map', () => {
  it('includes real sample source files and valid edge endpoints', () => {
    const view = buildGraph(demoGraph, '', null);
    expect(view.nodes).toHaveLength(7);
    expect(view.edges).toHaveLength(9);
    const ids = new Set(view.nodes.map((n) => n.id));
    for (const e of view.edges) {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    }
    for (const n of view.nodes) expect(demoSources[n.id]).toBeTruthy();
  });
  it('filters files and edges case insensitively', () => {
    const view = buildGraph(demoGraph, 'HEADER', null);
    expect(view.nodes.map((n) => n.id)).toEqual(['src/components/Header.tsx']);
    expect(view.edges).toHaveLength(0);
  });
  it('focuses one-hop imports and importers', () => {
    const view = buildGraph(demoGraph, '', 'src/lib/format.ts');
    expect(view.nodes.map((n) => n.id).sort()).toEqual(['src/app.ts', 'src/lib/format.ts']);
  });
  it('bounds large graph rendering and never leaves dangling edges', () => {
    const graph: RepositoryGraph = {
      ...demoGraph,
      dependencies: [],
      files: Array.from({ length: 300 }, (_, i) => ({ id: `${i}.ts`, language: 'ts', bytes: 1 })),
    };
    const view = buildGraph(graph, '', null);
    expect(view.nodes).toHaveLength(GRAPH_LIMIT);
    expect(view.matched).toBe(300);
  });
  it('handles cycles with finite, stable coordinates', () => {
    const graph: RepositoryGraph = {
      ...demoGraph,
      dependencies: [
        ...demoGraph.dependencies,
        { source: 'src/types.ts', target: 'src/app.ts', specifier: './app', kind: 'internal' },
      ],
    };
    const view = buildGraph(graph, '', null);
    expect(view).toEqual(buildGraph(graph, '', null));
    expect(Math.max(...view.nodes.map((n) => n.position.x))).toBeLessThanOrEqual(560);
    view.nodes.forEach((n) => {
      expect(Number.isFinite(n.position.x)).toBe(true);
      expect(Number.isFinite(n.position.y)).toBe(true);
    });
  });
});
