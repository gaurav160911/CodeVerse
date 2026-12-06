import { useMemo, useState } from 'react';
import { architectureDiff, changeReport } from '../changes';
import type { RepositoryClient, ReviewComparison } from '../types';
import { ImpactEvidence } from './ImpactEvidence';
import { ReviewSource, type ReviewSourceTarget } from './ReviewSource';
export function ChangeReview({
  review,
  client,
  stale,
}: {
  review: ReviewComparison;
  client: RepositoryClient;
  stale: boolean;
}) {
  const diff = useMemo(() => architectureDiff(review.baseline, review.current), [review]);
  const [view, setView] = useState('files'),
    [query, setQuery] = useState(''),
    [side, setSide] = useState<'baseline' | 'current' | 'deleted'>('current');
  const [chosen, setChosen] = useState(''),
    [source, setSource] = useState<ReviewSourceTarget | null>(null),
    [notice, setNotice] = useState(''),
    [saving, setSaving] = useState(false);
  const [compareSource, setCompareSource] = useState(false);
  const sourceOnBoth =
    source &&
    review.baseline.files.some((entry) => entry.id === source.file) &&
    review.current.files.some((entry) => entry.id === source.file);
  const impact =
    side === 'deleted'
      ? diff.deletedImpact
      : side === 'baseline'
        ? diff.beforeImpact
        : diff.afterImpact;
  const results = impact.rows.filter((row) => row.file.toLowerCase().includes(query.toLowerCase()));
  const selected = results.find((row) => row.file === chosen) ?? results[0];
  const graph = side !== 'current' ? review.baseline : review.current;
  async function save(format: 'md' | 'json') {
    setSaving(true);
    try {
      const saved = await (client.saveReviewReport ?? client.saveReport)?.(
        changeReport(review, format),
        format,
      );
      setNotice(saved ? 'Review report saved' : 'Export cancelled');
    } catch (error) {
      setNotice(`Export failed: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  }
  const matchingFiles = diff.files.filter((f) =>
    f.path.toLowerCase().includes(query.toLowerCase()),
  );
  const edges = [
    ...diff.added.map((edge) => ({ edge, status: 'added' })),
    ...diff.removed.map((edge) => ({ edge, status: 'removed' })),
  ].filter(({ edge }) =>
    `${edge.source} ${edge.target ?? edge.specifier}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="change-review">
      <div className="review-comparison">
        <div>
          <span className="eyebrow">REVIEWED BASELINE</span>
          <strong title={review.baselineCommit.commit}>
            {review.baselineCommit.commit.slice(0, 12)}
          </strong>
          <p>{review.baselineCommit.subject}</p>
        </div>
        <span className="review-arrow">→</span>
        <div>
          <span className="eyebrow">WORKING TREE</span>
          <strong>Current files</strong>
          <p>Staged, unstaged and untracked source</p>
        </div>
        <div className="review-export">
          <button
            className="secondary small"
            disabled={saving || !(client.saveReviewReport ?? client.saveReport)}
            onClick={() => void save('md')}
          >
            Export review
          </button>
          <button
            className="secondary small"
            disabled={saving || !(client.saveReviewReport ?? client.saveReport)}
            onClick={() => void save('json')}
          >
            Review JSON
          </button>
        </div>
      </div>
      {notice && (
        <p role="status" className="review-notice">
          {notice}
        </p>
      )}
      {stale && (
        <p className="review-warning">
          The explorer has a newer snapshot. This review remains historical; compare again to
          refresh its source access.
        </p>
      )}
      <div className="review-metrics">
        {[
          [diff.files.length, 'changed source files'],
          [diff.added.length, 'added dependencies'],
          [diff.removed.length, 'removed dependencies'],
          [diff.addedCycles.length, 'new cycle groups'],
        ].map(([value, label]) => (
          <div key={label}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <p className="review-coverage">
        Coverage: {review.baseline.files.length} baseline / {review.current.files.length} current
        files.{' '}
        {review.baseline.warnings.length + review.current.warnings.length + review.warnings.length}{' '}
        warnings. {diff.unknownHashes} missing content hashes. Static changes do not predict runtime
        failures.
      </p>
      {review.warnings.map((warning, i) => (
        <p key={i} className="review-warning">
          {warning}
        </p>
      ))}
      <div className="review-tabs" role="group" aria-label="Change review views">
        {[
          ['files', 'Files'],
          ['dependencies', 'Dependencies'],
          ['cycles', 'Cycle changes'],
          ['impact', 'Impact evidence'],
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={view === id}
            onClick={() => {
              setView(id);
              setQuery('');
            }}
          >
            {label}
          </button>
        ))}
        <input
          aria-label="Search review results"
          placeholder="Search this view…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {view === 'files' && (
        <div className="review-list" aria-label="Changed source files">
          {matchingFiles.slice(0, 250).map((file) => (
            <button
              key={file.path}
              aria-label={`${file.status === 'deleted' ? 'removed' : file.status} ${file.path}`}
              onClick={() =>
                setSource({
                  side: file.status === 'deleted' ? 'baseline' : 'current',
                  file: file.path,
                })
              }
            >
              <span className={`change-status ${file.status}`}>
                {file.status === 'deleted' ? 'removed' : file.status}
              </span>
              <strong>{file.path}</strong>
              <small>
                {file.status === 'deleted' ? 'Read committed source' : 'Read current source'}
              </small>
            </button>
          ))}
          {!matchingFiles.length && (
            <p>
              No changed source files match. Configuration-only changes can still change
              dependencies.
            </p>
          )}
          {matchingFiles.length > 250 && <p>Showing 250 files; narrow the search.</p>}
          <details>
            <summary>
              {review.changes.length} Git changed paths, including files outside analysis
            </summary>
            {review.changes.slice(0, 250).map((change, i) => (
              <p key={i}>
                <code>{change.status}</code> {change.path}
              </p>
            ))}
            {review.changes.length > 250 && <p>Only the first 250 Git paths are shown.</p>}
          </details>
        </div>
      )}
      {view === 'dependencies' && (
        <div className="review-list" aria-label="Changed dependencies">
          {edges.slice(0, 250).map(({ edge, status }, i) => (
            <button
              key={i}
              onClick={() =>
                setSource({
                  side: status === 'removed' ? 'baseline' : 'current',
                  file: edge.source,
                  line: edge.evidence?.[0]?.line,
                })
              }
            >
              <span className={`change-status ${status}`}>{status}</span>
              <strong>
                {edge.source} → {edge.target ?? edge.specifier}
              </strong>
              <small>
                {edge.kind} · {edge.typeOnly ? 'type-only' : 'value / unclassified'}
              </small>
            </button>
          ))}
          {!edges.length && <p>No dependency differences match this view.</p>}
          {edges.length > 250 && <p>Showing 250 dependency changes; narrow the search.</p>}
        </div>
      )}
      {view === 'cycles' && (
        <div className="review-cycle-grid">
          {[
            ['Introduced groups', diff.addedCycles],
            ['Removed groups', diff.removedCycles],
          ].map(([label, cycles]) => (
            <section key={String(label)}>
              <h3>{String(label)}</h3>
              {(cycles as typeof diff.addedCycles)
                .filter((c) => c.files.join(' ').toLowerCase().includes(query.toLowerCase()))
                .slice(0, 100)
                .map((c) => (
                  <div className="cycle-review-card" key={c.id}>
                    {c.files.map((file) => (
                      <button
                        key={file}
                        onClick={() =>
                          setSource({
                            side: label === 'Introduced groups' ? 'current' : 'baseline',
                            file,
                          })
                        }
                      >
                        {file}
                      </button>
                    ))}
                  </div>
                ))}
              {!(cycles as typeof diff.addedCycles).length && <p>No groups.</p>}
            </section>
          ))}
        </div>
      )}
      {view === 'impact' && (
        <>
          <div className="review-impact-policy">
            <label>
              Evidence snapshot{' '}
              <select
                aria-label="Impact snapshot"
                value={side}
                onChange={(e) => {
                  setSide(e.target.value as typeof side);
                  setChosen('');
                }}
              >
                <option value="current">Current importers</option>
                <option value="baseline">Baseline importers, including deleted-file impact</option>
                <option value="deleted">Deleted-file importers (baseline)</option>
              </select>
            </label>
            <p>
              Seeds include content changes and sources with changed dependencies. Baseline paths
              remain valid evidence for removed files. Removed importers may also appear.
            </p>
          </div>
          <div className="review-impact">
            <div className="review-impact-results" aria-label="Review impact results">
              {results.slice(0, 250).map((row) => (
                <button
                  key={row.file}
                  aria-pressed={selected?.file === row.file}
                  onClick={() => setChosen(row.file)}
                >
                  <strong>{row.file}</strong>
                  <small>
                    {row.distance} hops · {row.evidenceKind}
                  </small>
                </button>
              ))}
              {!results.length && <p>No importers match in this snapshot.</p>}
              {results.length > 250 && <p>Showing 250; narrow the search.</p>}
            </div>
            <ImpactEvidence
              graph={graph}
              analysis={impact}
              row={selected}
              onOpen={(file, line) =>
                setSource({ side: side === 'current' ? 'current' : 'baseline', file, line })
              }
            />
          </div>
        </>
      )}
      {source && (
        <>
          {sourceOnBoth && (
            <button
              className="secondary small compare-source-toggle"
              aria-pressed={compareSource}
              onClick={() => setCompareSource(!compareSource)}
            >
              Compare source side by side
            </button>
          )}
          {compareSource && sourceOnBoth ? (
            <section aria-label="Side-by-side source comparison">
              <button
                className="secondary small"
                onClick={() => {
                  setSource(null);
                  setCompareSource(false);
                }}
              >
                Close source
              </button>
              <div className="source-compare">
                {(['baseline', 'current'] as const).map((side) => (
                  <ReviewSource
                    key={side}
                    client={client}
                    reviewId={review.id}
                    target={{
                      file: source.file,
                      side,
                      line: side === source.side ? source.line : undefined,
                    }}
                  />
                ))}
              </div>
            </section>
          ) : (
            <ReviewSource
              client={client}
              reviewId={review.id}
              target={source}
              onClose={() => {
                setSource(null);
                setCompareSource(false);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
