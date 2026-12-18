// Pure token extraction (no DOM): clusters raw style usage into a design token set.
// Runs in a Web Worker in the side panel.
import { formatOklch, parseColor, rgbToOklch, toHex, type Oklch, type Rgba } from './color';
import { splitFamilies } from './typography';

/** [value, count] pairs as gathered by utils/styles.ts. */
type Counts = [string, number][];

export interface RawStyles {
  url: string;
  elements: number;
  rootFontSize: number;
  colors: { text: Counts; background: Counts; border: Counts };
  spacing: Counts;      // px numbers as strings
  families: Counts;     // font-family stacks
  text: Counts;         // "size|weight|lineHeight|letterSpacing|family"
  radius: Counts;       // e.g. "6px", "50%"
  shadows: Counts;      // box-shadow values
  breakpoints: Counts;  // px numbers as strings
  cssVars: [string, string][]; // custom property -> resolved value on :root
  contrastFails?: Counts;       // "fgHex|bgHex|ratio|large(1/0)" of text failing WCAG AA
}

export type ColorRole = 'text' | 'background' | 'border';

export interface Token {
  name: string;
  value: string;
  count: number;
  cssVar?: string;    // the page's own variable with this value, if any
}
export interface ColorToken extends Token { oklch: string; roles: ColorRole[] }
export interface SpaceToken extends Token { px: number; onScale: boolean }
export interface TextToken extends Token {
  size: string; weight: string; lineHeight: string; letterSpacing: string; family: string;
}

export interface TokenSet {
  source: string;
  elements: number;
  colors: ColorToken[];
  spacing: { base: number; tokens: SpaceToken[] };
  fonts: Token[];
  text: TextToken[];
  radius: Token[];
  shadows: Token[];
  breakpoints: Token[];
  cssVarCount: number;
}

// ---------- helpers ----------

const r2 = (n: number) => Math.round(n * 100) / 100;
const byCount = <T extends { count: number }>(a: T, b: T) => b.count - a.count;

function uniqueNames<T extends Token>(tokens: T[]): T[] {
  const used = new Map<string, number>();
  for (const t of tokens) {
    const n = used.get(t.name) ?? 0;
    used.set(t.name, n + 1);
    if (n > 0) t.name = `${t.name}-${n + 1}`;
  }
  return tokens;
}

/** Semantic names (primary, body, border…) beat palette names (blue, gray-500) when both share a value. */
const SEMANTIC = /primary|secondary|tertiary|success|danger|error|warning|info|accent|brand|body|text|fg|foreground|bg|background|surface|border|muted|emphasis|link/i;

/** Index of the page's CSS variables by normalised value, so tokens can reuse existing names. */
function varIndex(vars: [string, string][], normalise: (v: string) => string | null, accept: (name: string) => boolean = () => true) {
  const idx = new Map<string, string>();
  for (const [name, value] of vars) {
    if (!accept(name)) continue;
    const key = normalise(value);
    if (!key) continue;
    const prev = idx.get(key);
    if (!prev || (SEMANTIC.test(name) && !SEMANTIC.test(prev))) idx.set(key, name);
  }
  return idx;
}

// ---------- colours ----------

// OKLCH hue ranges (upper bounds, degrees). Pure red ≈ 29, yellow ≈ 110, green ≈ 142, blue ≈ 264.
const HUES: [number, string][] = [
  [10, 'pink'], [45, 'red'], [75, 'orange'], [115, 'yellow'], [170, 'green'], [215, 'teal'], [275, 'blue'], [300, 'indigo'], [335, 'purple'], [360, 'pink'],
];

function colorFamily(o: Oklch): string {
  if (o.c < 0.03) return 'gray';
  return HUES.find(([max]) => o.h < max)![1];
}

/** Tailwind-style step: 50 (lightest) to 950 (darkest). */
function lightnessStep(l: number): number {
  const step = Math.round(((1 - l) * 1000) / 50) * 50;
  return Math.min(950, Math.max(50, step));
}

