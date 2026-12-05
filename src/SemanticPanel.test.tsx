import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { SemanticPanel } from './components/SemanticPanel';
import { demoSemanticClient } from './demo-semantic';
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Background: () => null,
  Controls: () => null,
}));
function setup(overrides = {}) {
  const client = { ...demoSemanticClient, ...overrides };
  render(
    <SemanticPanel
      client={client}
      context={null}
      onBusy={vi.fn()}
      onPrepare={async () => {}}
      onResult={vi.fn()}
      onBaseline={vi.fn()}
    />,
  );
  return client;
}
it('uses real compiler results, searches symbols and opens manifest source', async () => {
  setup();
  await userEvent.click(screen.getByRole('button', { name: 'Analyze symbols' }));
  await screen.findByRole('heading', { name: 'Semantic coverage incomplete' });
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Search semantic symbols' }),
    'formatCount',
  );
  await userEvent.click(screen.getByRole('button', { name: /formatCount FunctionDeclaration/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Open declaration' }));
  expect(await screen.findByLabelText('Source of src/lib/format.ts')).toHaveTextContent(
    'formatCount',
  );
});
it('retains previous results on unavailable runtime and cancellation', async () => {
  const run = vi
    .fn(demoSemanticClient.runSemantics!)
    .mockImplementationOnce(demoSemanticClient.runSemantics!)
    .mockRejectedValueOnce('Offline runtime unavailable')
    .mockRejectedValueOnce('Scan cancelled');
  setup({ runSemantics: run });
  await userEvent.click(screen.getByRole('button', { name: 'Analyze symbols' }));
  await screen.findByRole('heading', { name: 'Semantic coverage incomplete' });
  await userEvent.click(screen.getByRole('button', { name: 'Analyze symbols' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline runtime unavailable');
  expect(screen.getByRole('heading', { name: 'Semantic coverage incomplete' })).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Analyze symbols' })).toBeEnabled(),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Analyze symbols' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('cancelled');
  expect(screen.getByRole('heading', { name: 'Semantic coverage incomplete' })).toBeVisible();
});
