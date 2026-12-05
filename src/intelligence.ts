import type { RepositoryGraph } from './types';
export function impactOf(graph: RepositoryGraph, file: string) {
  const reverse = new Map<string, Set<string>>();
  for (const edge of graph.dependencies)
    if (edge.target) {
      if (!reverse.has(edge.target)) reverse.set(edge.target, new Set());
      reverse.get(edge.target)!.add(edge.source);
    }
  const seen = new Set([file]);
  const queue = [file];
  for (let i = 0; i < queue.length; i++)
    for (const importer of reverse.get(queue[i]) ?? [])
      if (!seen.has(importer)) {
        seen.add(importer);
        queue.push(importer);
      }
  return {
    direct: [...(reverse.get(file) ?? [])].filter((id) => id !== file).sort(),
    transitive: queue.slice(1).sort(),
  };
}
