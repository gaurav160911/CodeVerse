export interface SourceFile {
  id: string;
  language: string;
  bytes: number;
  contentHash?: string;
  normalizedHash?: string;
}
export interface ImportEvidence {
  line: number;
  column: number;
  endLine: number;
  syntax: 'import' | 'reexport' | 'side-effect';
  typeOnly: boolean;
}
export interface Dependency {
  source: string;
  target: string | null;
  specifier: string;
  kind: 'internal' | 'external' | 'unresolved';
  typeOnly?: boolean;
  evidence?: ImportEvidence[];
  occurrences?: number;
  evidenceTruncated?: boolean;
}
export type SupportLevel = 'verified' | 'preview' | 'unsupported';
export interface LanguageCoverage {
  language: string;
  files: number;
  imports: SupportLevel;
  declarations: SupportLevel;
  references: SupportLevel;
}
export interface RepositoryGraph {
  name: string;
  root: string;
  files: SourceFile[];
  dependencies: Dependency[];
  warnings: string[];
  cycles: { id: string; files: string[] }[];
  languages?: LanguageCoverage[];
  unsupportedSourceFiles?: number;
  symbols: CodeSymbol[];
  symbolRelations: SymbolRelation[];
  snapshotId?: string;
}
export interface CheckedPreview {
  content: string;
  contentHash: string;
  changedSinceScan: boolean;
}
export interface CodeSymbol {
  id: string;
  file: string;
  name: string;
  kind: string;
  line: number;
  endLine: number;
  exportName: string | null;
}
export interface SymbolRelation {
  source: string;
  target: string;
  kind: string;
  confidence: 'syntactic-candidate';
}
export interface ScanProgress {
  requestId: string;
  phase: string;
  completed: number;
  total: number;
  currentFile: string | null;
}
export type ClientEvent =
  | { type: 'progress'; payload: ScanProgress }
  | { type: 'changed'; payload: { root: string; error: string | null } };
export interface RepositoryClient {
  isDesktop: boolean;
  open(requestId?: string, recentRoot?: string): Promise<RepositoryGraph | null>;
  rescan(requestId?: string): Promise<RepositoryGraph>;
  preview(id: string): Promise<string>;
  previewInfo?(id: string): Promise<CheckedPreview>;
  subscribe?(handler: (event: ClientEvent) => void): Promise<() => void>;
  cancel?(requestId: string): Promise<void>;
  setWatching?(enabled: boolean): Promise<void>;
  saveSvg?(svg: string): Promise<boolean>;
  saveReport?(content: string, format: 'md' | 'json'): Promise<boolean>;
  saveReviewReport?(content: string, format: 'md' | 'json'): Promise<boolean>;
  inspectBaseline?(revision: string, requestId: string): Promise<BaselineCandidate>;
  compareBaseline?(commit: string, requestId: string): Promise<ReviewComparison>;
  runGuardian?(
    requestId: string,
    baselineToken?: string,
  ): Promise<import('./guardian').GuardianRun>;
  guardianSource?(runId: string, id: string): Promise<CheckedPreview>;
  saveGuardianReport?(content: string, format: 'md' | 'json'): Promise<boolean>;
  runSemantics?(
    requestId: string,
    baselineToken?: string,
  ): Promise<import('./semantic').SemanticRun>;
  semanticSource?: RepositoryClient['reviewSource'];
  saveSemanticReport?(content: string, format: 'md' | 'json'): Promise<boolean>;
  inspectAuditPolicy?(baselineToken?: string): Promise<import('./audit').AuditPolicy>;
  runAudit?(
    requestId: string,
    scope: import('./audit').AuditScope,
  ): Promise<import('./audit').AuditRun>;
  auditSource?: RepositoryClient['reviewSource'];
  saveAuditReport?(content: string, format: 'md' | 'json'): Promise<boolean>;
  reviewSource?(
    reviewId: string,
    side: 'baseline' | 'current',
    id: string,
  ): Promise<CheckedPreview>;
}

export interface BaselineCandidate {
  requested: string;
  commit: string;
  subject: string;
  head: string;
}
export interface GitChange {
  path: string;
  status: string;
}
export interface ReviewComparison {
  id: string;
  baselineCommit: BaselineCandidate;
  baseline: RepositoryGraph;
  current: RepositoryGraph;
  changes: GitChange[];
  warnings: string[];
}
