import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useRepository } from './useRepository';
import { demoGraph } from './demo';
import type { ClientEvent, RepositoryClient } from './types';
function fixture() {
  let listener: (event: ClientEvent) => void = () => {};
  const stop = vi.fn();
  const client: RepositoryClient = {
    isDesktop: true,
    open: vi.fn().mockResolvedValue(demoGraph),
    rescan: vi.fn().mockResolvedValue(demoGraph),
    preview: vi.fn().mockResolvedValue('source'),
    setWatching: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockImplementation(async (fn) => {
      listener = fn;
      return stop;
    }),
  };
  return { client, stop, emit: (event: ClientEvent) => listener(event) };
}
describe('scan lifecycle and watching', () => {
  it('surfaces changed-since-scan metadata from the checked preview command', async () => {
    const { client } = fixture();
    client.previewInfo = vi
      .fn()
      .mockResolvedValue({ content: 'new source', contentHash: 'new', changedSinceScan: true });
    const { result } = renderHook(() => useRepository(client));
    await act(() => result.current.open());
    act(() => result.current.setSelected('src/app.ts'));
    await waitFor(() => expect(result.current.preview.content).toBe('new source'));
    expect(result.current.preview.stale).toBe(true);
    expect(client.preview).not.toHaveBeenCalled();
  });
  it('listens before scanning and coalesces file changes while preserving selection', async () => {
    const { client, emit, stop } = fixture();
    const { result, unmount } = renderHook(() => useRepository(client));
    await act(() => result.current.open());
    act(() => {
      result.current.setSelected('src/app.ts');
      result.current.setQuery('app');
    });
    await act(() => result.current.toggleWatching());
    act(() => {
      for (let i = 0; i < 4; i++)
        emit({ type: 'changed', payload: { root: demoGraph.root, error: null } });
    });
    await waitFor(() => expect(client.rescan).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.busy).toBe(false));
    expect(result.current.selected).toBe('src/app.ts');
    expect(result.current.query).toBe('app');
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });
  it('ignores stale roots and queues one follow-up when files change during a scan', async () => {
    const { client, emit } = fixture();
    let finish!: (graph: typeof demoGraph) => void;
    client.rescan = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(demoGraph);
    const { result } = renderHook(() => useRepository(client));
    await act(() => result.current.open());
    await act(() => result.current.toggleWatching());
    act(() => emit({ type: 'changed', payload: { root: 'other-root', error: null } }));
    expect(client.rescan).not.toHaveBeenCalled();
    let running!: Promise<void>;
    act(() => {
      running = result.current.open(true, true);
    });
    await waitFor(() => expect(client.rescan).toHaveBeenCalledOnce());
    act(() => emit({ type: 'changed', payload: { root: demoGraph.root, error: null } }));
    await act(async () => {
      finish(demoGraph);
      await running;
    });
    await waitFor(() => expect(client.rescan).toHaveBeenCalledTimes(2));
  });
  it('filters progress by request ID and cancellation preserves the previous graph', async () => {
    const { client, emit } = fixture();
    let reject!: (error: string) => void;
    client.rescan = vi.fn().mockImplementation(
      () =>
        new Promise((_, no) => {
          reject = no;
        }),
    );
    const { result } = renderHook(() => useRepository(client));
    await act(() => result.current.open());
    let running!: Promise<void>;
    act(() => {
      running = result.current.open(true);
    });
    await waitFor(() => expect(client.rescan).toHaveBeenCalledOnce());
    const id = vi.mocked(client.rescan).mock.calls[0][0]!;
    act(() => {
      emit({
        type: 'progress',
        payload: {
          requestId: 'old',
          phase: 'parsing',
          completed: 7,
          total: 10,
          currentFile: 'old.ts',
        },
      });
    });
    expect(result.current.progress?.phase).toBe('discovering');
    act(() =>
      emit({
        type: 'progress',
        payload: {
          requestId: id,
          phase: 'parsing',
          completed: 3,
          total: 10,
          currentFile: 'main.ts',
        },
      }),
    );
    expect(result.current.progress?.completed).toBe(3);
    await act(() => result.current.cancel());
    expect(client.cancel).toHaveBeenCalledWith(id);
    await act(async () => {
      reject('Scan cancelled');
      await running;
    });
    expect(result.current.graph).toBe(demoGraph);
    expect(result.current.error).toBe('');
  });
  it('watch failures stop automatic refresh and surface the failure', async () => {
    const { client, emit } = fixture();
    const { result } = renderHook(() => useRepository(client));
    await act(() => result.current.open());
    await act(() => result.current.toggleWatching());
    act(() => emit({ type: 'changed', payload: { root: demoGraph.root, error: 'watch lost' } }));
    expect(result.current.watching).toBe(false);
    expect(result.current.error).toContain('watch lost');
    expect(client.setWatching).toHaveBeenLastCalledWith(false);
  });
});
