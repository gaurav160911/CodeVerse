import { useEffect, useMemo, useRef, useState } from 'react';
import { auditEvidence, evidenceLanguage, type AuditPolicy, type AuditRun } from '../audit';
import type { ReviewedContext } from '../guardian';
import type { RepositoryClient, ScanProgress } from '../types';
import { ReviewSource, type ReviewSourceTarget } from './ReviewSource';
import { demoAuditClient, demoAuditContext } from '../demo-audit';
import './AuditPanel.css';

const pageSize = 25;

export function AuditPanel({
  client: repositoryClient,
  demo,
  context: reviewedContext,
  run,
  onRun,
  searchRequest,
  onBusy,
  onPrepare,
  onBaseline,
}: {
  client: RepositoryClient;
  demo: boolean;
  context: ReviewedContext | null;
  run: AuditRun | null;
  onRun: (result: AuditRun) => void;
  searchRequest: { query: string } | null;
  onBusy: (busy: boolean) => void;
  onPrepare: () => Promise<void>;
  onBaseline: () => void;
}) {
  const client = demo ? demoAuditClient : repositoryClient;
  const context = demo ? demoAuditContext : reviewedContext;
  const [baseline, setBaseline] = useState(Boolean(context));
  const [fileOnly, setFileOnly] = useState(demo);
  const [includeTypeOnly, setIncludeTypeOnly] = useState(true);
  const [policy, setPolicy] = useState<AuditPolicy | null>(null);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState(searchRequest?.query ?? '');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [source, setSource] = useState<ReviewSourceTarget | null>(null);
  const active = useRef<string | null>(null);
  const evidence = useMemo(() => (run ? auditEvidence(run.report) : []), [run]);
  const kinds = [...new Set(evidence.map((row) => row.kind))].sort();
  const states = [...new Set(evidence.map((row) => row.state))].sort();
  const rows = evidence.filter((row) => {
    const { kind, state, severity, language, type, coverage } = filters;
    return (
      (!kind || kind === row.kind) &&
      (!state || state === row.state) &&
      (!severity || severity === row.severity) &&
      (!language || language === evidenceLanguage(row.file)) &&
      (!type || (type === 'Type-mediated' ? row.typeOnly : row.typeOnly === false)) &&
      (!coverage || row.incomplete || run?.report.coverage.incomplete) &&
      (!query.trim() ||
        [row.file, row.title, row.details].some((value) =>
          value?.toLowerCase().includes(query.trim().toLowerCase()),
        ))
    );
  });
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const visiblePage = Math.min(page, lastPage);

  useEffect(() => {
    if (searchRequest) {
      setQuery(searchRequest.query);
      setPage(0);
    }
  }, [searchRequest]);

  useEffect(() => {
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    client
      .subscribe?.((event) => {
        if (event.type === 'progress' && event.payload.requestId === active.current)
          setProgress(event.payload);
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unsubscribe = unlisten;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [client]);

  async function inspect() {
    if (baseline && !context) return onBaseline();
    if (!client.inspectAuditPolicy) return;
    setPolicy(null);
    setError('');
    setNotice('');
    onBusy(true);
    setWorking(true);
    try {
      setPolicy(await client.inspectAuditPolicy(baseline ? context?.id : undefined));
    } catch (reason) {
      setError(String(reason));
    } finally {
      onBusy(false);
      setWorking(false);
    }
  }

  async function execute() {
    if (!policy || !client.runAudit || active.current) return;
    const id = crypto.randomUUID();
    active.current = id;
    setError('');
    setNotice('');
    setProgress(null);
    onBusy(true);
    setWorking(true);
    try {
      await onPrepare();
      const result = await client.runAudit(id, {
        baselineToken: (baseline ? context?.id : null) ?? null,
        currentFingerprint: policy.currentFingerprint,
        baselineFingerprint: policy.baselineFingerprint,
        fileOnly,
        includeTypeOnly,
      });
      setPolicy(null);
      onRun(result);
      setPage(0);
      setSource(null);
    } catch (reason) {
      setPolicy(null);
      setError(String(reason));
    } finally {
      active.current = null;
      setWorking(false);
      onBusy(false);
    }
  }

  async function save(format: 'md' | 'json') {
    if (!run) return;
    try {
      const saved = await client.saveAuditReport?.(
        format === 'md' ? run.markdown : JSON.stringify(run.report, null, 2),
        format,
      );
      setNotice(saved ? 'Audit report saved' : 'Export cancelled');
    } catch (reason) {
      setError(String(reason));
    }
  }

  return (
    <section className="review-panel audit-panel" aria-labelledby="audit-heading">
      <header className="audit-header">
        <div>
          <h2 id="audit-heading">Structural Change Audit</h2>
          <p>Review architecture policy, changed dependencies, and downstream evidence.</p>
        </div>
        <button className="secondary small" disabled={working} onClick={onBaseline}>
          Review Git baseline
        </button>
      </header>
      {demo && <p>The bundled Git fixture uses a fixed file-evidence scope.</p>}
      <fieldset className="audit-scope" disabled={working}>
        <legend>Audit scope</legend>
        <label>
          Snapshot scope{' '}
          <select
            disabled={demo}
            value={baseline ? 'reviewed' : 'current'}
            onChange={(e) => {
              setBaseline(e.target.value === 'reviewed');
              setPolicy(null);
            }}
          >
            <option value="current">Current snapshot</option>
            <option value="reviewed">Reviewed baseline</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            disabled={demo}
            checked={fileOnly}
            onChange={(e) => {
              setFileOnly(e.target.checked);
              setPolicy(null);
            }}
          />{' '}
          File evidence only
        </label>
        <label>
          <input
            type="checkbox"
            disabled={demo}
            checked={includeTypeOnly}
            onChange={(e) => {
              setIncludeTypeOnly(e.target.checked);
              setPolicy(null);
            }}
          />{' '}
          Include type-only routes
        </label>
        <button
          className="secondary"
          disabled={!client.inspectAuditPolicy}
          onClick={() => void inspect()}
        >
          Review policy
        </button>
      </fieldset>
      {baseline && (
        <p className="audit-hash">
          {context?.commit ?? 'Choose and compare a Git commit in Change Intelligence.'}
        </p>
      )}
      {!client.runAudit && <p>Use a desktop repository or the bundled example to run an audit.</p>}
      {policy && (
        <section className="audit-approval" aria-label="Policy fingerprints">
          <dl>
            <dt>Current policy SHA-256</dt>
            <dd>{policy.currentFingerprint}</dd>
            {policy.baselineCommit && (
              <>
                <dt>Reviewed commit</dt>
                <dd>{policy.baselineCommit}</dd>
                <dt>Committed policy SHA-256</dt>
                <dd>{policy.baselineFingerprint ?? 'Unavailable'}</dd>
              </>
            )}
          </dl>
          <button className="primary" disabled={working} onClick={() => void execute()}>
            Run approved audit
          </button>
        </section>
      )}
      {working && (
        <div className="audit-working" role="status">
          {active.current
            ? (progress?.currentFile ?? 'Evaluating audit evidence…')
            : 'Reading policy fingerprints…'}
          {active.current && (
            <>
              <progress
                aria-label="Audit progress"
                max={progress?.total || undefined}
                value={progress?.total ? progress.completed : undefined}
              />
              <button
                className="secondary small"
                disabled={!client.cancel}
                onClick={() => {
                  if (active.current)
                    void client
                      .cancel?.(active.current)
                      .catch((reason) => setError(String(reason)));
                }}
              >
                Cancel audit
              </button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="review-notice">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {run && (
        <section className="audit-result" aria-label="Audit result">
          <div className="audit-header">
            <div>
              <h3>Audit {run.report.status}</h3>
              <p>
                {run.report.blockingFindings} blocking findings · {run.report.changes.totalFiles}{' '}
                changed files
                {' · '}Compiler evidence {run.report.semantic.status}
              </p>
              {run.report.baselineSnapshotId && (
                <p>
                  {run.report.changes.totalAddedDependencies} added dependencies ·{' '}
                  {run.report.changes.totalRemovedDependencies} removed dependencies
                  {' · '}
                  {run.report.changes.totalNewCycleGroups} new cycle groups
                  {' · '}
                  {run.report.semantic.apiDiff?.totalChanges ?? 0} retained API change candidates
                </p>
              )}
              <p>
                {run.report.impact.current?.totalAffected ?? 0} affected current files
                {' · '}
                {run.report.impact.deleted?.totalAffected ?? 0} affected deleted-file importers
                {' · '}
                {run.report.semantic.symbolImpact?.current?.totalAffected ?? 0} affected current
                symbol or file-scope references
              </p>
              <p className="audit-hash">Current snapshot {run.report.currentSnapshotId}</p>
              {run.report.baselineSnapshotId && (
                <p className="audit-hash">Baseline snapshot {run.report.baselineSnapshotId}</p>
              )}
            </div>
            <div className="audit-actions">
              {(['md', 'json'] as const).map((format) => (
                <button
                  key={format}
                  className="secondary small"
                  disabled={!client.saveAuditReport || working}
                  onClick={() => void save(format)}
                >
                  Export {format === 'md' ? 'Markdown' : 'JSON'}
                </button>
              ))}
            </div>
          </div>
          {run.report.policy.reviewRequired && (
            <p>
              Policy differs from the reviewed baseline. Both policies were considered where
              available.
            </p>
          )}
          {run.report.coverage.incomplete && (
            <p>
              Coverage is incomplete. Check unresolved imports, compiler status, and review warnings
              in the JSON report.
            </p>
          )}
          {run.report.testCandidates.length > 0 && (
            <p>Candidate tests come from static paths. Tests were not run.</p>
          )}
          {(run.report.findingsTruncated ||
            run.report.testCandidatesIncomplete ||
            run.report.changes.totalFiles > run.report.changes.files.length ||
            [run.report.impact, run.report.semantic.symbolImpact].some(
              (impact) => impact && Object.values(impact).some((part) => part?.rowsTruncated),
            )) && <p>Some evidence rows reached the report limit.</p>}
          <div className="audit-filters">
            <label>
              Search evidence{' '}
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            {Object.entries({
              kind: kinds,
              state: states,
              severity: ['error', 'warning'],
              language: ['JavaScript', 'TypeScript', 'Python', 'Rust', 'Other'],
              type: ['Type-mediated', 'Value'],
              coverage: ['Incomplete'],
            }).map(([key, values]) => (
              <label key={key}>
                {key[0].toUpperCase() + key.slice(1)}
                <select
                  value={filters[key] ?? ''}
                  onChange={(e) => {
                    setFilters({ ...filters, [key]: e.target.value });
                    setPage(0);
                  }}
                >
                  <option value="">All</option>
                  {values.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p role="status">
            {rows.length} evidence rows · Page {visiblePage + 1} of {lastPage + 1}
          </p>
          {rows.length === 0 && <p>No matching evidence.</p>}
          <div className={source ? 'audit-evidence has-source' : 'audit-evidence'}>
            <ol className="audit-rows">
              {rows.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize).map((row) => (
                <li key={row.id}>
                  <div>
                    <strong>{row.title}</strong>
                    <p>
                      {[
                        row.kind,
                        row.state,
                        row.severity,
                        row.side,
                        row.typeOnly && 'type-mediated',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {row.details && <p>{row.details}</p>}
                    {row.file && (
                      <button
                        className="text-button"
                        onClick={() =>
                          row.file && setSource({ side: row.side, file: row.file, line: row.line })
                        }
                      >
                        {row.file}
                        {row.line ? ':' + row.line : ''}
                      </button>
                    )}
                    {row.steps && (
                      <details>
                        <summary>Evidence path</summary>
                        <ol>
                          {row.steps.map((step, i) => (
                            <li key={i}>
                              <button
                                className="text-button"
                                onClick={() =>
                                  setSource({ side: row.side, file: step.source, line: step.line })
                                }
                              >
                                {step.source}
                                {step.line ? ':' + step.line : ''}
                              </button>
                              {' → '}
                              {step.targetSymbol ?? step.target ?? step.specifier}
                            </li>
                          ))}
                        </ol>
                        {row.incomplete && <p>Path shortened to the report limit.</p>}
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {source && (
              <ReviewSource
                client={client}
                reviewId={run.id}
                target={source}
                reader={client.auditSource}
                freshnessAction="Run the audit again."
                onClose={() => setSource(null)}
              />
            )}
          </div>
          {lastPage > 0 && (
            <nav className="audit-actions" aria-label="Evidence pages">
              <button
                className="secondary small"
                disabled={!visiblePage}
                onClick={() => setPage(visiblePage - 1)}
              >
                Previous page
              </button>
              <button
                className="secondary small"
                disabled={visiblePage === lastPage}
                onClick={() => setPage(visiblePage + 1)}
              >
                Next page
              </button>
            </nav>
          )}
        </section>
      )}
    </section>
  );
}
