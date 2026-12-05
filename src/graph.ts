import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { RepositoryGraph } from './types';

export const GRAPH_LIMIT = 250;

/** Stable bounded layout. Cyclic/unranked files share the final column. */
export function buildGraph(graph: RepositoryGraph, query: string, focus: string | null) {
  const neighbors = new Set(focus ? [focus] : []);
  for (const edge of graph.dependencies) {
    if (edge.target && (edge.source === focus || edge.target === focus)) {
      neighbors.add(edge.source);
      neighbors.add(edge.target);
    }
  }
  const matches = graph.files.filter(
    (f) => f.id.toLowerCase().includes(query.toLowerCase()) && (!focus || neighbors.has(f.id)),
  );
  const visible = matches.slice(0, GRAPH_LIMIT);
  const ids = new Set(visible.map((f) => f.id));
  const internal = graph.dependencies.filter(
    (e) => e.target && ids.has(e.source) && ids.has(e.target),
  );
  const incoming = new Map(visible.map((f) => [f.id, 0]));
  for (const edge of internal) incoming.set(edge.target!, incoming.get(edge.target!)! + 1);
  const ranks = new Map<string, number>();
  const queue = visible.filter((f) => incoming.get(f.id) === 0).map((f) => f.id);
  queue.forEach((id) => ranks.set(id, 0));
  for (let i = 0; i < queue.length; i++) {
    const source = queue[i];
    for (const edge of internal.filter((e) => e.source === source)) {
      const target = edge.target!;
      ranks.set(target, Math.max(ranks.get(target) ?? 0, Math.min(5, ranks.get(source)! + 1)));
      incoming.set(target, incoming.get(target)! - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const rows = new Map<number, number>();
  const unrankedColumn = Math.min(6, Math.max(0, ...queue.map((id) => ranks.get(id) ?? 0)) + 1);
  const nodes: Node[] = visible.map((file) => {
    const rank = incoming.get(file.id)! > 0 ? unrankedColumn : (ranks.get(file.id) ?? 0);
    const row = rows.get(rank) ?? 0;
    rows.set(rank, row + 1);
    return {
      id: file.id,
      data: { label: file.id },
      position: { x: rank * 280, y: row * 115 },
      sourcePosition: 'right' as Node['sourcePosition'],
      targetPosition: 'left' as Node['targetPosition'],
      className: `file-node lang-${file.language}`,
      style: { width: 225 },
    };
  });
  const edges: Edge[] = internal.map((e, i) => ({
    id: `${i}:${e.source}:${e.target}`,
    source: e.source,
    target: e.target!,
    type: 'smoothstep',
    markerEnd: { type: MarkerType.ArrowClosed, color: '#5a739f' },
  }));
  return { nodes, edges, matched: matches.length };
}
