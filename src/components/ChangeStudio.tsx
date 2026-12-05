import { useEffect, useRef, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import type {
  BaselineCandidate,
  RepositoryClient,
  RepositoryGraph,
  ReviewComparison,
  ScanProgress,
} from '../types';
import { ChangeReview } from './ChangeReview';
import { demoReviewClient } from '../demo-review';

export function ChangeStudio({
  client: configuredClient,
  demo = false,
  graph,
  onBusy,
  onCompared,
  onPrepare,
  onReviewed,
}: {
  client: RepositoryClient;
  demo?: boolean;
  graph: RepositoryGraph;
  onBusy: (busy: boolean) => void;
  onCompared: (graph: RepositoryGraph) => void;
  onPrepare: () => Promise<void>;
  onReviewed?: (review: ReviewComparison) => void;
}) {
  const client = demo ? demoReviewClient : configuredClient;
  const [revision, setRevision] = useState('HEAD'),
    [candidate, setCandidate] = useState<BaselineCandidate | null>(null),
    [review, setReview] = useState<ReviewComparison | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState<ScanProgress | null>(null);
  const request = useRef<string | null>(null),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    let off: (() => void) | undefined,
      disposed = false;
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
        if (!disposed) setError(`Progress unavailable: ${String(reason)}`);
      });
    return () => {
      mounted.current = false;
      disposed = true;
      off?.();
      if (request.current) void client.cancel?.(request.current).catch(() => {});
    };
  }, [client]);
  async function run(compare: boolean) {
    if (request.current) return;
    const id = crypto.randomUUID();
    request.current = id;
    setBusy(true);
    onBusy(true);
    setError('');
    setProgress(null);
    try {
      await onPrepare();
      if (compare && candidate && client.compareBaseline) {
        const result = await client.compareBaseline(candidate.commit, id);
        if (mounted.current) {
          setReview(result);
          setCandidate(null);
          onCompared(result.current);
          onReviewed?.(result);
        }
      } else if (client.inspectBaseline) {
        setCandidate(null);
        const result = await client.inspectBaseline(revision, id);
        if (mounted.current) setCandidate(result);
      }
    } catch (reason) {
      if (mounted.current)
        setError(
          String(reason) === 'Scan cancelled'
            ? 'Review cancelled. Previous results are preserved.'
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
  return (
    <section className="change-studio" aria-label="Change Intelligence">
      <header className="studio-heading">
        <div>
          <span className="eyebrow">CHANGE WITH EVIDENCE</span>
          <h2>
            <GitCompareArrows size={25} /> Change Intelligence
          </h2>
          <p>Review a committed baseline against the files on your machine.</p>
        </div>
        <span className="studio-local">Local Git objects · No checkout · No uploads</span>
      </header>
      <div className="baseline-controls">
        <label>
          Baseline branch, tag or commit
          <input
            aria-label="Baseline revision"
            value={revision}
            disabled={busy}
            maxLength={256}
            onChange={(e) => {
              setRevision(e.target.value);
              setCandidate(null);
            }}
            placeholder="HEAD, main or a commit ID"
          />
        </label>
        <button
          className="secondary"
          disabled={busy || !revision.trim() || !client.inspectBaseline}
          onClick={() => void run(false)}
        >
          Review baseline
        </button>
        {busy && (
          <button
            className="secondary"
            onClick={() =>
              void client.cancel?.(request.current!).catch((reason) => setError(String(reason)))
            }
          >
            Cancel review
          </button>
        )}
      </div>
      <p className="baseline-note">
        Automatic refresh pauses for a review. The comparison reads current files, including
        uncommitted changes. It never changes your branch, index or source.
      </p>
      {!client.inspectBaseline && (
        <p className="review-warning">
          Git comparison requires the desktop app and a local Git repository.
        </p>
      )}
      {error && (
        <p role="alert" className="review-warning">
          {error}
        </p>
      )}
      {busy && (
        <div className="review-progress" role="status">
          <b>{progress?.phase ?? 'Reading local Git metadata…'}</b>
          <span>{progress?.currentFile ?? ''}</span>
          {progress?.total ? (
            <progress
              aria-label="Review progress"
              value={progress.completed}
              max={progress.total}
            />
          ) : (
            <progress aria-label="Review progress" />
          )}
        </div>
      )}
      {candidate && (
        <div className="baseline-candidate">
          <span className="eyebrow">CONFIRM THE COMMIT YOU WANT TO COMPARE</span>
          <h3>{candidate.subject || 'Untitled commit'}</h3>
          <code>{candidate.commit}</code>
          <p>
            Resolved from {candidate.requested}. This exact commit stays pinned if that branch
            moves.
          </p>
          <button
            className="primary"
            disabled={busy || !client.compareBaseline}
            onClick={() => void run(true)}
          >
            Compare this commit
          </button>
        </div>
      )}
      {review ? (
        <ChangeReview
          key={review.id}
          review={review}
          client={client}
          stale={review.current.snapshotId !== graph.snapshotId}
        />
      ) : (
        !candidate &&
        !busy && (
          <div className="studio-empty">
            <GitCompareArrows size={40} />
            <h3>Know what changed in the architecture.</h3>
            <p>
              Choose a local baseline to inspect added and removed dependencies, new circular groups
              and importers of deleted files. Review the resolved commit before analysis.
            </p>
          </div>
        )
      )}
    </section>
  );
}
