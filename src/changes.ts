import { analyzeImpact } from './impact';
import type { Dependency, RepositoryGraph, ReviewComparison } from './types';

export interface FileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted';
}
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const edgeKey = (edge: Dependency) =>
  JSON.stringify([edge.source, edge.specifier, edge.target, edge.kind, edge.typeOnly ?? null]);
const cycleKey = (cycle: { files: string[] }) => JSON.stringify([...cycle.files].sort(order));

export function architectureDiff(before: RepositoryGraph, after: RepositoryGraph) {
  const oldFiles = new Map(before.files.map((f) => [f.id, f]));
  const newFiles = new Map(after.files.map((f) => [f.id, f]));
  const files: FileChange[] = [];
  for (const path of new Set([...oldFiles.keys(), ...newFiles.keys()])) {
    const old = oldFiles.get(path),
      current = newFiles.get(path);
    if (!old) files.push({ path, status: 'added' });
    else if (!current) files.push({ path, status: 'deleted' });
    else if (
      (old.normalizedHash && current.normalizedHash
        ? old.normalizedHash !== current.normalizedHash
        : old.contentHash !== current.contentHash || old.bytes !== current.bytes) ||
      old.language !== current.language
    )
      files.push({ path, status: 'modified' });
  }
  files.sort((a, b) => order(a.path, b.path));
  const oldEdges = new Map(before.dependencies.map((e) => [edgeKey(e), e]));
  const newEdges = new Map(after.dependencies.map((e) => [edgeKey(e), e]));
  const added = [...newEdges]
    .filter(([key]) => !oldEdges.has(key))
    .sort(([a], [b]) => order(a, b))
    .map(([, edge]) => edge);
  const removed = [...oldEdges]
    .filter(([key]) => !newEdges.has(key))
    .sort(([a], [b]) => order(a, b))
    .map(([, edge]) => edge);
  const oldCycles = new Map(before.cycles.map((c) => [cycleKey(c), c]));
  const newCycles = new Map(after.cycles.map((c) => [cycleKey(c), c]));
  const addedCycles = [...newCycles]
    .filter(([key]) => !oldCycles.has(key))
    .sort(([a], [b]) => order(a, b))
    .map(([, cycle]) => cycle);
  const removedCycles = [...oldCycles]
    .filter(([key]) => !newCycles.has(key))
    .sort(([a], [b]) => order(a, b))
    .map(([, cycle]) => cycle);
  return {
    files,
    added,
    removed,
    addedCycles,
    removedCycles,
    unknownHashes: [...before.files, ...after.files].filter((f) => !f.contentHash).length,
    deletedImpact: analyzeImpact(
      before,
      files.filter((f) => f.status === 'deleted').map((f) => f.path),
    ),
    beforeImpact: analyzeImpact(
      before,
      [
        ...files.filter((f) => f.status !== 'added').map((f) => f.path),
        ...removed.map((e) => e.source),
      ].filter((id) => oldFiles.has(id)),
    ),
    afterImpact: analyzeImpact(
      after,
      [
        ...files.filter((f) => f.status !== 'deleted').map((f) => f.path),
        ...added.map((e) => e.source),
      ].filter((id) => newFiles.has(id)),
    ),
  };
}

