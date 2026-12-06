import { useEffect, useState } from 'react';

export type StudioView =
  'home' | 'map' | 'radar' | 'changes' | 'guardian' | 'semantic' | 'audit' | 'settings';

type Project = { root: string; name: string };
export type Bookmark = { root: string; file: string };

export interface StudioPreferences {
  version: 1;
  theme: 'dark' | 'light';
  panels: { explorer: number; inspector: number; showExplorer: boolean; showInspector: boolean };
  recent: Project[];
  bookmarks: Bookmark[];
}
const key = 'codeverse.studio.v1';
export const defaultPanels = {
  explorer: 220,
  inspector: 340,
  showExplorer: true,
  showInspector: true,
};

export function readPreferences(storage: Pick<Storage, 'getItem'>): StudioPreferences {
  const defaults: StudioPreferences = {
    version: 1,
    theme: 'dark',
    panels: defaultPanels,
    recent: [],
    bookmarks: [],
  };
  function text(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 4096;
  }
  try {
    const saved: Partial<StudioPreferences> = JSON.parse(storage.getItem(key) ?? 'null') ?? {};
    if (saved.version !== 1) return defaults;
    const size = (value: unknown, fallback: number, max: number) =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.min(max, Math.max(160, value))
        : fallback;
    const panels = saved.panels;
    return {
      ...defaults,
      theme: saved.theme === 'light' ? 'light' : 'dark',
      panels: {
        explorer: size(panels?.explorer, defaultPanels.explorer, 390),
        inspector: size(panels?.inspector, defaultPanels.inspector, 560),
        showExplorer: panels?.showExplorer !== false,
        showInspector: panels?.showInspector !== false,
      },
      recent: Array.isArray(saved.recent)
        ? saved.recent.filter((entry) => text(entry?.root) && text(entry?.name)).slice(0, 8)
        : [],
      bookmarks: Array.isArray(saved.bookmarks)
        ? saved.bookmarks.filter((entry) => text(entry?.root) && text(entry?.file)).slice(0, 50)
        : [],
    };
  } catch {
    return defaults;
  }
}

export function useStudioPreferences() {
  const [preferences, setPreferences] = useState(() => readPreferences(window.localStorage));
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
    try {
      window.localStorage.setItem(key, JSON.stringify(preferences));
    } catch {
      /* Keep the current session usable. */
    }
  }, [preferences]);
  return [preferences, setPreferences] as const;
}
