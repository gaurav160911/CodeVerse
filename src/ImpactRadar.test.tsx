import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ImpactRadar } from './components/ImpactRadar';
import { demoGraph } from './demo';
vi.mock('./components/DependencyGraph', () => ({
  DependencyGraph: () => <div data-testid="evidence-graph" />,
}));
function Subject({
  onOpen = vi.fn(),
  onSave = vi.fn().mockResolvedValue(true),
}: {
  onOpen?: (file: string, line?: number) => void;
  onSave?: (content: string, format: 'md' | 'json') => Promise<boolean>;
}) {
  const [seeds, setSeeds] = useState<string[]>([]);
  return (
    <ImpactRadar
      graph={demoGraph}
      seeds={seeds}
      onSeeds={setSeeds}
      onOpen={onOpen}
      onSave={onSave}
    />
  );
}
describe('Impact Radar workflow', () => {
  it('supports a multi-file change set, evidence navigation and report export', async () => {
    const onOpen = vi.fn(),
      onSave = vi.fn().mockResolvedValue(true);
    render(<Subject onOpen={onOpen} onSave={onSave} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change src/types.ts' }));
    const results = screen.getByRole('region', { name: 'Potentially affected files' });
    await userEvent.click(within(results).getByRole('button', { name: /src\/app.ts/ }));
    expect(screen.getByText('Type-mediated route')).toBeVisible();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change src/lib/format.ts' }));
    expect(screen.getByText('Value-import route')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'src/app.ts:3' }));
    expect(onOpen).toHaveBeenCalledWith('src/app.ts', 3);
    await userEvent.click(screen.getByRole('button', { name: 'JSON' }));
    expect(onSave).toHaveBeenCalledOnce();
    const data = JSON.parse(onSave.mock.calls[0][0]);
    expect(data.changedFiles).toHaveLength(2);
    expect(data.totals.affected).toBe(5);
    expect(data.snapshotId).toHaveLength(64);
  });
  it('clears evidence when a result filter has no matching files and respects type policy', async () => {
    render(<Subject />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change src/types.ts' }));
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Impact result filter' }),
      'tests',
    );
    expect(screen.queryByRole('region', { name: 'Impact evidence' })).not.toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Impact result filter' }),
      'all',
    );
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Include explicit type-only imports' }),
    );
    expect(screen.getByText(/No static importers match/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: 'Export Markdown' })).toBeDisabled();
  });
});