function baseName(o: Oklch): string {
  if (o.c < 0.03 && o.l > 0.995) return 'white';
  if (o.c < 0.03 && o.l < 0.005) return 'black';
  return `${colorFamily(o)}-${lightnessStep(o.l)}`;
}

/** Perceptual distance in OKLab. */
export function deltaE(a: Oklch, b: Oklch): number {
  const ax = a.c * Math.cos((a.h * Math.PI) / 180), ay = a.c * Math.sin((a.h * Math.PI) / 180);
  const bx = b.c * Math.cos((b.h * Math.PI) / 180), by = b.c * Math.sin((b.h * Math.PI) / 180);
  return Math.hypot(a.l - b.l, ax - bx, ay - by);
}

const MERGE_DE = 0.02; // near-duplicates (e.g. #0d6efd vs #0d6efe) collapse into one token

export function extractColors(raw: RawStyles): ColorToken[] {
  const toKey = (v: string) => { const c = parseColor(v); return c && c.a > 0 ? toHex(c) : null; };
  const vars = varIndex(raw.cssVars, toKey);
  interface Cluster { rgba: Rgba; o: Oklch; count: number; roles: Map<ColorRole, number> }
  const clusters: Cluster[] = [];

  const all: [string, number, ColorRole][] = (Object.keys(raw.colors) as ColorRole[])
    .flatMap((role) => raw.colors[role].map(([v, n]): [string, number, ColorRole] => [v, n, role]))
    .sort((a, b) => b[1] - a[1]);

  for (const [value, count, role] of all) {
    const rgba = parseColor(value);
    if (!rgba || rgba.a === 0) continue; // transparent backgrounds are not tokens
    const o = rgbToOklch(rgba);
    const hit = clusters.find((c) => c.rgba.a === rgba.a && deltaE(c.o, o) < MERGE_DE);
    if (hit) {
      hit.count += count;
      hit.roles.set(role, (hit.roles.get(role) ?? 0) + count);
    } else {
      clusters.push({ rgba, o, count, roles: new Map([[role, count]]) });
    }
  }

  const tokens = clusters.map((c): ColorToken => {
    const hex = toHex(c.rgba);
    const cssVar = vars.get(hex);
    const alpha = c.rgba.a < 1 ? `-a${Math.round(c.rgba.a * 100)}` : '';
    return {
      name: cssVar ? cssVar.replace(/^--/, '') : `${baseName(c.o)}${alpha}`,
      value: hex,
      oklch: formatOklch(c.o),
      count: c.count,
      roles: [...c.roles.entries()].sort((a, b) => b[1] - a[1]).map(([r]) => r),
      cssVar,
    };
  });
  // Order: by family then lightness, like a palette.
  tokens.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return uniqueNames(tokens);
}

// ---------- spacing ----------

const BASES = [16, 12, 10, 8, 6, 5, 4, 3, 2];

/**
 * Largest base unit covering most spacing usage (weighted by count). The common 4 & 8px grids need 70%,
 * other bases 85%, so a few stray values don't pull the base down to 2px.
 */
export function inferBase(values: [number, number][]): number {
  const total = values.reduce((s, [, n]) => s + n, 0);
  if (!total) return 4;
  for (const base of BASES) {
    const covered = values.reduce((s, [px, n]) => s + (Math.abs(px / base - Math.round(px / base)) < 0.01 ? n : 0), 0);
    if (covered / total >= (base === 4 || base === 8 ? 0.7 : 0.85)) return base;
  }
  return 4; // no clear grid: audit against the most common web grid
}

