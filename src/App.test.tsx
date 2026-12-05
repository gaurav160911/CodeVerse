import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { demoGraph } from './demo';
import type { RepositoryClient } from './types';

// React Flow geometry is verified in a real browser by Playwright.
vi.mock('./components/DependencyGraph', () => ({
  DependencyGraph: () => <div data-testid="dependency-graph" />,
}));
const makeClient = (overrides: Partial<RepositoryClient> = {}): RepositoryClient => ({
  isDesktop: true,
  open: vi.fn().mockResolvedValue(demoGraph),
  rescan: vi.fn().mockResolvedValue(demoGraph),
  preview: vi.fn().mockResolvedValue('export const answer = 42;'),
  ...overrides,
});

describe('repository workflow', () => {
  it('offers a browser demo and prevents unsupported native folder access', async () => {
    render(<App client={makeClient({ isDesktop: false })} />);
    expect(screen.getByRole('button', { name: 'Open repository' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Explore an example/ }));
    expect(screen.getByText('constellation')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rescan repository' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /app.ts/ }));
    expect(await screen.findByRole('code')).toHaveTextContent('export async function start');
  });
  it('opens a folder, searches files and previews source', async () => {
    const client = makeClient();
    render(<App client={client} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    expect(await screen.findByText('constellation')).toBeVisible();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search files' }), 'HEADER');
    expect(screen.queryByRole('button', { name: /app.ts/ })).not.toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Repository files' })).getByRole('button', {
        name: /Header.tsx/,
      }),
    );
    await waitFor(() => expect(client.preview).toHaveBeenCalledWith('src/components/Header.tsx'));
    expect(await screen.findByRole('code')).toHaveTextContent('answer = 42');
    await userEvent.click(screen.getByRole('button', { name: 'Rescan repository' }));
    await waitFor(() => expect(client.rescan).toHaveBeenCalledOnce());
    expect(screen.getByRole('textbox', { name: 'Search files' })).toHaveValue('');
  });
  it('preserves the previous repository on cancelled selection and failed scans', async () => {
    const open = vi
      .fn()
      .mockResolvedValueOnce(demoGraph)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce('Permission denied');
    render(<App client={makeClient({ open })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await screen.findByText('constellation');
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(screen.getByText('constellation')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied');
    expect(screen.getByText('constellation')).toBeVisible();
  });
  it('does not let stale preview responses overwrite the current file', async () => {
    let finish!: (value: string) => void;
    const preview = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue('new source');
    render(<App client={makeClient({ preview })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await screen.findByText('constellation');
    await userEvent.click(screen.getByRole('button', { name: /app.ts/ }));
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Repository files' })).getByRole('button', {
        name: /Header.tsx/,
      }),
    );
    expect(await screen.findByRole('code')).toHaveTextContent('new source');
    finish('stale source');
    await waitFor(() => expect(screen.getByRole('code')).not.toHaveTextContent('stale source'));
  });
  it('shows empty repository diagnostics and preview errors safely', async () => {
    render(
      <App
        client={makeClient({
          open: vi.fn().mockResolvedValue({
            ...demoGraph,
            files: [],
            dependencies: [],
            warnings: ['Skipped oversized file'],
          }),
        })}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    expect(await screen.findByRole('status')).toHaveTextContent('No supported source files');
    expect(screen.getByText('Skipped oversized file')).toBeInTheDocument();
  });
  it('renders repository source as text and surfaces deleted-file errors', async () => {
    const preview = vi
      .fn()
      .mockResolvedValueOnce('<script>window.pwned = true</script>')
      .mockRejectedValueOnce('File disappeared');
    render(<App client={makeClient({ preview })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open repository' }));
    await screen.findByText('constellation');
    await userEvent.click(screen.getByRole('button', { name: /app.ts/ }));
    expect(await screen.findByRole('code')).toHaveTextContent(
      '<script>window.pwned = true</script>',
    );
    expect(document.querySelector('pre script')).toBeNull();
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Repository files' })).getByRole('button', {
        name: /Header.tsx/,
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('File disappeared');
  });
});
