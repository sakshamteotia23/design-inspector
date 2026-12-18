// Persisted user settings in browser.storage.local (on this device only; never synced or sent anywhere).
import type { DesignSystem } from '@/core/design-system';
import { DEFAULT_FORMAT, type CopyFormat } from '@/core/formats';
import type { BoardItem } from '@/core/board';

const DS_KEY = 'designSystem';
const FORMAT_KEY = 'copyFormat';

export async function loadDesignSystem(): Promise<DesignSystem | null> {
  const v = await browser.storage.local.get(DS_KEY);
  return (v[DS_KEY] as DesignSystem | undefined) ?? null;
}

export async function saveDesignSystem(ds: DesignSystem | null): Promise<void> {
  if (ds) await browser.storage.local.set({ [DS_KEY]: ds });
  else await browser.storage.local.remove(DS_KEY);
}

export async function loadCopyFormat(): Promise<CopyFormat> {
  const v = await browser.storage.local.get(FORMAT_KEY);
  return { ...DEFAULT_FORMAT, ...(v[FORMAT_KEY] as Partial<CopyFormat> | undefined) };
}

export async function saveCopyFormat(f: CopyFormat): Promise<void> {
  await browser.storage.local.set({ [FORMAT_KEY]: f });
}

/** Calls back with the new design system whenever another view (panel, page) changes it. */
export function onDesignSystemChange(cb: (ds: DesignSystem | null) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && DS_KEY in changes) cb((changes[DS_KEY]!.newValue as DesignSystem | undefined) ?? null);
  });
}

const DISMISSED_KEY = 'dismissedIssues';

/** Audit items the user dismissed on a site (by host). */
export async function loadDismissed(host: string): Promise<Set<string>> {
  const v = await browser.storage.local.get(DISMISSED_KEY);
  return new Set(((v[DISMISSED_KEY] as Record<string, string[]> | undefined) ?? {})[host] ?? []);
}

export async function saveDismissed(host: string, keys: Set<string>): Promise<void> {
  const v = await browser.storage.local.get(DISMISSED_KEY);
  const all = (v[DISMISSED_KEY] as Record<string, string[]> | undefined) ?? {};
  if (keys.size) all[host] = [...keys]; else delete all[host];
  await browser.storage.local.set({ [DISMISSED_KEY]: all });
}

const GRID_KEY = 'gridPrefs';

/** Column count & gutter for the grid overlay (the grid itself is per page & never saved). */
export async function loadGridPrefs(): Promise<{ columns: number; gutter: number } | null> {
  const v = await browser.storage.local.get(GRID_KEY);
  return (v[GRID_KEY] as { columns: number; gutter: number } | undefined) ?? null;
}

export async function saveGridPrefs(p: { columns: number; gutter: number }): Promise<void> {
  await browser.storage.local.set({ [GRID_KEY]: p });
}

// ---------- Moodboard (this device only) ----------
const BOARD_KEY = 'moodboard';

export async function loadBoard(): Promise<BoardItem[]> {
  const v = await browser.storage.local.get(BOARD_KEY);
  return (v[BOARD_KEY] as BoardItem[] | undefined) ?? [];
}

export async function saveBoard(items: BoardItem[]): Promise<void> {
  await browser.storage.local.set({ [BOARD_KEY]: items });
}
