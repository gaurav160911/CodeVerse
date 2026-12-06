import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { RepositoryClient, RepositoryGraph, ScanProgress, CheckedPreview } from './types';

async function saveLocalReport(
  content: string,
  format: 'md' | 'json',
  reportKind: 'impact' | 'review' | 'guardian' | 'semantic' | 'audit',
) {
  if (isTauri()) return invoke<boolean>('save_report', { content, format, reportKind });
  const url = URL.createObjectURL(
    new Blob([content], {
      type: format === 'json' ? 'application/json' : 'text/markdown;charset=utf-8',
    }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `codeverse-${reportKind}.${format}`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export const client: RepositoryClient = {
  isDesktop: isTauri(),
  open: (requestId = crypto.randomUUID(), recentRoot) =>
    invoke<RepositoryGraph | null>('open_repository', {
      requestId,
      recentRoot: recentRoot ?? null,
    }),
  rescan: (requestId = crypto.randomUUID()) =>
    invoke<RepositoryGraph>('rescan_repository', { requestId }),
  preview: (id) => invoke<string>('read_file', { id }),
  previewInfo: (id) => invoke<CheckedPreview>('read_preview', { id }),
  runGuardian: (requestId, baselineToken) =>
    invoke('run_guardian', { requestId, baselineToken: baselineToken ?? null }),
  guardianSource: (runId, id) => invoke('read_guardian_source', { runId, id }),
  saveGuardianReport: (content, format) => saveLocalReport(content, format, 'guardian'),
  runSemantics: (requestId, baselineToken) =>
    invoke('run_semantics', { requestId, baselineToken: baselineToken ?? null }),
  semanticSource: (reviewId, side, id) =>
    invoke('read_semantic_source', { runId: reviewId, side, id }),
  saveSemanticReport: (content, format) => saveLocalReport(content, format, 'semantic'),
  inspectAuditPolicy: (baselineToken) =>
    invoke('inspect_audit_policy', { baselineToken: baselineToken ?? null }),
  runAudit: (requestId, scope) => invoke('run_audit', { requestId, scope }),
  auditSource: (runId, side, id) => invoke('read_audit_source', { runId, side, id }),
  saveAuditReport: (content, format) => saveLocalReport(content, format, 'audit'),
  inspectBaseline: (revision, requestId) => invoke('inspect_baseline', { revision, requestId }),
  compareBaseline: (commit, requestId) => invoke('compare_baseline', { commit, requestId }),
  reviewSource: (reviewId, side, id) => invoke('read_review_source', { reviewId, side, id }),
  cancel: (requestId) => invoke('cancel_scan', { requestId }),
  setWatching: (enabled) => invoke('set_watching', { enabled }),
  subscribe: async (handler) => {
    const progress = await listen<ScanProgress>('scan-progress', ({ payload }) =>
      handler({ type: 'progress', payload }),
    );
    try {
      const changed = await listen<{ root: string; error: string | null }>(
        'repository-changed',
        ({ payload }) => handler({ type: 'changed', payload }),
      );
      return () => {
        progress();
        changed();
      };
    } catch (error) {
      progress();
      throw error;
    }
  },
  saveSvg: async (svg) => {
    if (isTauri()) return invoke<boolean>('save_svg', { svg });
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'codeverse-architecture.svg';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  },
  saveReport: (content, format) => saveLocalReport(content, format, 'impact'),
  saveReviewReport: (content, format) => saveLocalReport(content, format, 'review'),
};
