export interface AuditPolicy {
  currentFingerprint: string;
  baselineFingerprint: string | null;
  baselineCommit: string | null;
}

export interface AuditScope extends Omit<AuditPolicy, 'baselineCommit'> {
  baselineToken: string | null;
  fileOnly: boolean;
  includeTypeOnly: boolean;
}

export type AuditSide = 'baseline' | 'current' | 'baseline-deleted';

export interface AuditReport {
  status: 'passed' | 'failed' | 'incomplete';
  baselineCommit: string | null;
  baselineSnapshotId: string | null;
  currentSnapshotId: string;
  blockingFindings: number;
  totalFindings: number;
  findingsTruncated: boolean;
  policy: {
    currentFingerprint: string;
    baselineFingerprint: string | null;
    reviewRequired: boolean;
  };
  findings: {
    id: string;
    state: string;
    snapshot: 'baseline' | 'current';
    policy: 'baseline' | 'current';
    finding: {
      ruleId: string;
      kind: string;
      severity: string;
      message: string;
      file: string | null;
      line: number | null;
      cycleFiles: string[];
      relatedFilesTruncated: boolean;
    };
  }[];
  changes: {
    files: { file: string; kind: string }[];
    addedDependencies: Edge[];
    removedDependencies: Edge[];
    newCycleGroups: string[][];
    removedCycleGroups: string[][];
    totalFiles: number;
    totalAddedDependencies: number;
    totalRemovedDependencies: number;
    totalNewCycleGroups: number;
    totalRemovedCycleGroups: number;
  };
  impact: Impact;
  semantic: {
    status: string;
    reason?: string;
    symbolImpact?: Impact;
    apiDiff?: {
      totalChanges: number;
      changes: {
        kind: string;
        before: { file: string; name: string; line?: number } | null;
        after: { file: string; name: string; line?: number } | null;
      }[];
    };
  };
  testCandidates: { file: string; snapshot: AuditSide; reason: string }[];
  testCandidatesIncomplete: boolean;
  coverage: { incomplete: boolean; relatedEvidenceTruncated: boolean };
}

type Edge = {
  source: string;
  target: string | null;
  specifier: string;
  typeOnly: boolean;
  evidence: { line: number }[];
  evidenceTruncated: boolean;
};

type Route = {
  file: string;
  distance: number;
  route?: string;
  symbol?: string | null;
  path: {
    source: string;
    target: string | null;
    specifier?: string;
    targetSymbol?: string;
    line?: number;
    confidence?: string;
    typeOnly?: boolean;
  }[];
  pathTruncated: boolean;
};

type Impact = Record<
  'current' | 'baseline' | 'deleted',
  { rows: Route[]; totalAffected: number; rowsTruncated: boolean } | null
>;

export interface AuditRun {
  id: string;
  report: AuditReport;
  markdown: string;
}

export interface AuditEvidence {
  id: string;
  kind: string;
  state: string;
  severity?: string;
  side: 'baseline' | 'current';
  file?: string;
  line?: number;
  title: string;
  details?: string;
  steps?: Route['path'];
  typeOnly?: boolean;
  incomplete?: boolean;
}

export function auditEvidence(report: AuditReport): AuditEvidence[] {
  const result: AuditEvidence[] = report.findings.map(
    ({ id, state, snapshot, policy, finding }) => ({
      id: 'finding-' + id + policy,
      kind: 'Finding',
      state,
      side: snapshot,
      title: finding.ruleId + ' · ' + finding.kind,
      file: finding.file ?? finding.cycleFiles[0],
      line: finding.line ?? undefined,
      details: finding.message,
      severity: finding.severity,
      incomplete: finding.relatedFilesTruncated,
    }),
  );
  for (const { file, kind } of report.changes.files) {
    result.push({
      id: 'file-' + file,
      file,
      kind: 'File change',
      state: kind,
      side: kind === 'removed' ? 'baseline' : 'current',
      title: file,
    });
  }
  for (const [side, edges, cycles] of [
    ['current', report.changes.addedDependencies, report.changes.newCycleGroups],
    ['baseline', report.changes.removedDependencies, report.changes.removedCycleGroups],
  ] as const) {
    const state = side === 'current' ? 'added' : 'removed';
    edges.forEach((edge, i) => {
      result.push({
        id: side + '-edge-' + i,
        kind: 'Dependency',
        state,
        side,
        file: edge.source,
        line: edge.evidence[0]?.line,
        typeOnly: edge.typeOnly,
        title: edge.specifier,
        details: edge.target ?? undefined,
        incomplete: edge.evidenceTruncated,
      });
    });
    cycles.forEach((files, i) => {
      result.push({
        id: side + '-cycle-' + i,
        kind: 'Cycle',
        state,
        side,
        file: files[0],
        title: files.join(' · '),
      });
    });
  }
  for (const [side, impact] of [
    ['current', report.impact.current],
    ['baseline', report.impact.baseline],
    ['deleted', report.impact.deleted],
    ['current', report.semantic.symbolImpact?.current],
    ['baseline', report.semantic.symbolImpact?.baseline],
    ['deleted', report.semantic.symbolImpact?.deleted],
  ] as const) {
    impact?.rows.forEach((route) => {
      const kind = route.path[0]?.confidence ? 'Symbol impact' : 'File impact';
      result.push({
        id: 'impact-' + result.length,
        kind,
        state: side === 'deleted' ? 'deleted evidence' : 'affected',
        side: side === 'current' ? 'current' : 'baseline',
        file: route.file,
        line: route.path[0]?.line,
        title: route.symbol ?? route.file,
        details: route.distance + ' evidence steps',
        typeOnly: route.path.some((step) => step.typeOnly),
        steps: route.path,
        incomplete: route.pathTruncated,
      });
    });
  }
  report.semantic.apiDiff?.changes.forEach(({ before, after, kind }, index) => {
    for (const [side, entry] of [
      ['baseline', before],
      ['current', after],
    ] as const) {
      if (entry)
        result.push({
          id: side + '-api-' + index,
          kind: 'API change',
          state: kind,
          side,
          file: entry.file,
          line: entry.line,
          title: entry.name,
        });
    }
  });
  report.testCandidates.forEach(({ file, snapshot, reason }, i) => {
    result.push({
      id: 'test-' + i,
      file,
      kind: 'Candidate test',
      state: 'candidate',
      side: snapshot === 'current' ? 'current' : 'baseline',
      title: file,
      details: reason,
    });
  });
  return result;
}

export function evidenceLanguage(path?: string) {
  const extension = path?.split('.').at(-1);
  if (extension === 'rs') return 'Rust';
  if (extension === 'py') return 'Python';
  if (['ts', 'tsx', 'mts', 'cts'].includes(extension ?? '')) return 'TypeScript';
  if (['js', 'jsx', 'mjs', 'cjs'].includes(extension ?? '')) return 'JavaScript';
  return 'Other';
}
