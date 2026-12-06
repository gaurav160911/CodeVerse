import { FolderOpen } from 'lucide-react';
import type { RepositoryGraph } from '../types';
import type { ReviewedContext } from '../guardian';
import { defaultPanels, type StudioPreferences } from '../studio';
import { Insights, LanguageCoverage } from './Insights';

export function StudioHome({
  graph,
  reviewed,
  preferences,
  onOpen,
  onFile,
  onAudit,
}: {
  graph: RepositoryGraph;
  reviewed: ReviewedContext | null;
  preferences: StudioPreferences;
  onOpen?: (root: string) => void;
  onFile: (file: string) => void;
  onAudit: () => void;
}) {
  const bookmarks = preferences.bookmarks.filter((entry) => entry.root === graph.root);
  return (
    <section className="studio-home" aria-labelledby="dashboard-title">
      <h2 id="dashboard-title">Repository dashboard</h2>
      <p>
        {graph.files.length} source files · {graph.dependencies.length} dependency entries ·{' '}
        {graph.warnings.length} scan warnings
      </p>
      {graph.snapshotId && (
        <p>
          Snapshot <code>{graph.snapshotId}</code>
        </p>
      )}
      {reviewed && (
        <p>
          Reviewed Git commit <code>{reviewed.commit}</code>
        </p>
      )}
      <Insights graph={graph} onSelect={onFile} />
      <LanguageCoverage graph={graph} />
      <div className="studio-home-columns">
        <section>
          <h3>Recent projects</h3>
          <ProjectList recent={preferences.recent} onOpen={onOpen} />
        </section>
        <section>
          <h3>Source bookmarks</h3>
          {bookmarks.length ? (
            <ul>
              {bookmarks.map(({ file }) => (
                <li key={file}>
                  <button
                    className="text-button"
                    disabled={!graph.files.some((entry) => entry.id === file)}
                    onClick={() => onFile(file)}
                  >
                    {file}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Bookmark a source file from its open tab.</p>
          )}
        </section>
        <section>
          <h3>Run your first audit</h3>
          <p>
            Review a full Git commit in Change Intelligence, then approve the policy fingerprints in
            the audit workbench. Select a finding to read the matching source snapshot.
          </p>
          <button className="secondary small" onClick={onAudit}>
            Open audit workbench
          </button>
        </section>
      </div>
    </section>
  );
}

export function ProjectList({
  recent,
  onOpen,
}: {
  recent: StudioPreferences['recent'];
  onOpen?: (root: string) => void;
}) {
  if (!onOpen || recent.length === 0) return <p>Open a local folder to add it here.</p>;
  return (
    <ul className="studio-recent">
      {recent.map((project) => (
        <li key={project.root}>
          <button className="secondary small" onClick={() => onOpen(project.root)}>
            <FolderOpen size={15} aria-hidden="true" /> {project.name}
          </button>
          <code>{project.root}</code>
        </li>
      ))}
    </ul>
  );
}

export function StudioSettings({
  preferences,
  onChange,
}: {
  preferences: StudioPreferences;
  onChange: (update: Partial<StudioPreferences>) => void;
}) {
  const { panels } = preferences;
  return (
    <section className="studio-settings" aria-labelledby="settings-title">
      <h2 id="settings-title">Studio settings</h2>
      <fieldset>
        <legend>Appearance</legend>
        <label>
          Theme{' '}
          <select
            value={preferences.theme}
            onChange={(e) => onChange({ theme: e.target.value === 'light' ? 'light' : 'dark' })}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>Explorer layout</legend>
        <label>
          <input
            type="checkbox"
            checked={panels.showExplorer}
            onChange={(e) => onChange({ panels: { ...panels, showExplorer: e.target.checked } })}
          />{' '}
          Show file explorer
        </label>
        <label>
          <input
            type="checkbox"
            checked={panels.showInspector}
            onChange={(e) => onChange({ panels: { ...panels, showInspector: e.target.checked } })}
          />{' '}
          Show inspector
        </label>
        <label>
          Explorer width{' '}
          <input
            type="range"
            min="160"
            max="390"
            value={panels.explorer}
            onChange={(e) => onChange({ panels: { ...panels, explorer: e.target.valueAsNumber } })}
          />
        </label>
        <label>
          Inspector width{' '}
          <input
            type="range"
            min="160"
            max="560"
            value={panels.inspector}
            onChange={(e) => onChange({ panels: { ...panels, inspector: e.target.valueAsNumber } })}
          />
        </label>
        <button className="secondary small" onClick={() => onChange({ panels: defaultPanels })}>
          Reset layout
        </button>
      </fieldset>
      <fieldset>
        <legend>Local history</legend>
        <p>Studio keeps theme, layout, recent folders, and bookmarks on this device.</p>
        <button
          className="secondary small"
          onClick={() => onChange({ recent: [], bookmarks: [] })}
          disabled={!preferences.recent.length && !preferences.bookmarks.length}
        >
          Clear project history and bookmarks
        </button>
      </fieldset>
      <p>
        <kbd>Ctrl</kbd> + <kbd>K</kbd> opens search. On macOS, use <kbd>⌘</kbd> + <kbd>K</kbd>.
      </p>
    </section>
  );
}
