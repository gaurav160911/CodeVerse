import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { GuardianPanel } from './components/GuardianPanel';
import { demoGuardian, demoGuardianClient } from './demo-guardian';
import { demoReview } from './demo-review';
import type { RepositoryClient } from './types';
const setup = (overrides: Partial<RepositoryClient> = {}) => {
  const client = {
    ...demoGuardianClient,
    saveGuardianReport: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  const onCompared = vi.fn(),
    onBaseline = vi.fn();
  render(
    <GuardianPanel
      client={client}
      graph={demoReview.current}
      context={null}
      onBusy={vi.fn()}
      onCompared={onCompared}
      onPrepare={async () => {}}
      onBaseline={onBaseline}
    />,
  );
  return { client, onCompared, onBaseline };
};
it('shows real engine findings, filters severity, opens exact source and exports the rule snapshot', async () => {
  const { client, onCompared } = setup();
  await userEvent.click(screen.getByRole('button', { name: 'Run architecture checks' }));
  expect(await screen.findByRole('heading', { name: 'Rules need attention' })).toBeVisible();
  expect(onCompared).toHaveBeenCalledWith(demoReview.current);
  expect(
    within(screen.getByLabelText('Architecture findings')).getAllByRole('article'),
  ).toHaveLength(2);
  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Finding severity' }),
    'error',
  );
  expect(
    within(screen.getByLabelText('Architecture findings')).getAllByRole('article'),
  ).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: /src\/app.ts:3/ }));
  expect(await screen.findByLabelText('Source of src/app.ts')).toHaveTextContent('formatCount');
  await userEvent.click(screen.getByRole('button', { name: 'Guardian JSON' }));
  await waitFor(() => expect(client.saveGuardianReport).toHaveBeenCalled());
  const [json] = vi.mocked(client.saveGuardianReport!).mock.calls[0];
  expect(JSON.parse(json).configFingerprint).toBe(demoGuardian.configFingerprint);
  expect(JSON.parse(json).errorCount).toBe(1);
});
it('labels incomplete coverage explicitly and offers baseline review without claiming a pass', async () => {
  const report = {
    ...structuredClone(demoGuardian),
    status: 'incomplete' as const,
    errorCount: 0,
    warningCount: 0,
    totalFindings: 0,
    findings: [],
    coverage: { ...demoGuardian.coverage, unevaluatedRules: ['new-cycles'] },
  };
  const { onBaseline } = setup({
    runGuardian: async () => ({ id: 'incomplete', current: demoReview.current, report }),
  });
  await userEvent.click(screen.getByRole('button', { name: 'Run architecture checks' }));
  expect(await screen.findByRole('heading', { name: 'Check incomplete' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Checks passed' })).not.toBeInTheDocument();
  expect(screen.getByText(/Could not evaluate: new-cycles/)).toBeVisible();
  expect(
    screen.getByRole('checkbox', { name: 'Use reviewed baseline for new-cycle rules' }),
  ).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Review a baseline' }));
  expect(onBaseline).toHaveBeenCalledOnce();
});
it('preserves the prior report when a fresh configuration check fails', async () => {
  const check = vi
    .fn()
    .mockResolvedValueOnce({ id: 'first', current: demoReview.current, report: demoGuardian })
    .mockRejectedValueOnce('Invalid rules JSON');
  setup({ runGuardian: check });
  await userEvent.click(screen.getByRole('button', { name: 'Run architecture checks' }));
  await screen.findByRole('heading', { name: 'Rules need attention' });
  await userEvent.click(screen.getByRole('button', { name: 'Run architecture checks' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid rules JSON');
  expect(screen.getByRole('heading', { name: 'Rules need attention' })).toBeVisible();
});

it('directs stale Guardian evidence to a new check and suppresses the old line highlight', async () => {
  setup({
    guardianSource: async () => ({
      content: "// moved\nimport { formatCount } from './lib/format';",
      contentHash: 'edited',
      changedSinceScan: true,
    }),
  });
  await userEvent.click(screen.getByRole('button', { name: 'Run architecture checks' }));
  await screen.findByRole('heading', { name: 'Rules need attention' });
  await userEvent.click(screen.getByRole('button', { name: /src\/app.ts:3/ }));
  expect(await screen.findByText(/Run Guardian again before relying/)).toBeVisible();
  expect(screen.getByLabelText('Source of src/app.ts').querySelector('.evidence-line')).toBeNull();
});
