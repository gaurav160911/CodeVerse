import type { RepositoryGraph } from './types';
export interface ArchitectureRule {
  id: string;
  kind: 'forbid-dependency' | 'forbid-specifiers' | 'no-cycles' | 'max-fanout';
  severity: 'error' | 'warning';
  description?: string;
  from?: string[];
  to?: string[];
  specifiers?: string[];
  max?: number;
  includeTypeOnly?: boolean;
  newOnly?: boolean;
}
export interface GuardianFinding {
  ruleId: string;
  severity: 'error' | 'warning';
  kind: ArchitectureRule['kind'];
  message: string;
  file: string | null;
  target: string | null;
  specifier: string | null;
  line: number | null;
  cycleFiles: string[];
  cycleSize: number;
  relatedFilesTruncated: boolean;
}
export interface GuardianReport {
  schemaVersion: number;
  report: string;
  repository: string;
  status: 'passed' | 'failed' | 'incomplete';
  snapshotId: string;
  baselineSnapshotId: string | null;
  baselineCommit: string | null;
  configPath: string;
  configFingerprint: string;
  rules: ArchitectureRule[];
  allowUnresolved: string[];
  errorCount: number;
  warningCount: number;
  totalFindings: number;
  findingsTruncated: boolean;
  findings: GuardianFinding[];
  coverage: {
    files: number;
    internalDependencies: number;
    unresolvedImports: number;
    acknowledgedUnresolved: number;
    scanWarnings: number;
    baselineWarnings: number;
    baselineUnresolved: number;
    unevaluatedRules: string[];
  };
  limitations: string[];
}
export interface GuardianRun {
  id: string;
  current: RepositoryGraph;
  report: GuardianReport;
}
export interface ReviewedContext {
  id: string;
  commit: string;
  root: string;
}
const escape = (text: unknown) =>
  String(text)
    .replace(/[\r\n]/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`|\[\]]/g, '\\$&');
export function guardianReport(report: GuardianReport, format: 'md' | 'json') {
  if (format === 'json') return JSON.stringify(report, null, 2) + '\n';
  return (
    [
      '# CodeVerse Architecture Guardian',
      `Repository: ${escape(report.repository)}`,
      `Status: ${report.status}`,
      `Snapshot: ${report.snapshotId}`,
      `Rules: ${escape(report.configPath)} (${report.configFingerprint})`,
      `Reviewed baseline: ${report.baselineCommit ?? 'none'}`,
      `Errors: ${report.errorCount}; warnings: ${report.warningCount}; total findings: ${report.totalFindings}`,
      `Findings truncated: ${report.findingsTruncated}`,
      `Coverage: ${JSON.stringify(report.coverage)}`,
      '',
      ...report.findings.flatMap((item) => [
        `- ${item.severity} [${escape(item.ruleId)}] ${escape(item.file ?? 'repository')}${item.line ? ':' + item.line : ''}: ${escape(item.message)}`,
        ...(item.cycleFiles.length
          ? [
              `  Related files: ${item.cycleFiles.map(escape).join(', ')}${item.relatedFilesTruncated ? ' (partial)' : ''}`,
            ]
          : []),
      ]),
      '',
      ...report.limitations.map((line) => `- ${line}`),
    ].join('\n') + '\n'
  );
}
