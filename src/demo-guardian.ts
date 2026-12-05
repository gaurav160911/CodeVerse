import data from './demo-guardian.json';
import { demoReview, demoReviewClient } from './demo-review';
import { client } from './client';
import type { RepositoryClient } from './types';
import type { GuardianReport } from './guardian';
export const demoGuardian = data as GuardianReport;
export const demoGuardianClient: RepositoryClient = {
  ...demoReviewClient,
  runGuardian: async () => ({
    id: 'bundled-guardian',
    current: demoReview.current,
    report: demoGuardian,
  }),
  guardianSource: async (runId, id) => {
    if (runId !== 'bundled-guardian') throw new Error('Unknown example check');
    return demoReviewClient.reviewSource!(demoReview.id, 'current', id);
  },
  saveGuardianReport: client.saveGuardianReport,
};
