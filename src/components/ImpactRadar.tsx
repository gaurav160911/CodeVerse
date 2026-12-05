import { useMemo, useState } from 'react';
import { Download, Radar, Search, TriangleAlert } from 'lucide-react';
import { analyzeImpact, impactReport } from '../impact';
import type { RepositoryGraph } from '../types';
import { ChangeSetPicker } from './ChangeSetPicker';
import { ImpactEvidence } from './ImpactEvidence';
interface Props {
  graph: RepositoryGraph;
  seeds: string[];
  onSeeds: (files: string[]) => void;
  onOpen: (file: string, line?: number) => void;
  onSave?: (content: string, format: 'md' | 'json') => Promise<boolean>;
}
export function ImpactRadar({ graph, seeds, onSeeds, onOpen, onSave }: Props) {
  const [includeTypes, setIncludeTypes] = useState(true);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const analysis = useMemo(
    () => analyzeImpact(graph, seeds, includeTypes),
    [graph, seeds, includeTypes],
  );
  const matches = analysis.rows.filter(
    (row) =>
      row.file.toLowerCase().includes(query.toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'direct' && row.distance === 1) ||
        (filter === 'transitive' && row.distance > 1) ||
        (filter === 'tests' && row.testCandidate) ||
        (filter === 'cycles' && row.cyclic)),
  );
  const maxPage = Math.max(0, Math.ceil(matches.length / 50) - 1),
    currentPage = Math.min(page, maxPage);
  const visible = matches.slice(currentPage * 50, currentPage * 50 + 50);
  const selected = matches.find((row) => row.file === chosen) ?? matches[0];
  async function save(format: 'md' | 'json') {
    setSaving(true);
    try {
      const saved = await onSave?.(impactReport(graph, analysis, format), format);
      setNotice(saved ? 'Impact report saved' : 'Export cancelled');
    } catch (error) {
      setNotice(`Export failed: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="radar-workspace" aria-label="Impact Radar">
      <div className="radar-intro">
        <div>
          <span className="eyebrow">CHANGE WITH CONTEXT</span>
          <h2>
            <Radar size={23} />
            Impact Radar
          </h2>
          <p>Potential impact, explained by the imports that connect it.</p>
        </div>
        <div className="radar-actions">
          <label>
            <input
              type="checkbox"
              checked={includeTypes}
              onChange={(e) => setIncludeTypes(e.target.checked)}
            />
            Include explicit type-only imports
          </label>
          <button
            className="secondary small"
            disabled={!analysis.roots.length || !onSave || saving}
            onClick={() => void save('md')}
          >
            <Download size={13} />
            Export Markdown
          </button>
          <button
            className="secondary small"
            disabled={!analysis.roots.length || !onSave || saving}
            onClick={() => void save('json')}
          >
            JSON
          </button>
        </div>
      </div>
      {notice && (
        <p className="radar-notice" role="status">
          {notice}
        </p>
      )}
      <div className="radar-counters">
        <div>
          <b>{analysis.roots.length}</b>
          <span>changed files</span>
        </div>
        <div>
          <b>{analysis.rows.length}</b>
          <span>potential importers</span>
        </div>
        <div>
          <b>{analysis.rows.filter((r) => r.evidenceKind === 'value-imports').length}</b>
          <span>value-import routes</span>
        </div>
        <div>
          <b>{analysis.rows.filter((r) => r.testCandidate).length}</b>
          <span>test-path candidates</span>
        </div>
      </div>
      <div className="radar-assumptions">
        <TriangleAlert size={14} />
        <p>
          Static reachability does not predict breakage. Test candidates use file-name conventions;
          CodeVerse does not run them.
          {analysis.coverage.warnings > 0 || analysis.coverage.unresolved > 0
            ? ` Coverage includes ${analysis.coverage.warnings} scan warnings and ${analysis.coverage.unresolved} unresolved imports; additional impact may be missing.`
            : ''}
          {analysis.coverage.unclassifiedEdges > 0
            ? ` ${analysis.coverage.unclassifiedEdges} edges have legacy or missing kind metadata.`
            : ''}
        </p>
      </div>
      {analysis.missingRoots.length > 0 && (
        <p className="radar-missing" role="status">
          Not in the current snapshot: {analysis.missingRoots.join(', ')}. A deleted file needs a
          baseline from before deletion.
        </p>
      )}
      <div className="radar-body">
        <ChangeSetPicker files={graph.files} seeds={seeds} onChange={onSeeds} />
        <section className="impact-results" aria-label="Potentially affected files">
          <div className="panel-title">
            <span>AFFECTED IMPORTERS</span>
            <small>{matches.length}</small>
          </div>
          <div className="radar-result-controls">
            <div className="search-box">
              <Search size={12} />
              <input
                aria-label="Filter affected files"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Filter affected files…"
              />
            </div>
            <select
              aria-label="Impact result filter"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All importers</option>
              <option value="direct">Direct evidence</option>
              <option value="transitive">Transitive evidence</option>
              <option value="tests">Test-path candidates</option>
              <option value="cycles">Cycle members</option>
            </select>
          </div>
          <div className="impact-rows">
            {visible.map((row) => (
              <button
                key={row.file}
                className={selected?.file === row.file ? 'impact-row selected' : 'impact-row'}
                aria-pressed={selected?.file === row.file}
                onClick={() => setChosen(row.file)}
              >
                <strong>{row.file}</strong>
                <span>
                  {row.distance} {row.distance === 1 ? 'hop' : 'hops'}
                  <small>
                    {row.evidenceKind === 'value-imports'
                      ? 'value'
                      : row.evidenceKind === 'type-mediated'
                        ? 'type-mediated'
                        : 'unclassified'}
                    {row.testCandidate ? ' · test path' : ''}
                  </small>
                </span>
              </button>
            ))}
            {!matches.length && (
              <div className="radar-no-results">
                {analysis.roots.length
                  ? 'No static importers match this view. Unsupported or unresolved patterns can still hide relationships.'
                  : 'Choose one or more changed files to begin.'}
              </div>
            )}
          </div>
          <div className="radar-pagination">
            <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
              Previous
            </button>
            <span>
              {matches.length ? currentPage + 1 : 0} / {matches.length ? maxPage + 1 : 0}
            </span>
            <button disabled={currentPage >= maxPage} onClick={() => setPage(currentPage + 1)}>
              Next
            </button>
          </div>
        </section>
        <ImpactEvidence graph={graph} analysis={analysis} row={selected} onOpen={onOpen} />
      </div>
      <div className="radar-snapshot">
        Snapshot {graph.snapshotId?.slice(0, 16) ?? 'metadata unavailable'}
        <span>All evidence refers to the analyzed snapshot. Rescan after edits.</span>
      </div>
    </section>
  );
}
