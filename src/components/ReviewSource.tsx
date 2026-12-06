import { useEffect, useState } from 'react';
import type { CheckedPreview, RepositoryClient } from '../types';
import { SourcePreview } from './SourcePreview';
export interface ReviewSourceTarget {
  side: 'baseline' | 'current';
  file: string;
  line?: number;
}
export function ReviewSource({
  client,
  reviewId,
  target,
  onClose,
  reader,
  freshnessAction = 'Compare again',
}: {
  client: RepositoryClient;
  reviewId: string;
  target: ReviewSourceTarget;
  onClose?: () => void;
  reader?: RepositoryClient['reviewSource'];
  freshnessAction?: string;
}) {
  const load = reader ?? client.reviewSource;
  const [preview, setPreview] = useState<CheckedPreview | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    setPreview(null);
    setError('');
    load?.(reviewId, target.side, target.file)
      .then((result) => {
        if (!disposed) setPreview(result);
      })
      .catch((reason) => {
        if (!disposed) setError(String(reason));
      });
    return () => {
      disposed = true;
    };
  }, [load, reviewId, target.side, target.file]);
  return (
    <section
      className="review-source"
      aria-label={onClose ? 'Review source' : target.side + ' source'}
    >
      <header>
        <div>
          <span className="eyebrow">
            {target.side === 'baseline' ? 'COMMITTED BASELINE' : 'CURRENT SNAPSHOT'}
          </span>
          <h3>{target.file}</h3>
        </div>
        {onClose && (
          <button className="secondary small" onClick={onClose}>
            Close source
          </button>
        )}
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !load ? (
        <p>Source access is unavailable for this client.</p>
      ) : !preview ? (
        <p role="status">Reading evidence source…</p>
      ) : (
        <>
          {preview.changedSinceScan && (
            <p className="stale-preview">
              Source changed after analysis. {freshnessAction} before relying on these evidence
              lines.
            </p>
          )}
          <SourcePreview
            file={target.file}
            content={preview.content}
            jumpLine={preview.changedSinceScan ? null : target.line}
          />
        </>
      )}
    </section>
  );
}
