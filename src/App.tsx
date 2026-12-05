import { useMemo, useState, lazy, Suspense } from 'react';
import { Box, FolderOpen, Network, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { client as desktopClient } from './client';
import { DependencyGraph } from './components/DependencyGraph';
import { FileInspector } from './components/FileInspector';
import { FileExplorer } from './components/FileExplorer';
import { Welcome } from './components/Welcome';
import type { RepositoryClient } from './types';
import { useRepository } from './useRepository';
import { Insights } from './components/Insights';
import type { GraphMode } from './architecture';
import { ImpactRadar } from './components/ImpactRadar';
import type { ReviewedContext } from './guardian';
const ChangeStudio = lazy(() =>
  import('./components/ChangeStudio').then((module) => ({ default: module.ChangeStudio })),
);
const GuardianPanel = lazy(() =>
  import('./components/GuardianPanel').then((module) => ({ default: module.GuardianPanel })),
);
const SemanticPanel = lazy(() =>
  import('./components/SemanticPanel').then((m) => ({ default: m.SemanticPanel })),
);

export function App({ client = desktopClient }: { client?: RepositoryClient }) {
  const {
    graph,
    adoptGraph,
    demo,
    busy,
    error,
    setError,
    query,
    setQuery,
    selected,
    setSelected,
    focus,
    setFocus,
    preview,
    watching,
    progress,
    open,
    cancel,
    toggleWatching,
    showDemo,
  } = useRepository(client);
  const [mode, setMode] = useState<GraphMode>('files');
  const [cyclesOnly, setCyclesOnly] = useState(false);
  const [impact, setImpact] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [radarOpen, setRadarOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [guardianOpen, setGuardianOpen] = useState(false);
  const [semanticOpen, setSemanticOpen] = useState(false);
  const [reviewContext, setReviewContext] = useState<ReviewedContext | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [changedFiles, setChangedFiles] = useState<string[]>([]);
  const [changeRoot, setChangeRoot] = useState<string | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{
    file: string;
    line: number | null;
    root: string;
    snapshotId?: string;
  } | null>(null);
  const radarSeeds = changeRoot === graph?.root ? changedFiles : [];
  function openRadar() {
    setStudioOpen(false);
    setGuardianOpen(false);
    setSemanticOpen(false);
    if (changeRoot !== graph?.root) {
      setChangedFiles(selected ? [selected] : []);
      setChangeRoot(graph?.root ?? null);
    }
    setRadarOpen(true);
  }
  const options = useMemo(() => ({ mode, cyclesOnly, impact }), [mode, cyclesOnly, impact]);
  async function exportSvg(svg: string) {
    try {
      const saved = await client.saveSvg?.(svg);
      setExportNotice(saved ? 'Architecture exported as SVG' : 'Export cancelled');
    } catch (e) {
      setError(String(e));
    }
  }

  const internalCount = graph?.dependencies.filter((e) => e.kind === 'internal').length ?? 0;
  const unresolvedCount = graph?.dependencies.filter((e) => e.kind === 'unresolved').length ?? 0;
  const filteredFiles =
    graph?.files.filter((f) => f.id.toLowerCase().includes(query.toLowerCase())) ?? [];

  return (
    <div className="app-shell">
      <aside className="rail" aria-label="CodeVerse">
        <div className="brand-mark">
          <Box size={25} />
        </div>
        <div className="rail-item active" title="Architecture map">
          <Network size={21} />
        </div>
        <div className="rail-bottom">
          <ShieldCheck size={20} />
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <a href="#" className="wordmark" onClick={(e) => e.preventDefault()}>
            CodeVerse<span> / </span>
          </a>
          <span className="workspace-label">Architecture explorer</span>
          <div className="topbar-right">
            <span className="local-badge">
              <span /> All local. All yours.
            </span>
            <span className="version">v0.6.0</span>
          </div>
        </header>
        <div className="page-heading">
          <div>
            <div className="eyebrow">SEE BEYOND THE CODE</div>
            <h1>Your codebase, connected.</h1>
            <p>Architecture intelligence, on your machine.</p>
          </div>
          <button
            className="primary"
            onClick={() => open()}
            disabled={busy || reviewBusy || !client.isDesktop}
          >
            <FolderOpen size={16} />
            {busy ? 'Reading repository…' : 'Open repository'}
          </button>
        </div>
        {!client.isDesktop && (
          <div className="browser-note">
            Browser preview · Try the bundled example below. Open the desktop app to explore folders
            on your computer.
          </div>
        )}
        {error && (
          <div role="alert" className="error-banner">
            {error}
            <button aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={15} />
            </button>
          </div>
        )}
        {busy && progress && (
          <div className="scan-progress" role="status">
            <div>
              <strong>
                {progress.phase === 'selecting'
                  ? 'Choose a repository'
                  : progress.phase === 'discovering'
                    ? 'Discovering source files'
                    : progress.phase === 'parsing'
                      ? 'Reading source files'
                      : progress.phase === 'resolving'
                        ? 'Resolving architecture'
                        : 'Finishing scan'}
              </strong>
              <span>
                {progress.currentFile ??
                  (progress.total
                    ? progress.completed + ' / ' + progress.total
                    : progress.completed + ' entries visited')}
              </span>
            </div>
            <progress
              aria-label="Scan progress"
              max={progress.total || undefined}
              value={progress.total ? progress.completed : undefined}
            />
            <button
              className="secondary small"
              disabled={
                progress.phase === 'selecting' || progress.phase === 'complete' || !client.cancel
              }
              onClick={() => void cancel()}
            >
              Cancel scan
            </button>
          </div>
        )}
        {!graph ? (
          <Welcome
            busy={busy}
            isDesktop={client.isDesktop}
            onOpen={() => open()}
            onDemo={showDemo}
          />
        ) : (
          <main className="explorer" aria-busy={busy}>
            <div className="repository-bar">
              <div className="repo-name">
                <div className="repo-icon">
                  <FolderOpen size={21} />
                </div>
                <div>
                  <strong>{graph.name}</strong>
                  <span title={graph.root}>
                    {demo ? 'Bundled example · read-only' : graph.root}
                  </span>
                </div>
                {demo && <span className="demo-badge">EXAMPLE</span>}
              </div>
              <div className="repo-stats">
                <span>
                  <b>{graph.files.length}</b> files
                </span>
                <span>
                  <b>{internalCount}</b> connections
                </span>
                <button
                  className="icon-button"
                  aria-label="Rescan repository"
                  title="Rescan repository"
                  onClick={() => open(true)}
                  disabled={demo || busy || reviewBusy}
                >
                  <RefreshCw size={16} className={busy ? 'spin' : ''} />
                </button>
              </div>
            </div>
            <Insights graph={graph} onSelect={setSelected} />
            <div className="architecture-controls">
              <div role="group" aria-label="Architecture views" className="view-tabs">
                {(['files', 'clusters', 'symbols'] as const).map((view) => (
                  <button
                    key={view}
                    aria-pressed={
                      !radarOpen && !studioOpen && !guardianOpen && !semanticOpen && mode === view
                    }
                    disabled={reviewBusy}
                    onClick={() => {
                      setMode(view);
                      setRadarOpen(false);
                      setStudioOpen(false);
                      setGuardianOpen(false);
                      setSemanticOpen(false);
                    }}
                  >
                    {view === 'files'
                      ? 'File map'
                      : view === 'clusters'
                        ? 'Directory clusters'
                        : 'Functions & classes'}
                  </button>
                ))}
                <button
                  aria-pressed={radarOpen && !studioOpen && !guardianOpen}
                  disabled={reviewBusy}
                  onClick={openRadar}
                >
                  Impact Radar
                </button>
                <button
                  aria-pressed={studioOpen}
                  disabled={busy || reviewBusy}
                  onClick={() => {
                    setStudioOpen(true);
                    setRadarOpen(false);
                    setGuardianOpen(false);
                    setSemanticOpen(false);
                  }}
                >
                  Change Intelligence
                </button>
                <button
                  aria-pressed={guardianOpen}
                  disabled={busy || reviewBusy}
                  onClick={() => {
                    setGuardianOpen(true);
                    setSemanticOpen(false);
                    setStudioOpen(false);
                    setRadarOpen(false);
                  }}
                >
                  Architecture Guardian
                </button>
                <button
                  aria-pressed={semanticOpen}
                  disabled={busy || reviewBusy}
                  onClick={() => {
                    setGuardianOpen(false);
                    setStudioOpen(false);
                    setRadarOpen(false);
                    setSemanticOpen(true);
                  }}
                >
                  Semantic Intelligence
                </button>
              </div>
              <div className="analysis-toggles">
                <label>
                  <input
                    type="checkbox"
                    checked={cyclesOnly}
                    disabled={radarOpen || studioOpen || guardianOpen || semanticOpen}
                    onChange={(e) => setCyclesOnly(e.target.checked)}
                  />
                  Cycles only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={impact}
                    disabled={!selected || radarOpen || studioOpen || guardianOpen || semanticOpen}
                    onChange={(e) => setImpact(e.target.checked)}
                  />
                  Impact of selection
                </label>
                <button
                  className={watching ? 'watch-toggle enabled' : 'watch-toggle'}
                  aria-pressed={watching}
                  disabled={demo || busy || reviewBusy || !client.setWatching}
                  onClick={() => void toggleWatching()}
                >
                  {watching ? '● Watching files' : '○ Auto refresh'}
                </button>
              </div>
            </div>
            {!radarOpen && !studioOpen && !guardianOpen && !semanticOpen && mode === 'symbols' && (
              <div className="analysis-note">
                Static symbol candidates: direct named calls, construction and inheritance. Dynamic
                dispatch, shadowing and re-export bindings can be incomplete.
              </div>
            )}
            {exportNotice && (
              <div role="status" className="export-notice">
                {exportNotice}
                <button aria-label="Dismiss export notice" onClick={() => setExportNotice('')}>
                  <X size={12} />
                </button>
              </div>
            )}
            {semanticOpen ? (
              <Suspense
                fallback={
                  <p role="status" className="review-notice">
                    Loading Semantic Intelligence…
                  </p>
                }
              >
                <SemanticPanel
                  key={graph.root}
                  client={client}
                  demo={demo}
                  context={reviewContext?.root === graph.root ? reviewContext : null}
                  onBusy={setReviewBusy}
                  onPrepare={async () => {
                    if (watching) await toggleWatching();
                  }}
                  onBaseline={() => {
                    setSemanticOpen(false);
                    setStudioOpen(true);
                  }}
                  onResult={(result) => {
                    adoptGraph(result.current);
                    setReviewContext(
                      result.baselineCommit
                        ? {
                            id: result.id,
                            commit: result.baselineCommit,
                            root: result.current.root,
                          }
                        : null,
                    );
                  }}
                />
              </Suspense>
            ) : guardianOpen ? (
              <Suspense
                fallback={
                  <p className="review-notice" role="status">
                    Loading Architecture Guardian…
                  </p>
                }
              >
                <GuardianPanel
                  key={graph.root}
                  graph={graph}
                  client={client}
                  demo={demo}
                  context={reviewContext?.root === graph.root ? reviewContext : null}
                  onBusy={setReviewBusy}
                  onCompared={adoptGraph}
                  onPrepare={async () => {
                    if (watching) await toggleWatching();
                  }}
                  onBaseline={() => {
                    setGuardianOpen(false);
                    setSemanticOpen(false);
                    setStudioOpen(true);
                  }}
                  onChecked={(result) =>
                    setReviewContext(
                      result.report.baselineCommit
                        ? {
                            id: result.id,
                            commit: result.report.baselineCommit,
                            root: result.current.root,
                          }
                        : null,
                    )
                  }
                />
              </Suspense>
            ) : studioOpen ? (
              <Suspense
                fallback={
                  <p className="review-notice" role="status">
                    Loading Change Intelligence…
                  </p>
                }
              >
                <ChangeStudio
                  key={graph.root}
                  graph={graph}
                  client={client}
                  demo={demo}
                  onBusy={setReviewBusy}
                  onCompared={adoptGraph}
                  onReviewed={(review) =>
                    setReviewContext({
                      id: review.id,
                      commit: review.baselineCommit.commit,
                      root: review.current.root,
                    })
                  }
                  onPrepare={async () => {
                    if (watching) await toggleWatching();
                  }}
                />
              </Suspense>
            ) : radarOpen ? (
              <ImpactRadar
                graph={graph}
                seeds={radarSeeds}
                onSeeds={(files) => {
                  setChangeRoot(graph.root);
                  setChangedFiles(files);
                }}
                onOpen={(file, line) => {
                  setSelected(file);
                  setJumpTarget({
                    file,
                    line: line ?? null,
                    root: graph.root,
                    snapshotId: graph.snapshotId,
                  });
                  setRadarOpen(false);
                  setMode('files');
                  setQuery('');
                  setFocus(null);
                  setCyclesOnly(false);
                  setImpact(false);
                }}
                onSave={client.saveReport}
              />
            ) : (
              <div className="explorer-body">
                <FileExplorer
                  files={filteredFiles}
                  query={query}
                  setQuery={setQuery}
                  selected={selected}
                  setSelected={setSelected}
                  demo={demo}
                />
                <section className="map-panel" aria-label="Architecture map">
                  <div className="map-toolbar">
                    <span>
                      <Network size={15} /> Dependency map
                    </span>
                    <div>
                      {focus && (
                        <button className="text-button" onClick={() => setFocus(null)}>
                          Clear focus <X size={12} />
                        </button>
                      )}
                      <span className="map-legend">
                        <i /> Static imports
                      </span>
                    </div>
                  </div>
                  <DependencyGraph
                    graph={graph}
                    query={query}
                    focus={focus}
                    selected={selected}
                    onSelect={setSelected}
                    options={options}
                    onDrill={(group) => {
                      setMode('files');
                      setQuery(group === '.' ? '' : group + '/');
                    }}
                    onExport={client.saveSvg ? exportSvg : undefined}
                  />
                </section>
                <FileInspector
                  graph={graph}
                  selected={selected}
                  focus={focus}
                  setSelected={setSelected}
                  setFocus={setFocus}
                  preview={preview}
                  jumpLine={
                    jumpTarget?.file === selected &&
                    jumpTarget.root === graph.root &&
                    jumpTarget.snapshotId === graph.snapshotId
                      ? jumpTarget.line
                      : null
                  }
                  onRescan={!demo ? () => void open(true, true) : undefined}
                />
              </div>
            )}
            {(graph.warnings.length > 0 || unresolvedCount > 0) && (
              <details className="diagnostics">
                <summary>
                  {graph.warnings.length} scan warnings · {unresolvedCount} unresolved imports
                </summary>
                <ul>
                  {graph.warnings.map((warning, i) => (
                    <li key={i}>{warning}</li>
                  ))}
                  {graph.dependencies
                    .filter((e) => e.kind === 'unresolved')
                    .map((e) => (
                      <li key={`${e.source}:${e.specifier}`}>
                        {e.source} → {e.specifier}: no scanned source target
                      </li>
                    ))}
                </ul>
              </details>
            )}
            {graph.files.length === 0 && (
              <div className="empty-repository" role="status">
                No supported source files found. Choose a folder with UTF-8 JS/TS files; ignored,
                hidden, and generated files are skipped.
              </div>
            )}
          </main>
        )}
        <footer className="statusbar">
          <span>
            <span className="status-dot" />
            {busy ? 'Analyzing locally' : 'Local analysis'}
            <span className="footer-divider">/</span>Static ES imports &amp; re-exports
          </span>
          <span>No accounts · No uploads</span>
        </footer>
      </div>
    </div>
  );
}