const escape = (value: unknown) =>
  String(value)
    .replace(/[\r\n]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`|\[\]]/g, '\\$&');
export function changeReport(review: ReviewComparison, format: 'md' | 'json') {
  const diff = architectureDiff(review.baseline, review.current);
  const cap = 250;
  const evidence = (side: 'beforeImpact' | 'afterImpact' | 'deletedImpact') =>
    diff[side].rows.slice(0, cap).map((row) => ({
      ...row,
      trace: diff[side].trace(row.file).slice(0, 40),
      traceTruncated: row.distance > 40,
    }));
  const data = {
    schemaVersion: 1,
    report: 'CodeVerse Change Intelligence',
    repository: review.current.name,
    baseline: {
      commit: review.baselineCommit.commit,
      snapshotId: review.baseline.snapshotId ?? null,
    },
    current: {
      headAtReview: review.baselineCommit.head,
      snapshotId: review.current.snapshotId ?? null,
    },
    totals: {
      changedFiles: diff.files.length,
      gitChangedPaths: review.changes.length,
      addedDependencies: diff.added.length,
      removedDependencies: diff.removed.length,
      newCycleGroups: diff.addedCycles.length,
      removedCycleGroups: diff.removedCycles.length,
      baselineImporters: diff.beforeImpact.rows.length,
      currentImporters: diff.afterImpact.rows.length,
      deletedFileImporters: diff.deletedImpact.rows.length,
    },
    files: diff.files.slice(0, cap),
    gitChanges: review.changes.slice(0, cap),
    addedDependencies: diff.added.slice(0, cap),
    removedDependencies: diff.removed.slice(0, cap),
    addedCycles: diff.addedCycles.slice(0, cap),
    removedCycles: diff.removedCycles.slice(0, cap),
    baselineEvidence: evidence('beforeImpact'),
    currentEvidence: evidence('afterImpact'),
    deletedFileEvidence: evidence('deletedImpact'),
    coverage: {
      baselineWarnings: review.baseline.warnings.length,
      currentWarnings: review.current.warnings.length,
      reviewWarnings: review.warnings.length,
      unknownHashes: diff.unknownHashes,
    },
    truncated: [
      diff.files,
      review.changes,
      diff.added,
      diff.removed,
      diff.addedCycles,
      diff.removedCycles,
      diff.beforeImpact.rows,
      diff.afterImpact.rows,
      diff.deletedImpact.rows,
    ].some((items) => items.length > cap),
    limitations: [
      'Graphs contain supported, bounded static JS/TS imports; differences are structural, not predictions of runtime failure.',
      'Current includes staged, unstaged and readable untracked files. Git paths outside the scan are listed but have no analyzed impact.',
      'Renames are represented as deletion/addition. Cycle groups compare sorted member sets, not individual elementary cycles.',
      'Baseline evidence can include deleted importers; line numbers belong to their respective snapshots.',
      'Files can change during scanning. Rescan/recompare after edits; this is not an atomic filesystem snapshot.',
      'Lists are capped at 250 entries and evidence paths at 40 steps; relative paths and module specifiers remain in exports.',
    ],
  };
  if (format === 'json') return JSON.stringify(data, null, 2) + '\n';
  return (
    [
      '# CodeVerse Change Intelligence',
      `Repository: ${escape(data.repository)}`,
      `Baseline commit: ${escape(data.baseline.commit)}`,
      `Baseline snapshot: ${escape(data.baseline.snapshotId)}`,
      `Current snapshot: ${escape(data.current.snapshotId)}`,
      '',
      ...Object.entries(data.totals).map(([key, value]) => `${key}: ${value}`),
      '',
      ...data.limitations.map((s) => `- ${s}`),
      '',
      '## Changed source files',
      ...data.files.map((f) => `- ${f.status}: ${escape(f.path)}`),
      '',
      '## Added dependencies',
      ...data.addedDependencies.map(
        (e) => `- ${escape(e.source)} imports ${escape(e.target ?? e.specifier)} (${e.kind})`,
      ),
      '',
      '## Removed dependencies',
      ...data.removedDependencies.map(
        (e) => `- ${escape(e.source)} imports ${escape(e.target ?? e.specifier)} (${e.kind})`,
      ),
      '',
      '## New cycle groups',
      ...data.addedCycles.map((c) => `- ${c.files.map(escape).join(', ')}`),
      '',
      ...(['baselineEvidence', 'currentEvidence', 'deletedFileEvidence'] as const).flatMap(
        (side) => [
          `## ${side}`,
          ...data[side].flatMap((row) => [
            `### ${escape(row.file)}`,
            ...row.trace.map(
              (step) =>
                `- ${escape(step.source)}${step.evidence ? ':' + step.evidence.line : ''} imports ${escape(step.target)} via ${escape(step.specifier)}`,
            ),
            ...(row.traceTruncated ? ['- Remaining path omitted (40-step limit).'] : []),
          ]),
        ],
      ),
      '',
      `Partial export: ${data.truncated ? 'yes' : 'no'}`,
      `Coverage: ${JSON.stringify(data.coverage)}`,
    ].join('\n') + '\n'
  );
}
