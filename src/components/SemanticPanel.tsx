import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, type Node, type Edge } from '@xyflow/react';
import type { RepositoryClient } from '../types';
import type { ReviewedContext } from '../guardian';
import {
  semanticImpact,
  semanticReport,
  type SemanticRun,
  type SemanticRelation,
} from '../semantic';
import { ReviewSource, type ReviewSourceTarget } from './ReviewSource';
import '../guardian.css';
import { demoSemanticClient } from '../demo-semantic';
export function SemanticPanel({
  client: configuredClient,
  demo = false,
  context,
  onBusy,
  onPrepare,
  onResult,
  onBaseline,
}: {
  client: RepositoryClient;
  demo?: boolean;
  context: ReviewedContext | null;
  onBusy: (busy: boolean) => void;
  onPrepare: () => Promise<void>;
  onResult: (run: SemanticRun) => void;
  onBaseline: () => void;
}) {
  const client = demo ? demoSemanticClient : configuredClient;
  const [run, setRun] = useState<SemanticRun | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [selected, setSelected] = useState(''),
    [types, setTypes] = useState(true),
    [candidates, setCandidates] = useState(false),
    [useBaseline, setBaseline] = useState(!!context && !demo),
    [source, setSource] = useState<ReviewSourceTarget | null>(null),
    [notice, setNotice] = useState('');
  const [traceId, setTraceId] = useState('');
  const [kind, setKind] = useState('all'),
    [resolution, setResolution] = useState('all');
  const request = useRef<string | null>(null),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function analyze() {
    if (!client.runSemantics || request.current) return;
    const id = crypto.randomUUID();
    request.current = id;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      await onPrepare();
      const result = await client.runSemantics(id, useBaseline ? context?.id : undefined);
      if (mounted.current) {
        setRun(result);
        setSource(null);
        setSelected(result.report.symbols[0]?.id ?? '');
        onResult(result);
      }
    } catch (e) {
      if (mounted.current)
        setError(
          String(e) === 'Scan cancelled'
            ? 'Analysis cancelled. Previous results are preserved.'
            : String(e),
        );
    } finally {
      request.current = null;
      if (mounted.current) {
        setBusy(false);
        onBusy(false);
      }
    }
  }
  const report = run?.report;
  const symbols = useMemo(
    () =>
      report?.symbols.filter(
        (s) =>
          (kind === 'all' || s.kind === kind) &&
          `${s.name} ${s.file} ${s.kind}`.toLowerCase().includes(query.toLowerCase()),
      ) ?? [],
    [report, query, kind],
  );
  const impact = useMemo(
    () => (report ? semanticImpact(report, selected, types, candidates) : null),
    [report, selected, types, candidates],
  );
  const symbol = report?.symbols.find((s) => s.id === selected);
  const related =
    report?.relations.filter(
      (e) =>
        (e.source === selected || e.target === selected) &&
        (resolution === 'all' || e.resolution === resolution) &&
        (types || !e.typeOnly) &&
        (candidates || e.resolution !== 'candidate'),
    ) ?? [];
  const nodes: Node[] = symbol
    ? [
        { id: symbol.id, data: { label: `${symbol.name} · selected` }, position: { x: 20, y: 40 } },
        ...(impact?.rows.slice(0, 30) ?? []).map((r, i) => ({
          id: r.id,
          data: { label: report?.symbols.find((s) => s.id === r.id)?.name ?? r.file },
          position: { x: 320 + (i % 3) * 260, y: 40 + Math.floor(i / 3) * 90 },
        })),
      ]
    : [];
  const ids = new Set(nodes.map((n) => n.id));
  const edges: Edge[] = [];
  for (const n of nodes) {
    const e = impact?.trace(n.id).path[0];
    if (e && ids.has(e.target!))
      edges.push({ id: n.id + e.target, source: n.id, target: e.target! });
  }
  const reader = useCallback<NonNullable<RepositoryClient['reviewSource']>>(
    (id, side, file) =>
      client.semanticSource?.(id, side, file) ?? Promise.reject('Semantic source unavailable'),
    [client],
  );
  function evidence(e: SemanticRelation) {
    setSource({ side: 'current', file: e.file, line: e.line });
  }
  async function save(format: 'json' | 'md') {
    if (!run) return;
    try {
      const saved = await client.saveSemanticReport?.(semanticReport(run, format), format);
      setNotice(saved ? 'Semantic report saved' : 'Export cancelled');
    } catch (e) {
      setNotice(String(e));
    }
  }
  return (
    <section className="guardian-panel" aria-label="Semantic Intelligence">
      <header className="studio-heading">
        <div>
          <span className="eyebrow">DECLARATIONS. REFERENCES. EVIDENCE.</span>
          <h2>Semantic Intelligence</h2>
          <p>Compiler bindings and potential symbol impact, on your machine.</p>
        </div>
      </header>
      <div className="guardian-controls">
        <p>TypeScript 5.9.3 · isolated offline worker · approved source only</p>
        <button
          className="primary"
          disabled={busy || !client.runSemantics}
          onClick={() => void analyze()}
        >
          Analyze symbols
        </button>
        {busy && (
          <button
            className="secondary"
            onClick={() => void client.cancel?.(request.current!).catch((e) => setError(String(e)))}
          >
            Cancel semantic analysis
          </button>
        )}
      </div>
      <div className="guardian-baseline">
        <label>
          <input
            type="checkbox"
            checked={useBaseline}
            disabled={busy || !context}
            onChange={(e) => setBaseline(e.target.checked)}
          />{' '}
          Compare public API with reviewed baseline
        </label>
        <button className="secondary" disabled={busy} onClick={onBaseline}>
          Review a baseline
        </button>
      </div>
      {!client.runSemantics && (
        <p className="review-warning">Open the desktop app to analyze local symbols.</p>
      )}
      {busy && (
        <p role="status" className="review-notice">
          Scanning approved files and running the bounded compiler worker…
        </p>
      )}
      {error && (
        <p role="alert" className="review-warning">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {report && (
        <>
          <div className="guardian-result">
            <h3>
              {report.status === 'complete'
                ? 'Declared JS/TS compiler scope analyzed'
                : 'Semantic coverage incomplete'}
            </h3>
            <p>
              {report.symbols.length} declarations · {report.relations.length} relationships ·{' '}
              {report.diagnostics.length} retained diagnostics · {report.coverage.unresolvedModules}{' '}
              unresolved modules · {report.coverage.unresolvedRelations} unresolved relationships ·{' '}
              {report.sourceWarnings ?? 0} scan warnings
            </p>
            {!!report.filesOutsideCompilerScope && (
              <p>
                {report.filesOutsideCompilerScope} source files outside JS/TS compiler coverage.
              </p>
            )}
            <p>
              Snapshot {report.snapshotId.slice(0, 16)} · config{' '}
              {report.configFingerprint.slice(0, 16)}
              {report.coverage.truncated ? ' · TRUNCATED' : ''}
            </p>
            <button className="secondary" onClick={() => void save('md')}>
              Export semantics
            </button>
            <button className="secondary" onClick={() => void save('json')}>
              Semantic JSON
            </button>
          </div>
          <div className="guardian-filters">
            <input
              aria-label="Search semantic symbols"
              placeholder="Find a declaration or file…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Semantic symbol kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="all">All declaration kinds</option>
              {[...new Set(report.symbols.map((s) => s.kind))].sort().map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <select
              aria-label="Semantic evidence resolution"
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
            >
              <option value="all">All evidence</option>
              <option value="compiler-resolved">Compiler resolved</option>
              <option value="candidate">Candidate dispatch</option>
              <option value="unresolved">Unresolved</option>
            </select>
            <label>
              <input type="checkbox" checked={types} onChange={(e) => setTypes(e.target.checked)} />{' '}
              Include type-only references
            </label>
            <label>
              <input
                type="checkbox"
                checked={candidates}
                onChange={(e) => setCandidates(e.target.checked)}
              />{' '}
              Include candidate dispatch
            </label>
          </div>
          <div className="semantic-columns">
            <div>
              <h3>Declarations</h3>
              <p>{symbols.length} matches; first 100 shown</p>
              {symbols.slice(0, 100).map((s) => (
                <button
                  className="semantic-row"
                  key={s.id}
                  aria-pressed={selected === s.id}
                  onClick={() => {
                    setSelected(s.id);
                    setTraceId('');
                  }}
                >
                  <b>{s.name}</b> {s.kind}
                  <small>
                    {s.file}:{s.line}
                  </small>
                </button>
              ))}
            </div>
            <div>
              {symbol && (
                <>
                  <h3>{symbol.name}</h3>
                  <p>{symbol.signature}</p>
                  <button
                    className="secondary"
                    onClick={() =>
                      setSource({ side: 'current', file: symbol.file, line: symbol.line })
                    }
                  >
                    Open declaration
                  </button>
                  <h4>Potential symbol impact</h4>
                  <p>
                    {impact?.total} reverse relationships; paths capped at 40 steps. File-level
                    Impact Radar remains available for incomplete symbol coverage.
                  </p>
                  <div style={{ height: 360 }} aria-label="Symbol impact map">
                    <ReactFlow
                      colorMode="dark"
                      nodesDraggable={false}
                      nodes={nodes}
                      edges={edges}
                      fitView
                      onNodeClick={(_, n) => setTraceId(n.id)}
                      nodesConnectable={false}
                      deleteKeyCode={null}
                    >
                      <Background />
                      <Controls />
                    </ReactFlow>
                  </div>
                  <h4>References, callers and callees</h4>
                  <p>
                    Map shows at most 30 affected declarations/files. Choose a result to inspect its
                    evidence path.
                  </p>
                  {(impact?.rows ?? []).map((r) => (
                    <button className="semantic-row" key={r.id} onClick={() => setTraceId(r.id)}>
                      {report.symbols.find((s) => s.id === r.id)?.name ?? r.file} · {r.file}:
                      {r.line}
                    </button>
                  ))}
                  {traceId && (
                    <div aria-label="Symbol impact evidence">
                      {impact?.trace(traceId).path.map((e, i) => (
                        <button className="semantic-row" key={i} onClick={() => evidence(e)}>
                          {e.kind} · {e.file}:{e.line} · {e.resolution}
                          {e.typeOnly ? ' · type-only' : ''}
                        </button>
                      ))}
                      {impact?.trace(traceId).truncated && (
                        <p>Evidence path truncated at 40 steps</p>
                      )}
                    </div>
                  )}
                  {related.slice(0, 100).map((e, i) => (
                    <button className="semantic-row" key={i} onClick={() => evidence(e)}>
                      {e.kind} · {e.resolution}
                      {e.typeOnly ? ' · type-only' : ''}
                      <small>
                        {e.file}:{e.line} {e.reason}
                      </small>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
          {run.apiDiff && (
            <section className="guardian-coverage">
              <h3>Public API difference candidates</h3>
              <p>
                {run.apiDiff.totalChanges} changes · baseline {run.baselineCommit?.slice(0, 12)} ·{' '}
                {run.apiDiff.baselineStatus} / {run.apiDiff.currentStatus}
                {run.apiDiff.truncated ? ' · TRUNCATED' : ''}
              </p>
              {run.apiDiff.changes.map((c, i) => (
                <article key={i}>
                  <b>
                    {c.kind}: {c.file} / {c.name}
                  </b>
                  <p>Candidate compatibility review</p>
                  {c.before && (
                    <button
                      className="secondary"
                      onClick={() =>
                        setSource({ side: 'baseline', file: c.before!.file, line: c.before!.line })
                      }
                    >
                      Before declaration
                    </button>
                  )}
                  {c.after && (
                    <button
                      className="secondary"
                      onClick={() =>
                        setSource({ side: 'current', file: c.after!.file, line: c.after!.line })
                      }
                    >
                      After declaration
                    </button>
                  )}
                </article>
              ))}
            </section>
          )}
          <details className="guardian-coverage">
            <summary>Compiler diagnostics and coverage boundaries</summary>
            {report.diagnostics.map((d, i) => (
              <p key={i}>
                {d.file ?? 'Configuration'}:{d.line ?? ''} · TS{d.code} {d.message}
              </p>
            ))}
            {report.limitations.map((s) => (
              <p key={s}>{s}</p>
            ))}
          </details>
        </>
      )}
      {run && source && (
        <ReviewSource
          client={client}
          reviewId={run.id}
          target={source}
          onClose={() => setSource(null)}
          reader={reader}
          freshnessAction="Analyze symbols again"
        />
      )}
    </section>
  );
}