export function extractSpacing(raw: RawStyles): TokenSet['spacing'] {
  const values = raw.spacing.map(([v, n]): [number, number] => [parseFloat(v), n]).filter(([px]) => px > 0 && px <= 512);
  const base = inferBase(values);
  const total = values.reduce((s, [, n]) => s + n, 0);
  const vars = varIndex(
    raw.cssVars,
    (v) => (/^-?[\d.]+(px|rem)$/.test(v) ? `${r2(parseFloat(v) * (v.endsWith('rem') ? raw.rootFontSize : 1))}` : null),
    (name) => /spac|gap|gutter|margin|padding|inset/i.test(name), // only spacing-like variables name spacing tokens
  );
  const tokens = values
    // Keep values on the scale, plus off-scale values used often enough to matter (>= 1% of usage).
    .map(([px, count]): SpaceToken => {
      const onScale = Math.abs(px / base - Math.round(px / base)) < 0.01;
      const step = onScale ? `${r2(px / base)}` : `${r2(px)}px`;
      const cssVar = vars.get(`${r2(px)}`);
      return { name: cssVar ? cssVar.replace(/^--/, '') : `space-${step.replace('.', '_')}`, value: `${r2(px)}px`, px, count, onScale, cssVar };
    })
    .filter((t) => t.onScale || t.count / total >= 0.01)
    .sort((a, b) => a.px - b.px);
  return { base, tokens: uniqueNames(tokens) };
}

// ---------- typography ----------

const RAMP_UP = ['lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
const RAMP_DOWN = ['sm', 'xs', '2xs', '3xs'];
const GENERIC = /^(serif|sans-serif|monospace|system-ui|cursive|fantasy|ui-[a-z]+|-apple-system|blinkmacsystemfont)$/i;

export function extractFonts(raw: RawStyles): Token[] {
  const merged = new Map<string, number>();
  for (const [stack, n] of raw.families) merged.set(stack, (merged.get(stack) ?? 0) + n);
  const stacks = [...merged.entries()].sort((a, b) => b[1] - a[1]);
  const names = ['sans', 'secondary', 'tertiary'];
  return uniqueNames(stacks.slice(0, 6).map(([stack, count], i): Token => {
    const first = splitFamilies(stack)[0] ?? stack;
    const mono = /mono|code|courier|consolas|menlo/i.test(stack);
    const serifFirst = /serif/i.test(stack) && !/sans-serif/i.test(stack);
    const name = mono ? 'font-mono' : serifFirst && i > 0 ? 'font-serif' : `font-${names[i] ?? 'family'}`;
    return { name: GENERIC.test(first) && i === 0 ? 'font-sans' : name, value: stack, count };
  }));
}

export function extractText(raw: RawStyles): TextToken[] {
  // Group by size; keep the most used weight / line-height / tracking / family per size.
  const bySize = new Map<string, { count: number; combos: Map<string, number> }>();
  for (const [key, n] of raw.text) {
    const [size] = key.split('|');
    const g = bySize.get(size!) ?? { count: 0, combos: new Map() };
    g.count += n;
    g.combos.set(key, (g.combos.get(key) ?? 0) + n);
    bySize.set(size!, g);
  }
  const sizes = [...bySize.entries()]
    .map(([size, g]) => ({ px: parseFloat(size), count: g.count, top: [...g.combos.entries()].sort((a, b) => b[1] - a[1])[0]![0] }))
    .filter((s) => s.px > 0)
    .sort((a, b) => a.px - b.px);
  if (!sizes.length) return [];

  // "base" is the most used size between 13 & 20px (body text), else the most used overall.
  const body = sizes.filter((s) => s.px >= 13 && s.px <= 20);
  const baseSize = (body.length ? body : sizes).reduce((m, s) => (s.count > m.count ? s : m));
  const bi = sizes.indexOf(baseSize);

  return sizes.map((s, i): TextToken => {
    const [size, weight, lineHeight, letterSpacing, family] = s.top.split('|') as [string, string, string, string, string];
    const label = i === bi ? 'base' : i < bi ? RAMP_DOWN[bi - i - 1] ?? `${s.px}` : RAMP_UP[i - bi - 1] ?? `${s.px}`;
    return {
      name: `text-${label}`,
      value: `${r2(s.px)}px`,
      count: s.count,
      size: `${r2(s.px)}px`,
      weight,
      lineHeight: lineHeight === 'normal' ? 'normal' : `${r2(parseFloat(lineHeight))}px`,
      letterSpacing: letterSpacing === 'normal' ? 'normal' : `${r2(parseFloat(letterSpacing))}px`,
      family,
    };
  });
}

// ---------- radius, shadows, breakpoints ----------

const SIZE_NAMES = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl'];

/** Names ascending values xs..3xl, keeping "md" on the most used value where possible. */
function sizeNames<T extends Token>(prefix: string, sorted: T[]): T[] {
  if (!sorted.length) return sorted;
  const mostUsed = sorted.indexOf(sorted.reduce((m, t) => (t.count > m.count ? t : m)));
  const offset = Math.max(0, Math.min(2 - mostUsed, SIZE_NAMES.length - sorted.length));
  sorted.forEach((t, i) => (t.name = `${prefix}-${SIZE_NAMES[i + offset] ?? i + 1}`));
  return sorted;
}

export function extractRadius(raw: RawStyles): Token[] {
  const merged = new Map<string, number>();
  let full = 0;
  for (const [v, n] of raw.radius) {
    const px = parseFloat(v);
    if (v.endsWith('%') ? px >= 50 : px >= 500) { full += n; continue; } // pills & circles (e.g. Bootstrap's 50rem)
    if (v.endsWith('px')) merged.set(`${r2(px)}px`, (merged.get(`${r2(px)}px`) ?? 0) + n);
  }
  const tokens = sizeNames('radius', [...merged.entries()].map(([value, count]) => ({ name: '', value, count })).sort((a, b) => parseFloat(a.value) - parseFloat(b.value)));
  if (full) tokens.push({ name: 'radius-full', value: '9999px', count: full });
  return tokens;
}

/** Blur radius of the first shadow layer: "rgba(0,0,0,.1) 0px 4px 6px 0px" -> 6. */
function shadowBlur(v: string): number {
  const lengths = v.replace(/rgba?\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]+/gi, '').match(/-?[\d.]+px/g) ?? [];
  return parseFloat(lengths[2] ?? '0');
}

