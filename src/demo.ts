import type { RepositoryGraph } from './types';
import data from './demo-analysis.json';
const raw = import.meta.glob('../examples/constellation/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
export const demoSources = Object.fromEntries(
  Object.entries(raw).map(([path, source]) => [
    path.replace('../examples/constellation/', ''),
    source,
  ]),
);
export const demoGraph: RepositoryGraph = { ...data, root: 'bundled-example' } as RepositoryGraph;
