import { useEffect, useMemo, useState, lazy, Suspense, type CSSProperties } from 'react';
import {
  Bookmark,
  Box,
  FileSearch,
  FolderOpen,
  GitCompareArrows,
  House,
  Network,
  Radar,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { client as desktopClient } from './client';
import { DependencyGraph } from './components/DependencyGraph';
import { FileInspector } from './components/FileInspector';
import { FileExplorer } from './components/FileExplorer';
import { Welcome } from './components/Welcome';
import { evidenceLanguage, type AuditRun } from './audit';
import { useStudioPreferences, type StudioView } from './studio';
import { CommandPalette, type StudioCommand } from './components/CommandPalette';
import { ProjectList, StudioHome, StudioSettings } from './components/StudioHome';
import { version } from '../package.json';
import type { RepositoryClient } from './types';
import { useRepository } from './useRepository';
import { Insights, LanguageCoverage } from './components/Insights';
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

const AuditPanel = lazy(() =>
  import('./components/AuditPanel').then((m) => ({ default: m.AuditPanel })),
);

const workspaces = [
  { id: 'home', name: 'Dashboard', icon: House },
  { id: 'map', name: 'Architecture Explorer', icon: Network },
  { id: 'semantic', name: 'Semantic Intelligence', icon: Sparkles },
  { id: 'radar', name: 'Impact Radar', icon: Radar },
  { id: 'changes', name: 'Change Intelligence', icon: GitCompareArrows },
  { id: 'guardian', name: 'Architecture Guardian', icon: ShieldCheck },
  { id: 'audit', name: 'Structural Change Audit', icon: FileSearch },
  { id: 'settings', name: 'Settings', icon: Settings },
] as const;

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
  const [language, setLanguage] = useState('');
  const [impact, setImpact] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [activeView, setView] = useState<StudioView>('map');
  const [preferences, setPreferences] = useStudioPreferences();
  const [palette, setPalette] = useState(false);
  const [sourceTabs, setSourceTabs] = useState<{ root: string; files: string[] }>({
    root: '',
    files: [],
  });
  const [audit, setAudit] = useState<{ root: string; snapshot?: string; result: AuditRun } | null>(
    null,
  );
  const [auditSearch, setAuditSearch] = useState<{ query: string } | null>(null);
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
  const blocked = busy || reviewBusy;
  const auditRun =
    audit && audit.root === graph?.root && audit.snapshot === graph?.snapshotId
      ? audit.result
      : null;
  const visibleTabs =
    sourceTabs.root === graph?.root
      ? sourceTabs.files.filter((path) => graph.files.some((file) => file.id === path))
      : [];
  const projectRoot = graph?.root;
  const projectName = graph?.name;
  useEffect(() => {
    if (!demo && client.isDesktop && projectRoot && projectName) {
      setPreferences((previous) => ({
        ...previous,
        recent: [
          { root: projectRoot, name: projectName },
          ...previous.recent.filter((item) => item.root !== projectRoot),
        ].slice(0, 8),
      }));
    }
  }, [projectRoot, projectName, demo, client.isDesktop, setPreferences]);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.repeat) {
        event.preventDefault();
        if (!blocked) setPalette((opened) => !opened);
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [blocked]);
  function selectFile(file: string | null) {
    setSelected(file);
    if (!graph || !file) return;
    setSourceTabs((previous) => ({
      root: graph.root,
      files: [
        ...(previous.root === graph.root
          ? previous.files.filter((openFile) => openFile !== file)
          : []),
        file,
      ].slice(-8),
    }));
    if (!preferences.panels.showInspector) {
      setPreferences((previous) => ({
        ...previous,
        panels: { ...previous.panels, showInspector: true },
      }));
    }
  }
  function jumpToFile(file: string, line: number | null = null) {
    if (!graph) return;
    selectFile(file);
    setJumpTarget({ file, line, root: graph.root, snapshotId: graph.snapshotId });
    setLanguage('');
    setMode('files');
    setQuery('');
    setFocus(null);
    setCyclesOnly(false);
    setImpact(false);
    setView('map');
  }
  function toggleBookmark(file: string) {
    if (!graph) return;
    setPreferences((previous) => {
      const same = (entry: { root: string; file: string }) =>
        entry.root === graph.root && entry.file === file;
      const bookmarks = previous.bookmarks.some(same)
        ? previous.bookmarks.filter((entry) => !same(entry))
        : [{ root: graph.root, file }, ...previous.bookmarks].slice(0, 50);
      return { ...previous, bookmarks };
    });
  }
  const radarSeeds = changeRoot === graph?.root ? changedFiles : [];
  function openRadar() {
    if (changeRoot !== graph?.root) {
      setChangedFiles(selected ? [selected] : []);
      setChangeRoot(graph?.root ?? null);
    }
    setView('radar');
  }
  function navigate(view: StudioView) {
    if (view === 'radar') openRadar();
    else setView(view);
  }
  function openRecent(root: string) {
    setView('map');
    void open(false, false, root);
  }
  const commands: StudioCommand[] = palette
    ? [
        ...workspaces
          .filter(({ id }) => graph || id === 'settings')
          .map(({ id, name }) => ({
            id,
            title: name,
            detail: 'Workspace',
            run: () => navigate(id),
          })),
        ...(client.isDesktop
          ? [
              {
                id: 'open',
                title: 'Open local repository',
                detail: 'Project',
                run: () => {
                  setView('map');
                  void open();
                },
              },
            ]
          : []),
        ...(graph?.files.map((file) => ({
          id: 'file:' + file.id,
          title: file.id,
          detail: 'Source file',
          run: () => jumpToFile(file.id),
        })) ?? []),
        ...(graph?.symbols.map((symbol) => ({
          id: 'symbol:' + symbol.id,
          title: symbol.name,
          detail: `${symbol.kind} · ${symbol.file}`,
          run: () => jumpToFile(symbol.file, symbol.line),
        })) ?? []),
        ...(auditRun?.report.findings.map((row) => ({
          id: 'audit:' + row.id + ':' + row.policy,
          title: row.finding.ruleId,
          detail: `Audit finding · ${row.finding.severity} · ${row.finding.file ?? ''}`,
          run: () => {
            setAuditSearch({ query: row.finding.ruleId });
            setView('audit');
          },
        })) ?? []),
      ]
    : [];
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
  const mapGraph = useMemo(() => {
    if (!graph || !language) return graph;
    const files = graph.files.filter((file) => evidenceLanguage(file.id) === language);
    const ids = new Set(files.map((file) => file.id));
    const symbols = graph.symbols.filter((symbol) => ids.has(symbol.file));
    const symbolIds = new Set(symbols.map((symbol) => symbol.id));
    return {
      ...graph,
      files,
      symbols,
      dependencies: graph.dependencies.filter((edge) => ids.has(edge.source)),
      cycles: graph.cycles.filter((cycle) => cycle.files.every((file) => ids.has(file))),
      symbolRelations: graph.symbolRelations.filter(
        (relation) => symbolIds.has(relation.source) && symbolIds.has(relation.target),
      ),
    };
  }, [graph, language]);
  const filteredFiles =
    mapGraph?.files.filter((f) => f.id.toLowerCase().includes(query.toLowerCase())) ?? [];

  return (
    <div className="app-shell">
      <nav className="rail" aria-label="Studio navigation">
        <div className="brand-mark" aria-hidden="true">
          <Box size={25} />
        </div>
        {workspaces.map(({ id, name, icon: Icon }) => (
          <button
            className={'rail-item' + (activeView === id ? ' active' : '')}
            key={id}
            title={name}
            aria-label={'Navigate to ' + name}
            aria-current={activeView === id ? 'page' : undefined}
            disabled={blocked || (!graph && id !== 'settings')}
            onClick={() => navigate(id)}
          >
            <Icon size={19} aria-hidden="true" />
          </button>
        ))}
      </nav>
      <div className="workspace">
        <header className="topbar">
          <span className="wordmark">CodeVerse</span>
          <span className="workspace-label">Studio</span>
          <div className="topbar-right">
            <button
              className="secondary small command-launch"
              disabled={blocked}
              onClick={() => setPalette(true)}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <Search size={14} aria-hidden="true" /> Search Studio <kbd>Ctrl K</kbd>
            </button>
            <span className="version">v{version}</span>
          </div>
        </header>
        <div className="page-heading">
          <div>
            <h1>{graph ? 'Architecture Studio' : 'Your codebase, connected.'}</h1>
            {!graph && <p>Explore dependencies, source, and changes locally.</p>}
          </div>
          <button
            className="primary"
            onClick={() => {
              setView('map');
              void open();
            }}
            disabled={blocked || !client.isDesktop}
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
        {activeView === 'settings' ? (
          <main className="studio-page">
            <StudioSettings
              preferences={preferences}
              onChange={(update) => setPreferences((previous) => ({ ...previous, ...update }))}
            />
          </main>
        ) : !graph ? (
          <>
            <Welcome
              busy={busy}
              isDesktop={client.isDesktop}
              onOpen={() => void open()}
              onDemo={showDemo}
            />
            {client.isDesktop && preferences.recent.length > 0 && (
              <section className="studio-page">
                <h2>Recent projects</h2>
                <ProjectList recent={preferences.recent} onOpen={openRecent} />
              </section>
            )}
          </>
        ) : activeView === 'home' ? (
          <main className="studio-page">
            <StudioHome
              graph={graph}
              reviewed={reviewContext?.root === graph.root ? reviewContext : null}
              preferences={preferences}
              onOpen={client.isDesktop && !blocked ? openRecent : undefined}
              onFile={jumpToFile}
              onAudit={() => setView('audit')}
            />
          </main>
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
            <Insights graph={graph} onSelect={jumpToFile} />
            <LanguageCoverage graph={graph} />
            <div className="architecture-controls">
              <div role="group" aria-label="Architecture views" className="view-tabs">
                {(['files', 'clusters', 'symbols'] as const).map((view) => (
                  <button
                    key={view}
                    aria-pressed={activeView === 'map' && mode === view}
                    disabled={reviewBusy}
                    onClick={() => {
                      setMode(view);
                      setView('map');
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
                  aria-pressed={activeView === 'radar'}
                  disabled={reviewBusy}
                  onClick={openRadar}
                >
                  Impact Radar
                </button>
                <button
                  aria-pressed={activeView === 'changes'}
                  disabled={busy || reviewBusy}
                  onClick={() => setView('changes')}
                >
                  Change Intelligence
                </button>
                <button
                  aria-pressed={activeView === 'guardian'}
                  disabled={busy || reviewBusy}
                  onClick={() => setView('guardian')}
                >
                  Architecture Guardian
                </button>
                <button
                  aria-pressed={activeView === 'semantic'}
                  disabled={busy || reviewBusy}
                  onClick={() => setView('semantic')}
                >
                  Semantic Intelligence
                </button>
                <button
                  aria-pressed={activeView === 'audit'}
                  disabled={busy || reviewBusy}
                  onClick={() => setView('audit')}
                >
                  Structural Change Audit
                </button>
              </div>
              <div className="analysis-toggles">
                <label>
                  <input
                    type="checkbox"
                    checked={cyclesOnly}
                    disabled={activeView !== 'map'}
                    onChange={(e) => setCyclesOnly(e.target.checked)}
                  />
                  Cycles only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={impact}
                    disabled={!selected || activeView !== 'map'}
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
            {activeView === 'map' && mode === 'symbols' && (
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
            {activeView === 'audit' ? (
              <Suspense fallback={<p role="status">Loading Structural Change Audit…</p>}>
                <AuditPanel
                  key={graph.root + (graph.snapshotId ?? '')}
                  client={client}
                  demo={demo}
                  run={auditRun}
                  searchRequest={auditSearch}
                  onRun={(result) =>
                    setAudit({ root: graph.root, snapshot: graph.snapshotId, result })
                  }
                  context={reviewContext?.root === graph.root ? reviewContext : null}
                  onBusy={setReviewBusy}
                  onPrepare={async () => {
                    if (watching) await toggleWatching();
                  }}
                  onBaseline={() => setView('changes')}
                />
              </Suspense>
            ) : activeView === 'semantic' ? (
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
                  onBaseline={() => setView('changes')}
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
            ) : activeView === 'guardian' ? (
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
                  onBaseline={() => setView('changes')}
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
            ) : activeView === 'changes' ? (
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
            ) : activeView === 'radar' ? (
              <ImpactRadar
                graph={graph}
                seeds={radarSeeds}
                onSeeds={(files) => {
                  setChangeRoot(graph.root);
                  setChangedFiles(files);
                }}
                onOpen={jumpToFile}
                onSave={client.saveReport}
              />
            ) : (
              <>
                {visibleTabs.length > 0 && (
                  <div className="source-tabs" role="group" aria-label="Open source tabs">
                    {visibleTabs.map((file) => (
                      <div key={file} className="source-tab">
                        <button
                          aria-label={'Open source tab ' + file}
                          aria-pressed={selected === file}
                          onClick={() => selectFile(file)}
                        >
                          {file.split('/').at(-1)}
                        </button>
                        <button
                          aria-label={'Close source tab ' + file}
                          onClick={() => {
                            const remaining = visibleTabs.filter((item) => item !== file);
                            setSourceTabs({ root: graph.root, files: remaining });
                            if (selected === file) setSelected(remaining.at(-1) ?? null);
                          }}
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    {selected && (
                      <button
                        className="secondary small"
                        aria-pressed={preferences.bookmarks.some(
                          (entry) => entry.root === graph.root && entry.file === selected,
                        )}
                        onClick={() => toggleBookmark(selected)}
                      >
                        <Bookmark size={14} aria-hidden="true" /> Bookmark source
                      </button>
                    )}
                  </div>
                )}
                <div
                  className={
                    'explorer-body' +
                    (preferences.panels.showExplorer ? '' : ' without-explorer') +
                    (preferences.panels.showInspector ? '' : ' without-inspector')
                  }
                  style={
                    {
                      '--explorer-width': preferences.panels.explorer + 'px',
                      '--inspector-width': preferences.panels.inspector + 'px',
                    } as CSSProperties
                  }
                >
                  {preferences.panels.showExplorer && (
                    <FileExplorer
                      files={filteredFiles}
                      query={query}
                      setQuery={setQuery}
                      selected={selected}
                      setSelected={selectFile}
                      demo={demo}
                    />
                  )}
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
                        <label className="language-select">
                          Language
                          <select
                            value={language}
                            onChange={(event) => {
                              setLanguage(event.target.value);
                              setFocus(null);
                              setSelected(null);
                            }}
                          >
                            <option value="">All</option>
                            {[...new Set(graph.files.map((file) => evidenceLanguage(file.id)))]
                              .sort()
                              .map((name) => (
                                <option key={name}>{name}</option>
                              ))}
                          </select>
                        </label>
                        <span className="map-legend">
                          <i /> Static imports
                        </span>
                      </div>
                    </div>
                    <DependencyGraph
                      graph={mapGraph ?? graph}
                      query={query}
                      focus={focus}
                      selected={selected}
                      onSelect={selectFile}
                      theme={preferences.theme}
                      options={options}
                      onDrill={(group) => {
                        setMode('files');
                        setQuery(group === '.' ? '' : group + '/');
                      }}
                      onExport={client.saveSvg ? exportSvg : undefined}
                    />
                  </section>
                  {preferences.panels.showInspector && (
                    <FileInspector
                      graph={graph}
                      selected={selected}
                      focus={focus}
                      setSelected={selectFile}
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
                  )}
                </div>
              </>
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
                No supported source files found. Choose a folder with UTF-8 JavaScript, TypeScript,
                Python, or Rust files.
              </div>
            )}
          </main>
        )}
        <footer className="statusbar">
          <span>
            <span className="status-dot" />
            {busy ? 'Analyzing locally' : 'Local analysis'}
            <span className="footer-divider">/</span>Static dependencies and source evidence
          </span>
          <span>No accounts · No uploads</span>
        </footer>
      </div>
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  );
}
