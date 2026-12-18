// Pure: layout-grid overlay maths (columns, square grids, baselines). No DOM.

export type GridKind = 'columns' | 'grid8' | 'grid4' | 'baseline8' | 'baseline4';
export interface GridSpec { kind: GridKind; columns: number; gutter: number }

export const GRID_KINDS: Record<GridKind, string> = {
  columns: 'Columns',
  grid8: '8 px grid',
  grid4: '4 px grid',
  baseline8: '8 px baseline',
  baseline4: '4 px baseline',
};
export const DEFAULT_GRID: GridSpec = { kind: 'columns', columns: 12, gutter: 24 };

/** `G` order: off → columns → 8 px → 4 px → 8 px baseline → 4 px baseline → off. */
export function nextGrid(current: GridSpec | null, prefs: Omit<GridSpec, 'kind'> = DEFAULT_GRID): GridSpec | null {
  const kinds = Object.keys(GRID_KINDS) as GridKind[];
  const i = current ? kinds.indexOf(current.kind) + 1 : 0;
  const kind = kinds[i];
  return kind ? { kind, columns: current?.columns ?? prefs.columns, gutter: current?.gutter ?? prefs.gutter } : null;
}

/** Line spacing in px for square & baseline grids; null for columns. */
export function gridStep(kind: GridKind): number | null {
  return kind === 'grid8' || kind === 'baseline8' ? 8 : kind === 'grid4' || kind === 'baseline4' ? 4 : null;
}

export function gridLabel(g: GridSpec, container?: Span): string {
  if (g.kind !== 'columns') return GRID_KINDS[g.kind];
  return `${g.columns} columns · ${g.gutter} px gutter${container ? ` · ${Math.round(container.width)} px wide` : ''}`;
}

/** A horizontal span in viewport px. */
export interface Span { left: number; width: number }

/** Clamps user input to sane column settings. */
export function cleanGrid(g: GridSpec): GridSpec {
  const int = (n: number, min: number, max: number, dflt: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt);
  return { kind: g.kind, columns: int(g.columns, 1, 24, 12), gutter: int(g.gutter, 0, 200, 24) };
}

/** Splits a container into `columns` equal columns separated by `gutter`. */
export function columnSpans(container: Span, columns: number, gutter: number): Span[] {
  const n = Math.max(1, Math.round(columns));
  const g = Math.max(0, Math.min(gutter, (container.width - n) / Math.max(1, n - 1))); // never negative columns
  const w = (container.width - g * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ left: container.left + i * (w + g), width: w }));
}

/** A candidate page container: border-box span, padding & whether it has a max-width. */
export interface ContainerCandidate { left: number; width: number; paddingLeft: number; paddingRight: number; maxWidth: boolean }

/**
 * Picks the page's main content container: the widest centred element with a max-width that is narrower
 * than the viewport (e.g. Bootstrap's .container, Tailwind's max-w-7xl mx-auto). Uses its content box.
 * Falls back to the viewport minus a breakpoint-based margin.
 */
export function pickContainer(candidates: ContainerCandidate[], viewport: number): Span {
  const best = pickCandidate(candidates, viewport);
  if (best) return contentSpan(best);
  const margin = viewport < 640 ? 16 : viewport < 1024 ? 24 : 32;
  return { left: margin, width: Math.max(0, viewport - 2 * margin) };
}

export const contentSpan = (c: ContainerCandidate): Span => ({ left: c.left + c.paddingLeft, width: c.width - c.paddingLeft - c.paddingRight });

/**
 * Padding inside the container (e.g. a full-width child adding its own side padding, as on stripe.com):
 * true when the child fills the container's content box and has side padding of its own.
 */
export function insetChild(parent: Span, child: ContainerCandidate): boolean {
  return Math.abs(child.left - parent.left) <= 1 && Math.abs(child.width - parent.width) <= 1 && (child.paddingLeft > 0 || child.paddingRight > 0);
}

/** The widest centred max-width candidate, or null. */
export function pickCandidate(candidates: ContainerCandidate[], viewport: number): ContainerCandidate | null {
  let best: ContainerCandidate | null = null;
  for (const c of candidates) {
    if (!c.maxWidth || c.width < 320 || c.width >= viewport - 1) continue;
    const right = viewport - (c.left + c.width);
    if (Math.abs(c.left - right) > 2) continue; // not centred
    if (!best || c.width > best.width) best = c;
  }
  return best;
}
