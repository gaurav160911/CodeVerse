import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { buildGraph, GRAPH_LIMIT } from './graph';
import { impactOf } from './intelligence';
import type { RepositoryGraph } from './types';
export type GraphMode = 'files' | 'clusters' | 'symbols';
export interface ViewOptions {
  mode: GraphMode;
  cyclesOnly: boolean;
  impact: boolean;
}
const directory = (file: string) =>
  file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.';

export function architectureView(
  graph: RepositoryGraph,
  query: string,
  focus: string | null,
  selected: string | null,
  options: ViewOptions,
): { nodes: Node[]; edges: Edge[]; matched: number } {
  const cyclic = new Set(graph.cycles.flatMap((c) => c.files));
  const impacted = new Set(
    selected && options.impact ? [selected, ...impactOf(graph, selected).transitive] : [],
  );
  const allowed = graph.files.filter(
    (f) =>
      (!options.cyclesOnly || cyclic.has(f.id)) &&
      (!options.impact || !selected || impacted.has(f.id)),
  );
  const subset = { ...graph, files: allowed };
  if (options.mode === 'files') {
    const view = buildGraph(subset, query, focus);
    const cycleByFile = new Map(
      graph.cycles.flatMap((c) => c.files.map((file) => [file, c.id] as const)),
    );
    return {
      ...view,
      nodes: view.nodes.map((n) => ({
        ...n,
        type: 'source',
        data: {
          ...n.data,
          fileId: n.id,
          subtitle: directory(n.id),
          title: n.id.split('/').pop(),
          cyclic: cyclic.has(n.id),
        },
      })),
      edges: view.edges.map((e) => {
        const cycle = cycleByFile.get(e.source);
        return cycle && cycle === cycleByFile.get(e.target)
          ? {
              ...e,
              style: { stroke: '#edb07a' },
              markerEnd: { type: MarkerType.ArrowClosed, color: '#edb07a' },
            }
          : e;
      }),
    };
  }
  if (options.mode === 'clusters') {
    const members = new Map<string, string[]>();
    for (const file of allowed.filter((f) => f.id.toLowerCase().includes(query.toLowerCase()))) {
      const group = directory(file.id);
      if (!members.has(group)) members.set(group, []);
      members.get(group)!.push(file.id);
    }
    const groups = [...members.keys()].sort();
    const files = groups.map((id) => ({ id: `cluster:${id}`, language: 'cluster', bytes: 0 }));
    const unique = new Map<
      string,
      { source: string; target: string; specifier: string; kind: 'internal'; count: number }
    >();
    const matchingIds = new Set([...members.values()].flat());
    for (const edge of graph.dependencies)
      if (edge.target && matchingIds.has(edge.source) && matchingIds.has(edge.target)) {
        const from = directory(edge.source),
          to = directory(edge.target);
        if (from === to || !members.has(from) || !members.has(to)) continue;
        const key = JSON.stringify([from, to]);
        const previous = unique.get(key);
        if (previous) previous.count++;
        else
          unique.set(key, {
            source: `cluster:${from}`,
            target: `cluster:${to}`,
            specifier: key,
            kind: 'internal',
            count: 1,
          });
      }
    const dependencies = [...unique.values()];
    const view = buildGraph({ ...graph, files, dependencies }, '', null);
    const counts = new Map(dependencies.map((d) => [`${d.source}:${d.target}`, d.count]));
    return {
      ...view,
      nodes: view.nodes.map((n) => {
        const group = n.id.slice(8);
        return {
          ...n,
          type: 'source',
          data: {
            cluster: group,
            title: group === '.' ? 'Repository root' : group.split('/').pop(),
            label: group,
            subtitle: `${members.get(group)!.length} files — click to explore`,
            cyclic: members.get(group)!.some((f) => cyclic.has(f)),
          },
        };
      }),
      edges: view.edges.map((e) => ({
        ...e,
        label: String(counts.get(`${e.source}:${e.target}`)),
      })),
    };
  }
  const allowedIds = new Set(allowed.map((f) => f.id));
  const symbols = graph.symbols.filter(
    (s) =>
      allowedIds.has(s.file) && (s.name + ' ' + s.file).toLowerCase().includes(query.toLowerCase()),
  );
  const focusIds = focus ? new Set(symbols.filter((s) => s.file === focus).map((s) => s.id)) : null;
  if (focusIds) {
    const seeds = new Set(focusIds);
    for (const relation of graph.symbolRelations)
      if (seeds.has(relation.source) || seeds.has(relation.target)) {
        focusIds.add(relation.source);
        focusIds.add(relation.target);
      }
  }
  const visible = symbols.filter((s) => !focusIds || focusIds.has(s.id));
  const files = visible.map((s) => ({ id: s.id, language: s.kind, bytes: 0 }));
  const dependencies = graph.symbolRelations.map((r) => ({
    source: r.source,
    target: r.target,
    specifier: r.kind,
    kind: 'internal' as const,
  }));
  const view = buildGraph({ ...graph, files, dependencies }, '', null);
  const byId = new Map(symbols.map((s) => [s.id, s]));
  return {
    ...view,
    nodes: view.nodes.map((n) => {
      const s = byId.get(n.id)!;
      return {
        ...n,
        type: 'source',
        data: {
          fileId: s.file,
          title: s.name,
          label: s.name,
          subtitle: `${s.kind} · ${s.file}:${s.line}`,
          line: s.line,
        },
      };
    }),
    edges: view.edges.map((e) => ({
      ...e,
      style: { strokeDasharray: '5 4' },
      label: dependencies.find((d) => d.source === e.source && d.target === e.target)?.specifier,
    })),
  };
}

