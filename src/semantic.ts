import type { RepositoryGraph } from './types';
export interface SemanticRange {
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}
export type Resolution = 'compiler-resolved' | 'candidate' | 'unresolved';
export interface SemanticSymbol extends SemanticRange {
  id: string;
  name: string;
  kind: string;
  signature: string;
  resolution: Resolution;
}
export interface SemanticRelation extends SemanticRange {
  source: string | null;
  target: string | null;
  kind: string;
  resolution: Resolution;
  reason: string | null;
  typeOnly: boolean;
}
export interface SemanticExport extends SemanticRange {
  name: string;
  exportFile: string;
  target: string | null;
  signature: string;
}
export interface SemanticReport {
  schemaVersion: number;
  engine: { name: string; version: string };
  snapshotId: string;
  configFingerprint: string;
  inputFingerprint?: string;
  status: 'complete' | 'incomplete';
  sourceWarnings?: number;
  filesOutsideCompilerScope?: number;
  symbols: SemanticSymbol[];
  relations: SemanticRelation[];
  modules: {
    source: string;
    target: string | null;
    specifier: string | null;
    syntax: string;
    resolution: Resolution;
    reason: string | null;
  }[];
  exports: SemanticExport[];
  diagnostics: { file: string | null; line: number | null; code: number; message: string }[];
  coverage: {
    files: number;
    unresolvedModules: number;
    unresolvedRelations: number;
    truncated: boolean;
  };
  limitations: string[];
}
export interface ApiDiff {
  baselineSnapshotId: string;
  currentSnapshotId: string;
  totalChanges: number;
  truncated: boolean;
  baselineStatus: string;
  currentStatus: string;
  changes: {
    kind: string;
    file: string;
    name: string;
    before: SemanticExport | null;
    after: SemanticExport | null;
    compatibility: string;
  }[];
}
export interface SemanticRun {
  id: string;
  current: RepositoryGraph;
  report: SemanticReport;
  baselineReport: SemanticReport | null;
  apiDiff: ApiDiff | null;
  baselineCommit: string | null;
}
export function semanticImpact(
  report: SemanticReport,
  seed: string,
  includeTypes = true,
  includeCandidates = false,
) {
  const known = new Set(report.symbols.map((s) => s.id));
  const parents = new Map<string, SemanticRelation>();
  const queue = known.has(seed) ? [seed] : [];
  const seen = new Set(queue);
  const edges = report.relations
    .filter(
      (e) =>
        e.target &&
        known.has(e.target) &&
        (includeTypes || !e.typeOnly) &&
        (e.resolution === 'compiler-resolved' ||
          (includeCandidates && e.resolution === 'candidate')),
    )
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const reverse = new Map<string, SemanticRelation[]>();
  for (const e of edges) {
    if (!reverse.has(e.target!)) reverse.set(e.target!, []);
    reverse.get(e.target!)!.push(e);
  }
  for (let i = 0; i < queue.length; i++)
    for (const edge of reverse.get(queue[i]) ?? []) {
      const id = edge.source ?? `file:${edge.file}`;
      if (!seen.has(id)) {
        seen.add(id);
        parents.set(id, edge);
        queue.push(id);
      }
    }
  return {
    total: parents.size,
    rows: [...parents].slice(0, 250).map(([id, e]) => ({ id, file: e.file, line: e.line })),
    truncated: parents.size > 250,
    trace(id: string) {
      const path: SemanticRelation[] = [];
      const seen = new Set<string>();
      while (parents.has(id) && !seen.has(id) && path.length < 40) {
        seen.add(id);
        const edge = parents.get(id)!;
        path.push(edge);
        id = edge.target!;
      }
      return { path, truncated: parents.has(id) && id !== seed };
    },
  };
}
const escape = (text: unknown) =>
  String(text)
    .replace(/[\r\n]/g, ' ')
    .replace(/[<>&|`\\*_[\]]/g, (c) => `&#${c.charCodeAt(0)};`);
export function semanticReport(run: SemanticRun, format: 'json' | 'md') {
  const bounded = (report: SemanticReport | null) =>
    report
      ? {
          ...report,
          symbols: report.symbols.slice(0, 100),
          relations: report.relations.slice(0, 250),
          modules: report.modules.slice(0, 250),
          exports: report.exports.slice(0, 100),
          retainedTotals: {
            symbols: report.symbols.length,
            relations: report.relations.length,
            modules: report.modules.length,
            exports: report.exports.length,
          },
          exportTruncated:
            report.symbols.length > 100 ||
            report.relations.length > 250 ||
            report.modules.length > 250 ||
            report.exports.length > 100,
        }
      : null;
  const artifact = {
    schemaVersion: 1,
    report: 'CodeVerse Semantic Intelligence',
    baselineCommit: run.baselineCommit,
    current: bounded(run.report),
    baseline: bounded(run.baselineReport),
    apiDiff: run.apiDiff
      ? {
          ...run.apiDiff,
          changes: run.apiDiff.changes.slice(0, 100),
          truncated: run.apiDiff.truncated || run.apiDiff.changes.length > 100,
        }
      : null,
  };
  if (format === 'json') return JSON.stringify(artifact, null, 2);
  return [
    `# CodeVerse Semantic Intelligence`,
    `Snapshot: ${escape(run.report.snapshotId)}`,
    `Compiler: TypeScript ${escape(run.report.engine.version)}`,
    `Coverage: ${escape(run.report.status)}; ${run.report.coverage.files} files; ${run.report.diagnostics.length} retained diagnostics`,
    `Baseline: ${escape(run.baselineCommit ?? 'none')}`,
    'Export retains at most 100 declarations/exports per snapshot, 250 relationships/modules, and 100 API changes. JSON retains original totals and export truncation flags.',
    ...run.report.symbols
      .slice(0, 100)
      .map(
        (s) =>
          `- ${escape(s.name)} (${escape(s.kind)}): ${escape(s.file)}:${s.line}, ${escape(s.resolution)}`,
      ),
    ...run.report.relations
      .slice(0, 250)
      .map(
        (e) =>
          `- ${escape(e.kind)}: ${escape(e.file)}:${e.line}, ${escape(e.resolution)}${e.typeOnly ? ', type-only' : ''}`,
      ),
    ...(run.apiDiff?.changes ?? []).map(
      (c) =>
        `- ${escape(c.kind)}: ${escape(c.file)} — ${escape(c.name)} (candidate compatibility review)`,
    ),
    ...run.report.limitations.map((s) => `- ${escape(s)}`),
  ].join('\n\n');
}
