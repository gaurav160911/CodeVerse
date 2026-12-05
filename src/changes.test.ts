import { describe, it, expect } from 'vitest';
import { architectureDiff, changeReport } from './changes';
import { demoReview } from './demo-review';
import type { RepositoryGraph } from './types';
const copy = () => structuredClone(demoReview);
describe('architecture change intelligence', () => {
  it('keeps deleted-file importers even when they are also changed seeds', () => {
    const diff = architectureDiff(demoReview.baseline, demoReview.current);
    expect(diff.files).toContainEqual({ path: 'src/deprecated.ts', status: 'deleted' });
    expect(diff.files).toContainEqual({ path: 'src/app.ts', status: 'modified' });
    expect(diff.removed).toHaveLength(1);
    expect(diff.added).toHaveLength(0);
    expect(diff.deletedImpact.rows.map((r) => r.file)).toContain('src/app.ts');
    expect(diff.deletedImpact.trace('src/app.ts')[0]).toMatchObject({
      target: 'src/deprecated.ts',
      evidence: { line: 1 },
    });
  });
  it('compares cycle membership rather than generated IDs or input ordering', () => {
    const before = copy().baseline,
      after = structuredClone(before);
    before.cycles = [{ id: 'old-id', files: ['src/app.ts', 'src/types.ts'] }];
    after.cycles = [{ id: 'new-id', files: ['src/types.ts', 'src/app.ts'] }];
    let diff = architectureDiff(before, after);
    expect(diff.addedCycles).toEqual([]);
    expect(diff.removedCycles).toEqual([]);
    after.cycles.push({ id: 'introduced', files: ['src/lib/format.ts'] });
    diff = architectureDiff(before, after);
    expect(diff.addedCycles.map((c) => c.id)).toEqual(['introduced']);
  });
  it('detects resolution/type changes and seeds importers for config-only changes', () => {
    const before: RepositoryGraph = {
      name: 'fixture',
      root: 'local',
      files: ['entry.ts', 'app.ts', 'old.ts', 'new.ts'].map((id) => ({
        id,
        language: 'typescript',
        bytes: 1,
        contentHash: 'same',
      })),
      dependencies: [
        {
          source: 'entry.ts',
          target: 'app.ts',
          specifier: './app',
          kind: 'internal',
          typeOnly: false,
        },
        {
          source: 'app.ts',
          target: 'old.ts',
          specifier: '@/service',
          kind: 'internal',
          typeOnly: true,
        },
      ],
      cycles: [],
      warnings: [],
      symbols: [],
      symbolRelations: [],
    };
    const after = structuredClone(before);
    after.dependencies[1] = { ...after.dependencies[1], target: 'new.ts', typeOnly: false };
    const diff = architectureDiff(before, after);
    expect(diff.files).toEqual([]);
    expect(diff.added).toHaveLength(1);
    expect(diff.removed).toHaveLength(1);
    expect(diff.afterImpact.rows.map((r) => r.file)).toEqual(['entry.ts']);
  });
  it('ignores CRLF-only content differences but retains actual content changes', () => {
    const before = copy().current,
      after = structuredClone(before);
    before.files[0].normalizedHash = 'normalized';
    after.files[0] = {
      ...after.files[0],
      normalizedHash: 'normalized',
      contentHash: 'different',
      bytes: 999,
    };
    expect(architectureDiff(before, after).files).toHaveLength(0);
    after.files[0].normalizedHash = 'changed';
    expect(architectureDiff(before, after).files).toHaveLength(1);
  });
  it('exports proof and coverage without absolute roots, raw warnings or unsafe Markdown', () => {
    const review = copy();
    review.current.root = 'C:/private/root';
    review.current.name = '<script>private</script>';
    review.current.warnings = ['secret diagnostic root'];
    const json = changeReport(review, 'json');
    const data = JSON.parse(json);
    expect(data.deletedFileEvidence[0].trace[0].evidence.line).toBe(1);
    expect(data.coverage.currentWarnings).toBe(1);
    expect(json).not.toContain('C:/private/root');
    expect(json).not.toContain('secret diagnostic');
    const md = changeReport(review, 'md');
    expect(md).toContain('&lt;script&gt;');
    expect(md).not.toContain('<script>');
    expect(md).toContain('src/deprecated.ts');
  });
  it('bounds report lists while retaining full totals', () => {
    const review = copy();
    review.baseline.files = [];
    review.baseline.dependencies = [];
    review.current.files = Array.from({ length: 280 }, (_, i) => ({
      id: `${i}.ts`,
      language: 'typescript',
      bytes: 1,
      contentHash: 'hash',
    }));
    review.current.dependencies = [];
    const data = JSON.parse(changeReport(review, 'json'));
    expect(data.files).toHaveLength(250);
    expect(data.totals.changedFiles).toBe(280);
    expect(data.truncated).toBe(true);
  });
});
