import { describe, expect, it } from 'vitest';
import { architectureView, svgArchitecture } from './architecture';
import { impactOf } from './intelligence';
import { demoGraph } from './demo';
import type { RepositoryGraph } from './types';
const options = { mode: 'files' as const, cyclesOnly: false, impact: false };
describe('architecture intelligence', () => {
  it('reverse impact traverses all importers and terminates in cycles', () => {
    const result = impactOf(demoGraph, 'src/types.ts');
    expect(result.direct).toEqual([
      'src/components/Header.tsx',
      'src/data/seed.ts',
      'src/lib/theme.ts',
      'src/services/projects.ts',
    ]);
    expect(result.transitive).toContain('src/app.ts');
    expect(result.transitive).not.toContain('src/types.ts');
    const cyclic = {
      ...demoGraph,
      dependencies: [
        ...demoGraph.dependencies,
        {
          source: 'src/types.ts',
          target: 'src/app.ts',
          specifier: './app',
          kind: 'internal' as const,
        },
      ],
    };
    expect(impactOf(cyclic, 'src/types.ts').transitive).not.toContain('src/types.ts');
  });
  it('clusters by directory and aggregates valid inter-directory edges', () => {
    const view = architectureView(demoGraph, '', null, null, { ...options, mode: 'clusters' });
    expect(view.nodes).toHaveLength(5);
    expect(
      view.nodes.some(
        (n) => n.data.cluster === 'src/lib' && String(n.data.subtitle).startsWith('2 files'),
      ),
    ).toBe(true);
    const ids = new Set(view.nodes.map((n) => n.id));
    view.edges.forEach((e) => {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    });
  });
  it('filters to exact cycle members and preserves cycle coloring', () => {
    const graph: RepositoryGraph = {
      ...demoGraph,
      cycles: [{ id: 'loop', files: ['src/app.ts', 'src/types.ts'] }],
      dependencies: [
        ...demoGraph.dependencies,
        { source: 'src/app.ts', target: 'src/types.ts', specifier: './types', kind: 'internal' },
        { source: 'src/types.ts', target: 'src/app.ts', specifier: './app', kind: 'internal' },
      ],
    };
    const view = architectureView(graph, '', null, null, { ...options, cyclesOnly: true });
    expect(view.nodes.map((n) => n.id).sort()).toEqual(['src/app.ts', 'src/types.ts']);
    expect(view.edges.every((e) => e.style?.stroke === '#edb07a')).toBe(true);
  });
  it('filters impact to the selected file and transitive importers', () => {
    const view = architectureView(demoGraph, '', null, 'src/lib/format.ts', {
      ...options,
      impact: true,
    });
    expect(view.nodes.map((n) => n.id).sort()).toEqual(['src/app.ts', 'src/lib/format.ts']);
  });
  it('shows actual parser-generated symbol candidates with valid endpoints', () => {
    const view = architectureView(demoGraph, '', null, null, { ...options, mode: 'symbols' });
    expect(view.nodes.length).toBeGreaterThan(0);
    expect(view.edges.length).toBeGreaterThan(0);
    const ids = new Set(view.nodes.map((n) => n.id));
    view.edges.forEach((e) => {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    });
    expect(view.edges.every((e) => e.style?.strokeDasharray)).toBe(true);
  });
  it('exports a self-contained SVG and escapes repository strings', () => {
    const view = architectureView(demoGraph, '', null, null, options);
    view.nodes[0].data.title = '<script>alert("x")</script>';
    const svg = svgArchitecture(view.nodes, view.edges, 'bad <img onerror="x">', 999);
    const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(xml.querySelector('script')).toBeNull();
    expect(xml.querySelector('img')).toBeNull();
    expect(xml.querySelectorAll('rect')).toHaveLength(8);
    expect(svg).toContain('7 of 999');
    expect(svg).not.toContain('foreignObject');
  });
});