export function svgArchitecture(nodes: Node[], edges: Edge[], title: string, matched: number) {
  const escape = (value: unknown) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!,
    );
  const minX = Math.min(0, ...nodes.map((n) => n.position.x)) - 40,
    minY = Math.min(0, ...nodes.map((n) => n.position.y)) - 90;
  const width = Math.max(600, ...nodes.map((n) => n.position.x + 265)) - minX,
    height = Math.max(250, ...nodes.map((n) => n.position.y + 110)) - minY;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const paths = edges
    .map((e) => {
      const a = byId.get(e.source),
        b = byId.get(e.target);
      if (!a || !b) return '';
      const x = a.position.x + 225,
        y = a.position.y + 33,
        tx = b.position.x,
        ty = b.position.y + 33;
      const label = e.label
        ? `<text x="${(x + tx) / 2}" y="${(y + ty) / 2 - 7}" text-anchor="middle" fill="#b8cbea" font-size="9">${escape(e.label)}</text>`
        : '';
      return `<path d="M${x},${y} C${x + 60},${y} ${tx - 60},${ty} ${tx},${ty}" fill="none" stroke="${escape(e.style?.stroke ?? '#7794c4')}" stroke-dasharray="${escape(e.style?.strokeDasharray ?? 'none')}" stroke-width="1.6" marker-end="url(#arrow)"/>${label}`;
    })
    .join('');
  const shapes = nodes
    .map(
      (n) =>
        `<g transform="translate(${n.position.x},${n.position.y})"><title>${escape(n.data.label)}</title><rect width="225" height="66" rx="9" fill="#1b2a40" stroke="${n.data.cyclic ? '#edb07a' : '#7995c7'}"/><text x="12" y="26" fill="#e1eaff" font-size="12">${escape(String(n.data.title ?? n.data.label).slice(0, 29))}</text><text x="12" y="47" fill="#a6b8d4" font-size="9">${escape(String(n.data.subtitle ?? '').slice(0, 37))}</text></g>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escape(title)}"><title>${escape(title)}</title><desc>CodeVerse visible architecture: ${nodes.length} of ${matched} matching nodes. Symbol relationships, when present, are syntactic candidates.</desc><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10Z" fill="#7794c4"/></marker></defs><rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#0c1421"/><text x="${minX + 25}" y="${minY + 34}" fill="#c8d9ff" font-family="sans-serif" font-size="18">${escape(title)}</text><g font-family="sans-serif">${paths}${shapes}</g></svg>`;
}
