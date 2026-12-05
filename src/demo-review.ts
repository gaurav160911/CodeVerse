import data from './demo-review.json';
import { client } from './client';
import type { RepositoryClient, ReviewComparison } from './types';
export const demoReview = data.review as ReviewComparison;
/** Immutable example generated from a real local Git fixture; never resolves live refs. */
export const demoReviewClient: RepositoryClient = {
  isDesktop: false,
  open: async () => null,
  rescan: async () => demoReview.current,
  preview: async () => '',
  inspectBaseline: async (revision) => {
    if (!['HEAD', 'bundled-baseline', demoReview.baselineCommit.commit].includes(revision.trim()))
      throw new Error('The read-only example contains one baseline. Use HEAD or bundled-baseline.');
    return { ...demoReview.baselineCommit, requested: revision };
  },
  compareBaseline: async (commit) => {
    if (commit !== demoReview.baselineCommit.commit)
      throw new Error('Review the bundled baseline first');
    return demoReview;
  },
  reviewSource: async (reviewId, side, id) => {
    if (reviewId !== demoReview.id) throw new Error('Unknown example review');
    const content = (data.sources[side] as Record<string, string>)[id];
    if (content === undefined) throw new Error('File is outside the example manifest');
    const file = (side === 'baseline' ? demoReview.baseline : demoReview.current).files.find(
      (f) => f.id === id,
    );
    if (!file) throw new Error('File is outside the example manifest');
    return { content, contentHash: file.contentHash ?? '', changedSinceScan: false };
  },
  cancel: async () => {},
  saveReviewReport: client.saveReviewReport,
};
