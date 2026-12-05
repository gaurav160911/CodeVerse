import data from './demo-semantic.json';
import { demoGraph, demoSources } from './demo';
import { client } from './client';
import type { RepositoryClient } from './types';
import type { SemanticReport } from './semantic';
export const demoSemantic = data as SemanticReport;
export const demoSemanticClient: RepositoryClient = {
  isDesktop: false,
  open: async () => null,
  rescan: async () => demoGraph,
  preview: async () => '',
  runSemantics: async () => ({
    id: 'bundled-semantics',
    current: demoGraph,
    report: demoSemantic,
    baselineReport: null,
    apiDiff: null,
    baselineCommit: null,
  }),
  semanticSource: async (id, side, file) => {
    if (id !== 'bundled-semantics' || side !== 'current' || demoSources[file] === undefined)
      throw Error('Outside bundled semantic manifest');
    return {
      content: demoSources[file],
      contentHash: demoGraph.files.find((f) => f.id === file)?.contentHash ?? '',
      changedSinceScan: false,
    };
  },
  saveSemanticReport: client.saveSemanticReport,
};
