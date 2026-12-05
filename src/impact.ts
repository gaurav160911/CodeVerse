import type { Dependency, ImportEvidence, RepositoryGraph } from './types';

export interface ImpactRow {
  file: string;
  root: string;
  distance: number;
  evidenceKind: 'value-imports' | 'type-mediated' | 'unclassified';
  testCandidate: boolean;
  cyclic: boolean;
}
export interface ImpactStep {
  source: string;
  target: string;
  specifier: string;
  typeOnly: boolean | undefined;
  evidence: ImportEvidence | null;
  occurrences: number;
  evidenceTruncated: boolean;
}
interface Parent {
  edge: Dependency;
  root: string;
  distance: number;
}
export interface ImpactAnalysis {
  roots: string[];
  missingRoots: string[];
  rows: ImpactRow[];
  includeTypes: boolean;
  coverage: { files: number; unresolved: number; warnings: number; unclassifiedEdges: number };
  trace(file: string): ImpactStep[];
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const isTestCandidate = (file: string) =>
  /(^|\/)(__tests__|tests?|spec)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/i.test(file);

/** Multi-source reverse reachability with reproducible, inspectable evidence.
 * Prefer an all-value-import route when one is known; otherwise show the
 * shortest available type-mediated/legacy route, without claiming breakage.
 */
export function analyzeImpact(
  graph: RepositoryGraph,
  changed: Iterable<string>,
  includeTypes = true,
): ImpactAnalysis {
  const ids = new Set(graph.files.map((f) => f.id));
  const requested = [...new Set(changed)].sort(compare);
  const roots = requested.filter((id) => ids.has(id));
  const missingRoots = requested.filter((id) => !ids.has(id));
  const reverse = new Map<string, Dependency[]>();
  const internal = graph.dependencies.filter(
    (edge) =>
      edge.kind === 'internal' && edge.target && ids.has(edge.source) && ids.has(edge.target),
  );
  for (const edge of internal) {
    if (!reverse.has(edge.target!)) reverse.set(edge.target!, []);
    reverse.get(edge.target!)!.push(edge);
  }
  for (const edges of reverse.values())
    edges.sort((a, b) => compare(a.source, b.source) || compare(a.specifier, b.specifier));
  function walk(allow: (edge: Dependency) => boolean) {
    const seen = new Set(roots);
    const queue = roots.slice();
    const parents = new Map<string, Parent>();
    for (let index = 0; index < queue.length; index++) {
      const next = queue[index];
      const parent = parents.get(next);
      for (const edge of reverse.get(next) ?? []) {
        if (!allow(edge) || seen.has(edge.source)) continue;
        seen.add(edge.source);
        queue.push(edge.source);
        parents.set(edge.source, {
          edge,
          root: parent?.root ?? next,
          distance: (parent?.distance ?? 0) + 1,
        });
      }
    }
    return parents;
  }
  const all = walk((edge) => includeTypes || edge.typeOnly !== true);
  const value = walk((edge) => edge.typeOnly === false);
  function chain(file: string, parents: Map<string, Parent>): ImpactStep[] {
    const result: ImpactStep[] = [];
    let next = file;
    const seen = new Set<string>();
    while (parents.has(next) && !seen.has(next)) {
      seen.add(next);
      const { edge } = parents.get(next)!;
      const evidence =
        edge.evidence?.find((item) => (edge.typeOnly === true ? item.typeOnly : !item.typeOnly)) ??
        edge.evidence?.[0] ??
        null;
      result.push({
        source: edge.source,
        target: edge.target!,
        specifier: edge.specifier,
        typeOnly: edge.typeOnly,
        evidence,
        occurrences: edge.occurrences ?? edge.evidence?.length ?? 0,
        evidenceTruncated: edge.evidenceTruncated ?? false,
      });
      next = edge.target!;
    }
    return result;
  }
  const cyclic = new Set(graph.cycles.flatMap((c) => c.files));
  const rows: ImpactRow[] = [...all].map(([file, parent]) => {
    const known = value.get(file);
    const chosen = known ?? parent;
    const steps = known ? [] : chain(file, all);
    return {
      file,
      root: chosen.root,
      distance: chosen.distance,
      evidenceKind: known
        ? 'value-imports'
        : steps.some((step) => step.typeOnly === undefined)
          ? 'unclassified'
          : 'type-mediated',
      testCandidate: isTestCandidate(file),
      cyclic: cyclic.has(file),
    };
  });
  rows.sort((a, b) => a.distance - b.distance || compare(a.file, b.file));
  return {
    roots,
    missingRoots,
    rows,
    includeTypes,
    coverage: {
      files: ids.size,
      unresolved: graph.dependencies.filter((e) => e.kind === 'unresolved').length,
      warnings: graph.warnings.length,
      unclassifiedEdges: internal.filter((e) => e.typeOnly === undefined).length,
    },
    trace: (file) => chain(file, value.has(file) ? value : all),
  };
}

export function impactReport(
  graph: RepositoryGraph,
  analysis: ImpactAnalysis,
  format: 'json' | 'md',
  limit = 250,
): string {
  const rows = analysis.rows.slice(0, Math.max(0, limit));
  const data = {
    schemaVersion: 1,
    report: 'CodeVerse Impact Radar',
    snapshotId: graph.snapshotId ?? null,
    repository: graph.name,
    policy: { includeExplicitTypeOnlyImports: analysis.includeTypes, preferKnownValueRoutes: true },
    changedFiles: analysis.roots,
    missingFiles: analysis.missingRoots,
    totals: {
      affected: analysis.rows.length,
      valueImportRoutes: analysis.rows.filter((r) => r.evidenceKind === 'value-imports').length,
      typeMediatedRoutes: analysis.rows.filter((r) => r.evidenceKind === 'type-mediated').length,
      testPathCandidates: analysis.rows.filter((r) => r.testCandidate).length,
    },
    coverage: analysis.coverage,
    truncated: rows.length < analysis.rows.length,
    exportedRows: rows.length,
    limitations: [
      'Static reachability is potential impact, not a runtime failure prediction.',
      'Type-only and ordinary value imports describe syntax, not compiler emit or execution.',
      'Test candidates use file-path conventions; no project tests are executed.',
      'Warnings, unresolved imports and unsupported dynamic patterns can hide additional impact.',
      'Evidence line numbers refer to the analyzed snapshot; rescan after source edits.',
    ],
    files: rows.map((row) => ({
      ...row,
      trace: analysis.trace(row.file).slice(0, 40),
      traceTruncated: row.distance > 40,
    })),
  };
  if (format === 'json') return JSON.stringify(data, null, 2) + '\n';
  const clean = (text: unknown) =>
    String(text)
      .replace(/[\r\n]/g, ' ')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\\`|\[\]]/g, '\\$&');
  const lines = [
    '# CodeVerse Impact Radar',
    `Repository: ${clean(graph.name)}`,
    `Snapshot: ${clean(data.snapshotId ?? 'unavailable')}`,
    '',
    `Changed files: ${analysis.roots.map(clean).join(', ') || 'none'}`,
    `Explicit type-only imports: ${analysis.includeTypes ? 'included' : 'excluded'}`,
    `Potentially affected files: ${analysis.rows.length}`,
    `Exported rows: ${rows.length}${data.truncated ? ' (partial export)' : ''}`,
    '',
    ...data.limitations.map((note) => `- ${note}`),
    '',
    '## Evidence',
  ];
  for (const row of data.files) {
    lines.push(
      '',
      `### ${clean(row.file)}`,
      `${row.distance} evidence hops, ${row.evidenceKind}${row.testCandidate ? ', test-path candidate' : ''}`,
    );
    for (const step of row.trace)
      lines.push(
        `- ${clean(step.source)}${step.evidence ? `:${step.evidence.line}` : ''} imports ${clean(step.target)} via ${clean(step.specifier)} (${step.typeOnly === true ? 'type-only' : step.typeOnly === false ? 'value import' : 'unclassified'})`,
      );
    if (row.traceTruncated) lines.push('- Remaining path steps omitted (40-step export limit).');
  }
  lines.push(
    '',
    '## Coverage',
    `${data.coverage.files} scanned files; ${data.coverage.unresolved} unresolved imports; ${data.coverage.warnings} scan warnings; ${data.coverage.unclassifiedEdges} unclassified internal edges.`,
  );
  return lines.join('\n') + '\n';
}
