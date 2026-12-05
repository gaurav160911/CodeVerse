import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { ChangeStudio } from './components/ChangeStudio';
import { demoReview, demoReviewClient } from './demo-review';
import type { ClientEvent, RepositoryClient } from './types';
vi.mock('./components/DependencyGraph', () => ({ DependencyGraph: () => <div /> }));
const setup = (overrides: Partial<RepositoryClient> = {}) => {
  const client = {
    ...demoReviewClient,
    inspectBaseline: vi.fn(demoReviewClient.inspectBaseline),
    compareBaseline: vi.fn(demoReviewClient.compareBaseline),
    saveReviewReport: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  const onCompared = vi.fn(),
    onBusy = vi.fn(),
    onPrepare = vi.fn().mockResolvedValue(undefined);
  render(
    <ChangeStudio
      client={client}
      graph={demoReview.current}
      onBusy={onBusy}
      onCompared={onCompared}
      onPrepare={onPrepare}
    />,
  );
  return { client, onCompared, onBusy, onPrepare };
};
it('requires explicit commit review, reads removed source, traces deleted impact and exports', async () => {
  const { client, onCompared, onPrepare } = setup();
  expect(screen.queryByRole('button', { name: 'Compare this commit' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Review baseline' }));
  expect(await screen.findByText(demoReview.baselineCommit.commit)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Compare this commit' }));
  expect(await screen.findByText('changed source files')).toBeVisible();
  expect(onCompared).toHaveBeenCalledWith(demoReview.current);
  expect(onPrepare).toHaveBeenCalledTimes(2);
  await userEvent.click(screen.getByRole('button', { name: /removed src\/deprecated.ts/ }));
  expect(await screen.findByLabelText('Source of src/deprecated.ts')).toHaveTextContent(
    'Retired module',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Impact evidence' }));
  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Impact snapshot' }),
    'deleted',
  );
  expect(
    within(screen.getByLabelText('Review impact results')).getByRole('button', {
      name: /src\/app.ts/,
    }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'src/app.ts:1' }));
  expect(await screen.findByLabelText('Source of src/app.ts')).toHaveTextContent(
    "import './deprecated'",
  );
  await userEvent.click(screen.getByRole('button', { name: 'Review JSON' }));
  await waitFor(() => expect(client.saveReviewReport).toHaveBeenCalled());
  const [json] = vi.mocked(client.saveReviewReport!).mock.calls[0];
  expect(JSON.parse(json).deletedFileEvidence[0].trace[0].target).toBe('src/deprecated.ts');
});
it('invalidates a candidate when the revision is edited and shows a safe failure', async () => {
  const { client } = setup();
  await userEvent.click(screen.getByRole('button', { name: 'Review baseline' }));
  await screen.findByText(demoReview.baselineCommit.commit);
  await userEvent.type(screen.getByRole('textbox', { name: 'Baseline revision' }), 'invalid');
  expect(screen.queryByRole('button', { name: 'Compare this commit' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Review baseline' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('read-only example');
  expect(client.compareBaseline).not.toHaveBeenCalled();
});
it('filters progress by request ID and cancels without replacing prior results', async () => {
  let handler!: (event: ClientEvent) => void, reject!: (reason: string) => void;
  const inspect = vi.fn(
    (_revision: string, _id: string) =>
      new Promise<never>((_resolve, fail) => {
        reject = fail;
      }),
  );
  const cancel = vi.fn(async () => reject('Scan cancelled'));
  const { onCompared, onBusy } = setup({
    inspectBaseline: inspect,
    cancel,
    subscribe: async (fn) => {
      handler = fn;
      return () => {};
    },
  });
  await userEvent.click(screen.getByRole('button', { name: 'Review baseline' }));
  await waitFor(() => expect(inspect).toHaveBeenCalled());
  handler({
    type: 'progress',
    payload: {
      requestId: 'old',
      phase: 'wrong-progress',
      completed: 0,
      total: 0,
      currentFile: null,
    },
  });
  expect(screen.queryByText('wrong-progress')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel review' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Review cancelled');
  expect(onCompared).not.toHaveBeenCalled();
  expect(onBusy).toHaveBeenLastCalledWith(false);
});
