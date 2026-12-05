import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import type { RepositoryClient, RepositoryGraph, ScanProgress } from '../types';
import { guardianReport, type GuardianRun, type ReviewedContext } from '../guardian';
import { demoGuardianClient } from '../demo-guardian';
import { ReviewSource, type ReviewSourceTarget } from './ReviewSource';
import '../guardian.css';

export function GuardianPanel({
  client: configuredClient,
  demo = false,
  graph,
  context,
  onBusy,
  onCompared,
  onPrepare,
  onBaseline,
  onChecked,
}: {
  client: RepositoryClient;
  demo?: boolean;
  graph: RepositoryGraph;
  context: ReviewedContext | null;
  onBusy: (busy: boolean) => void;
  onCompared: (graph: RepositoryGraph) => void;
  onPrepare: () => Promise<void>;
  onBaseline: () => void;
  onChecked?: (run: GuardianRun) => void;
}) {
  const client = demo ? demoGuardianClient : configuredClient;
  const [run, setRun] = useState<GuardianRun | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState<ScanProgress | null>(null);
  const [useBaseline, setUseBaseline] = useState(Boolean(context && !demo)),
    [baselineToken, setBaselineToken] = useState(context?.id);
  const [query, setQuery] = useState(''),
    [severity, setSeverity] = useState('all'),
    [page, setPage] = useState(0),
    [source, setSource] = useState<ReviewSourceTarget | null>(null),
    [notice, setNotice] = useState(''),
    [saving, setSaving] = useState(false);
  const request = useRef<string | null>(null),
    mounted = useRef(true);
  useEffect(() => {
    let disposed = false,
      off: (() => void) | undefined;
    mounted.current = true;
    void client
      .subscribe?.((event) => {
        if (!disposed && event.type === 'progress' && event.payload.requestId === request.current)
          setProgress(event.payload);
      })
      .then((unsubscribe) => {
        if (disposed) unsubscribe();
        else off = unsubscribe;
      })
      .catch((reason) => {
        if (!disposed) setError(String(reason));
      });
    return () => {
      disposed = true;
      mounted.current = false;
      off?.();
      if (request.current) void client.cancel?.(request.current).catch(() => {});
    };
  }, [client]);
  async function check() {
    if (request.current || !client.runGuardian) return;
    const id = crypto.randomUUID();
    request.current = id;
    setBusy(true);
    onBusy(true);
    setError('');
    setProgress(null);
    setNotice('');
    try {
      await onPrepare();
      const result = await client.runGuardian(id, useBaseline ? baselineToken : undefined);
      if (mounted.current) {
        setRun(result);
        setSource(null);
        if (result.report.baselineCommit) setBaselineToken(result.id);
        onCompared(result.current);
        onChecked?.(result);
        setPage(0);
      }
    } catch (reason) {
      if (mounted.current)
        setError(
          String(reason) === 'Scan cancelled'
            ? 'Check cancelled. Previous results are preserved.'
            : String(reason),
        );
    } finally {
      request.current = null;
      if (mounted.current) {
        setBusy(false);
        onBusy(false);
        setProgress(null);
      }
    }
  }
  const reader = useCallback<NonNullable<RepositoryClient['reviewSource']>>(
    (runId, _side, id) => {
      if (!client.guardianSource) return Promise.reject('Source access unavailable');
      return client.guardianSource(runId, id);
    },
    [client],
  );
  const results = useMemo(
    () =>
      run?.report.findings.filter(
        (item) =>
          (severity === 'all' || item.severity === severity) &&
          `${item.ruleId} ${item.file ?? ''} ${item.message}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ) ?? [],
    [run, severity, query],
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(results.length / 50) - 1));
  async function save(format: 'md' | 'json') {
    if (!run) return;
    setSaving(true);
    try {
      const saved = await client.saveGuardianReport?.(guardianReport(run.report, format), format);
      setNotice(saved ? 'Guardian report saved' : 'Export cancelled');
    } catch (reason) {
      setNotice(`Export failed: ${String(reason)}`);
    } finally {
      setSaving(false);
    }
  }
  const report = run?.report;
  return (
    <section className="guardian-panel" aria-label="Architecture Guardian">
      <header className="studio-heading">
        <div>
          <span className="eyebrow">DEFINE. CHECK. EXPLAIN.</span>
          <h2>
            <ShieldCheck size={25} />
            Architecture Guardian
          </h2>
          <p>Check the architecture against your repository's rules.</p>
        </div>
        <span className="studio-local">Shared Rust engine · Data-only rules · CI-ready</span>
      </header>
      <div className="guardian-controls">
        <div>
          <p>
            <b>codeverse.rules.json</b> in the selected repository
          </p>
          <span>
            {demo
              ? 'Read-only example, evaluated by the real Rust checker.'
              : 'Edit this JSON file outside CodeVerse, then run a fresh check. No scripts or plugins execute.'}
          </span>
        </div>
        <button
          className="primary"
          disabled={busy || !client.runGuardian}
          onClick={() => void check()}
        >
          Run architecture checks
        </button>
        {busy && (
          <button
            className="secondary"
            onClick={() =>
              void client.cancel?.(request.current!).catch((reason) => setError(String(reason)))
            }
          >
            Cancel check
          </button>
        )}
      </div>
      <div className="guardian-baseline">
        <label>
          <input
            type="checkbox"
            checked={useBaseline}
            disabled={busy || demo || !context}
            onChange={(event) => setUseBaseline(event.target.checked)}
          />{' '}
          Use reviewed baseline for new-cycle rules
        </label>
        <span>
          {context && !demo ? context.commit.slice(0, 12) : 'No reviewed baseline selected'}
        </span>
        <button className="secondary small" disabled={busy} onClick={onBaseline}>
          Review a baseline
        </button>
      </div>
      {!client.runGuardian && (
        <p className="review-warning">Open the desktop app to check local repository rules.</p>
      )}
      {error && (
        <p className="review-warning" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <div className="review-progress" role="status">
          <b>{progress?.phase ?? 'Preparing architecture checks…'}</b>
          <span>{progress?.currentFile ?? ''}</span>
          {progress?.total ? (
            <progress
              aria-label="Guardian progress"
              max={progress.total}
              value={progress.completed}
            />
          ) : (
            <progress aria-label="Guardian progress" />
          )}
        </div>
      )}
      {notice && (
        <p className="review-notice" role="status">
          {notice}
        </p>
      )}
      {!report && !busy && (
        <div className="studio-empty">
          <ShieldCheck size={42} />
          <h3>Make architectural intent checkable.</h3>
          <p>
            Use forbidden dependencies, blocked import specifiers, cycle policy and fanout limits.
            The app and headless checker apply the same rules. Missing or invalid configuration is
            an error, never an automatic pass.
          </p>
        </div>
      )}
      {report && (
        <>
          <div className={`guardian-status ${report.status}`}>
            <ShieldAlert size={25} />
            <div>
              <span className="eyebrow">ARCHITECTURE CHECK</span>
              <h3>
                {report.status === 'passed'
                  ? 'Checks passed'
                  : report.status === 'failed'
                    ? 'Rules need attention'
                    : 'Check incomplete'}
              </h3>
              <p>
                {report.errorCount} {report.errorCount === 1 ? 'error' : 'errors'} ·{' '}
                {report.warningCount} {report.warningCount === 1 ? 'warning' : 'warnings'} ·{' '}
                {report.rules.length} rules
              </p>
            </div>
            <div className="review-export">
              <button
                className="secondary small"
                disabled={saving || busy || !client.saveGuardianReport}
                onClick={() => void save('md')}
              >
                Export Guardian
              </button>
              <button
                className="secondary small"
                disabled={saving || busy || !client.saveGuardianReport}
                onClick={() => void save('json')}
              >
                Guardian JSON
              </button>
            </div>
          </div>
          {run?.current.snapshotId !== graph.snapshotId && (
            <p className="review-warning">
              The explorer has a newer snapshot. Run a fresh check before relying on this result.
            </p>
          )}
          <p className="review-coverage">
            {report.coverage.files} analyzed files · {report.coverage.internalDependencies} internal
            dependencies · {report.coverage.scanWarnings + report.coverage.baselineWarnings} scan
            warnings · {report.coverage.unresolvedImports - report.coverage.acknowledgedUnresolved}{' '}
            unacknowledged unresolved imports · {report.coverage.acknowledgedUnresolved}{' '}
            acknowledged · {report.coverage.baselineUnresolved} baseline unresolved. Results
            describe static imports.
          </p>
          {report.coverage.unevaluatedRules.length > 0 && (
            <p className="review-warning">
              Could not evaluate: {report.coverage.unevaluatedRules.join(', ')}. Review and enable a
              baseline for new-cycle rules.
            </p>
          )}
          <details className="guardian-rules">
            <summary>Review {report.rules.length} configured rules and coverage policy</summary>
            <p>
              Configuration fingerprint: <code>{report.configFingerprint}</code>
            </p>
            <pre>
              {JSON.stringify(
                { schemaVersion: 1, allowUnresolved: report.allowUnresolved, rules: report.rules },
                null,
                2,
              )}
            </pre>
          </details>
          <div className="review-tabs">
            <input
              aria-label="Search Guardian findings"
              value={query}
              placeholder="Search rules or files…"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
            <select
              aria-label="Finding severity"
              value={severity}
              onChange={(event) => {
                setSeverity(event.target.value);
                setPage(0);
              }}
            >
              <option value="all">All severities</option>
              <option value="error">Errors</option>
              <option value="warning">Warnings</option>
            </select>
            <span>{results.length} matching retained findings</span>
          </div>
          <div className="guardian-findings" aria-label="Architecture findings">
            {results.slice(currentPage * 50, currentPage * 50 + 50).map((item, index) => (
              <article
                className={`guardian-finding ${item.severity}`}
                key={`${item.ruleId}:${item.file}:${item.specifier}:${index}`}
              >
                <div className="finding-label">
                  <span>{item.severity}</span>
                  <code>{item.ruleId}</code>
                </div>
                <h4>{item.message}</h4>
                {item.file && (
                  <button
                    onClick={() =>
                      setSource({ side: 'current', file: item.file!, line: item.line ?? undefined })
                    }
                  >
                    {item.file}
                    {item.line ? ':' + item.line : ''} ↗
                  </button>
                )}
                {item.specifier && <code className="finding-specifier">{item.specifier}</code>}
                {item.cycleFiles.length > 0 && (
                  <div className="finding-related">
                    {item.cycleFiles.map((file) => (
                      <button key={file} onClick={() => setSource({ side: 'current', file })}>
                        {file}
                      </button>
                    ))}
                    {item.relatedFilesTruncated && (
                      <p>Showing 40 of {item.cycleSize} related files.</p>
                    )}
                  </div>
                )}
              </article>
            ))}
            {!results.length && (
              <p className="guardian-empty">
                {report.totalFindings
                  ? 'No findings match this filter.'
                  : report.status === 'incomplete'
                    ? 'No violations found in analyzed data, but coverage is incomplete.'
                    : 'No configured rule violations found in this snapshot.'}
              </p>
            )}
          </div>
          {results.length > 50 && (
            <div className="radar-pagination">
              <button disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>
                Previous findings
              </button>
              <span>
                {currentPage + 1} / {Math.ceil(results.length / 50)}
              </span>
              <button
                disabled={(currentPage + 1) * 50 >= results.length}
                onClick={() => setPage(currentPage + 1)}
              >
                Next findings
              </button>
            </div>
          )}
          {report.findingsTruncated && (
            <p className="review-warning">
              Only {report.findings.length} of {report.totalFindings} findings are retained. All
              rule matches are counted; narrow your policy scopes for a smaller report.
            </p>
          )}
          <footer className="guardian-footer">
            Snapshot {report.snapshotId.slice(0, 16)}
            {report.baselineCommit ? ` · baseline ${report.baselineCommit.slice(0, 12)}` : ''}.
            Recheck after edits. No project tests are executed.
          </footer>
          {source && run && (
            <ReviewSource
              freshnessAction="Run Guardian again"
              client={client}
              reader={reader}
              reviewId={run.id}
              target={source}
              onClose={() => setSource(null)}
            />
          )}
        </>
      )}
    </section>
  );
}
