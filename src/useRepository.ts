import { useCallback, useEffect, useRef, useState } from 'react';
import { demoGraph, demoSources } from './demo';
import type { ClientEvent, RepositoryClient, RepositoryGraph, ScanProgress } from './types';

export function useRepository(client: RepositoryClient) {
  const [graph, setGraph] = useState<RepositoryGraph | null>(null);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [preview, setPreview] = useState<{
    content: string;
    error: string;
    loading: boolean;
    stale?: boolean;
  }>({ content: '', error: '', loading: false });
  const current = useRef({ graph, demo, watching });
  current.current = { graph, demo, watching };
  const active = useRef<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ready = useRef<Promise<void>>(Promise.resolve());
  const refresh = useRef<() => void>(() => {});
  const mounted = useRef(true);

  const open = useCallback(
    async (rescan = false, preserve = false, recentRoot?: string) => {
      if (active.current) return;
      const id = crypto.randomUUID();
      active.current = id;
      setBusy(true);
      setError('');
      setProgress({
        requestId: id,
        phase: rescan ? 'discovering' : 'selecting',
        completed: 0,
        total: 0,
        currentFile: null,
      });
      try {
        await ready.current;
        const next = rescan
          ? await client.rescan(id)
          : recentRoot
            ? await client.open(id, recentRoot)
            : await client.open(id);
        if (next && mounted.current) {
          setGraph(next);
          setDemo(false);
          if (preserve) {
            const ids = new Set(next.files.map((f) => f.id));
            setSelected((old) => (old && ids.has(old) ? old : null));
            setFocus((old) => (old && ids.has(old) ? old : null));
          } else {
            setSelected(null);
            setFocus(null);
            setQuery('');
          }
          if (next.warnings.some((w) => w.startsWith('Automatic watching stopped:'))) {
            setWatching(false);
            current.current.watching = false;
          }
        }
      } catch (e) {
        if (mounted.current && String(e) !== 'Scan cancelled') setError(String(e));
      } finally {
        active.current = null;
        if (mounted.current) {
          setBusy(false);
          setProgress(null);
          if (dirty.current && current.current.watching) refresh.current();
        }
      }
    },
    [client],
  );
  const schedule = useCallback(() => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (active.current || !mounted.current || !current.current.watching || current.current.demo)
        return;
      dirty.current = false;
      void open(true, true);
    }, 400);
  }, [open]);
  refresh.current = schedule;

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const handle = (event: ClientEvent) => {
      if (disposed) return;
      if (event.type === 'progress') {
        if (event.payload.requestId === active.current) setProgress(event.payload);
        return;
      }
      if (
        !current.current.watching ||
        current.current.demo ||
        event.payload.root !== current.current.graph?.root
      )
        return;
      if (event.payload.error) {
        setError(`File watcher: ${event.payload.error}`);
        setWatching(false);
        current.current.watching = false;
        void client.setWatching?.(false).catch(() => {});
      } else schedule();
    };
    ready.current =
      client.isDesktop && client.subscribe
        ? client
            .subscribe(handle)
            .then((stop) => {
              if (disposed) stop();
              else unlisten = stop;
            })
            .catch((e) => {
              if (!disposed) setError(`Unable to subscribe to desktop events: ${String(e)}`);
            })
        : Promise.resolve();
    return () => {
      disposed = true;
      mounted.current = false;
      unlisten?.();
      clearTimeout(timer.current);
    };
  }, [client, schedule]);

  useEffect(() => {
    let valid = true;
    if (!selected) {
      setPreview({ content: '', error: '', loading: false });
      return;
    }
    setPreview({ content: '', error: '', loading: true });
    const load = demo
      ? Promise.resolve({ content: demoSources[selected] ?? '', stale: false })
      : client.previewInfo
        ? client
            .previewInfo(selected)
            .then((info) => ({ content: info.content, stale: info.changedSinceScan }))
        : client.preview(selected).then((content) => ({ content, stale: undefined }));
    load
      .then((result) => {
        if (valid) setPreview({ ...result, error: '', loading: false });
      })
      .catch((e) => {
        if (valid) setPreview({ content: '', error: String(e), loading: false });
      });
    return () => {
      valid = false;
    };
  }, [selected, graph, demo, client]);

  async function toggleWatching() {
    if (!client.setWatching) return;
    try {
      const next = !watching;
      await client.setWatching(next);
      setWatching(next);
      current.current.watching = next;
      dirty.current = false;
    } catch (e) {
      setError(String(e));
    }
  }
  async function cancel() {
    const requestId = active.current;
    if (!requestId) return;
    try {
      dirty.current = false;
      clearTimeout(timer.current);
      if (current.current.watching) {
        await client.setWatching?.(false);
        setWatching(false);
        current.current.watching = false;
      }
      await client.cancel?.(requestId);
    } catch (e) {
      setError(String(e));
    }
  }
  function showDemo() {
    if (active.current) return;
    dirty.current = false;
    clearTimeout(timer.current);
    if (current.current.watching) void client.setWatching?.(false).catch(() => {});
    setWatching(false);
    current.current.watching = false;
    setGraph(demoGraph);
    setDemo(true);
    setSelected(null);
    setFocus(null);
    setQuery('');
  }
  return {
    graph,
    adoptGraph: (next: RepositoryGraph) => {
      if (next.root === current.current.graph?.root) setGraph(next);
    },
    demo,
    busy,
    error,
    setError,
    query,
    setQuery,
    selected,
    setSelected,
    focus,
    setFocus,
    preview,
    watching,
    progress,
    open,
    cancel,
    toggleWatching,
    showDemo,
  };
}