export function extractShadows(raw: RawStyles): Token[] {
  // Skip invisible "shadows" used as tricks, e.g. Bootstrap's transparent 9999px inset table-cell fill.
  const visible = raw.shadows.filter(([v]) => !/^(rgba\([^)]*,\s*0\)|transparent)[^,]*$/.test(v.trim()) && !/9999px/.test(v));
  const tokens = visible.map(([value, count]) => ({ name: '', value, count })).sort((a, b) => shadowBlur(a.value) - shadowBlur(b.value));
  return sizeNames('shadow', tokens.filter((t) => t.count >= 1).slice(0, SIZE_NAMES.length));
}

export function extractBreakpoints(raw: RawStyles): Token[] {
  // Media queries often pair min-width: 768px with max-width: 767.98px; merge values within 2px.
  const pts: Token[] = [];
  for (const [v, n] of raw.breakpoints.map(([v, n]): [number, number] => [parseFloat(v), n]).sort((a, b) => a[0] - b[0])) {
    const last = pts[pts.length - 1];
    if (last && v - parseFloat(last.value) <= 2) { last.count += n; continue; }
    pts.push({ name: '', value: `${v}px`, count: n });
  }
  const used = pts.filter((p) => p.count >= 2 || pts.length <= 6).slice(0, 7);
  return used.map((p, i) => ({ ...p, name: `screen-${['sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl'][i]}` }));
}

// ---------- entry ----------

export function extractTokens(raw: RawStyles): TokenSet {
  return {
    source: raw.url,
    elements: raw.elements,
    colors: extractColors(raw),
    spacing: extractSpacing(raw),
    fonts: extractFonts(raw),
    text: extractText(raw),
    radius: extractRadius(raw),
    shadows: extractShadows(raw),
    breakpoints: extractBreakpoints(raw),
    cssVarCount: raw.cssVars.length,
  };
}
