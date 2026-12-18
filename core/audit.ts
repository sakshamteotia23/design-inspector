// Pure: page summary & design QA audit from raw style usage (no DOM).
import { parseColor, rgbToOklch, toHex } from './color';
import { deltaE, inferBase, type RawStyles } from './tokens';
import { suggestFix, type NamedColor } from './contrast';

type Counts = [string, number][];
const sum = (c: Counts) => c.reduce((s, [, n]) => s + n, 0);
const sorted = (c: Counts) => [...c].sort((a, b) => b[1] - a[1]);

export interface Summary {
  fonts: Counts;       // family stack -> text elements
  sizes: Counts;       // "16px" -> text elements
  weights: Counts;
  colors: Counts;      // hex -> uses (text + background + border)
  spacing: Counts;     // "16px" -> uses
}

/** Merges counts by a normalised key. */
function merge(c: Counts, key: (v: string) => string | null): Counts {
  const m = new Map<string, number>();
  for (const [v, n] of c) { const k = key(v); if (k) m.set(k, (m.get(k) ?? 0) + n); }
  return sorted([...m.entries()]);
}

export function summarise(raw: RawStyles): Summary {
  const field = (i: number) => merge(raw.text, (k) => k.split('|')[i] ?? null);
  const hex = (v: string) => { const c = parseColor(v); return c && c.a > 0 ? toHex(c) : null; };
  return {
    fonts: merge(raw.families, (v) => v),
    sizes: field(0).sort((a, b) => parseFloat(b[0]) - parseFloat(a[0])),
    weights: field(1).sort((a, b) => Number(a[0]) - Number(b[0])),
    colors: merge([...raw.colors.text, ...raw.colors.background, ...raw.colors.border], hex),
    spacing: merge(raw.spacing, (v) => `${v}px`).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])),
  };
}

export interface AuditItem {
  kind: 'spacing' | 'color' | 'size' | 'contrast' | 'system';
  title: string;
  detail: string;
  count: number;
  /** What to highlight on the page. */
  query: HighlightQuery;
}

export type HighlightQuery =
  | { kind: 'spacing'; px: number }
  | { kind: 'color'; hexes: string[] }
  | { kind: 'size'; px: number }
  | { kind: 'contrast'; fg: string; bg: string }
  | { kind: 'contrast-fails' }
  | { kind: 'radius'; px: number }
  | { kind: 'family'; family: string };

export interface Audit {
  base: number;
  items: AuditItem[];
  checked: { spacing: number; colors: number; sizes: number; text: number };
}

const NEAR_DE = 0.03;

/** `tokens`: design-system colours, so failing contrast can suggest the nearest passing token. */
export function audit(raw: RawStyles, tokens: NamedColor[] = []): Audit {
  const s = summarise(raw);
  const items: AuditItem[] = [];

  // 1. Spacing values off the inferred base unit.
  const values = raw.spacing.map(([v, n]): [number, number] => [parseFloat(v), n]);
  const base = inferBase(values);
  for (const [px, n] of values.sort((a, b) => b[1] - a[1])) {
    if (Math.abs(px / base - Math.round(px / base)) < 0.01) continue;
    const lo = Math.floor(px / base) * base, hi = lo + base;
    items.push({ kind: 'spacing', title: `${px}px spacing`, detail: `Off the ${base}px scale · nearest ${lo}px or ${hi}px`, count: n, query: { kind: 'spacing', px } });
  }

  // 2. Near-duplicate colours: distinct values a designer would not tell apart (likely one token).
  const colors = s.colors.map(([hex, n]) => ({ hex, n, o: rgbToOklch(parseColor(hex)!) }));
  const done = new Set<string>();
  for (const a of colors) {
    if (done.has(a.hex)) continue;
    const near = colors.filter((b) => b.hex !== a.hex && !done.has(b.hex) && b.hex.length === a.hex.length && deltaE(a.o, b.o) < NEAR_DE);
    if (!near.length) continue;
    const group = [a, ...near];
    group.forEach((g) => done.add(g.hex));
    items.push({
      kind: 'color', title: `${group.length} near-identical colours`, detail: group.map((g) => `${g.hex} (${g.n}×)`).join(', '),
      count: group.reduce((t, g) => t + g.n, 0), query: { kind: 'color', hexes: group.map((g) => g.hex) },
    });
  }

  // 3. One-off font sizes (used by <= 2 text elements) when the page has many (> 8) sizes.
  if (s.sizes.length > 8) {
    for (const [size, n] of s.sizes) {
      if (n <= 2) items.push({ kind: 'size', title: `${size} text`, detail: `One-off size: ${s.sizes.length} font sizes on this page`, count: n, query: { kind: 'size', px: parseFloat(size) } });
    }
  }

  // 4. Text failing WCAG AA contrast.
  for (const [key, n] of sorted(raw.contrastFails ?? [])) {
    const [fg, bg, ratio, large] = key.split('|') as [string, string, string, string?];
    const target = large === '1' ? 3 : 4.5;
    const fix = suggestFix(parseColor(fg)!, parseColor(bg)!, target, tokens);
    const tip = fix.token ? `try ${fix.token.name} ${fix.token.hex} (${fix.token.ratio}:1) or ${fix.adjusted.hex}` : `try ${fix.adjusted.hex} (${fix.adjusted.ratio}:1)`;
    items.push({ kind: 'contrast', title: `${ratio}:1 contrast`, detail: `${fg} on ${bg} · needs ${target}:1 for AA · ${tip}`, count: n, query: { kind: 'contrast', fg, bg } });
  }

  const order = { contrast: 0, system: 1, spacing: 2, color: 3, size: 4 };
  items.sort((a, b) => order[a.kind] - order[b.kind] || b.count - a.count);
  return { base, items, checked: { spacing: sum(raw.spacing), colors: s.colors.length, sizes: s.sizes.length, text: sum(raw.text) } };
}
