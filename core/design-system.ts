// Pure: import a design system (W3C Design Tokens JSON, Tailwind v3 config, Tailwind v4 @theme / CSS variables)
// & check live-page values against it. No DOM, no eval: JS configs are read by a literal-only parser.
import { parseColor, rgbToOklch, toHex, type Oklch, type Rgba } from './color';
import { deltaE, type RawStyles, type TokenSet } from './tokens';
import palette from './tailwind-palette.json';
import type { AuditItem } from './audit';

export interface DsColor { name: string; hex: string }
export interface DsLength { name: string; px: number }
export interface DesignSystem {
  name: string;
  format: 'w3c' | 'tailwind3' | 'tailwind4' | 'css' | 'extracted';
  colors: DsColor[];
  spacing: DsLength[];
  /** Tailwind v4 `--spacing`: every multiple of this is on the scale. */
  spacingBase?: number;
  fontSizes: DsLength[];
  radius: DsLength[];
  fonts: { name: string; family: string }[];
  /** Values that could not be read (functions, imports, unresolved aliases). */
  skipped: number;
}

const ROOT_PX = 16;

/** "16px", "1rem", "0.5em", 12 -> px. null for %, calc(), etc. */
export function toPx(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'object' && v && 'value' in v && 'unit' in v) return toPx(`${(v as { value: number }).value}${(v as { unit: string }).unit}`); // DTCG 2025 dimension
  if (typeof v !== 'string') return null;
  const m = /^\s*(-?[\d.]+)(px|rem|em)?\s*$/.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]!);
  return m[2] === 'rem' || m[2] === 'em' ? n * ROOT_PX : n;
}

/**
 * Primary family, normalised so variants of one font match: "Inter Variable", "InterVariable", "Inter var" & next/font's
 * "__Inter_a1b2c3" all become "inter".
 */
export const firstFamily = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase()
  .replace(/^__/, '').replace(/_[0-9a-f]{5,8}$/, '').replace(/_/g, ' ')
  .replace(/\s*(variable|var|vf)$/, '').replace(/\s*fallback$/, '').trim();

type Bucket = 'color' | 'spacing' | 'fontSize' | 'radius' | 'font' | null;

/** Guesses a token's category from its path (e.g. "space.4", "font-size-lg", "rounded.md"). */
function bucketFromPath(path: string): Bucket {
  const p = path.toLowerCase();
  if (/radius|rounded|corner/.test(p)) return 'radius';
  if (/font-?size|text|type|heading|body/.test(p) && !/weight|height|family|leading|tracking|letter/.test(p)) return 'fontSize';
  if (/font|family/.test(p) && !/weight|size/.test(p)) return 'font';
  if (/space|spacing|gap|padding|margin|inset|size|sizing/.test(p)) return 'spacing';
  if (/colou?r|palette|fill|stroke|background|bg|fg/.test(p)) return 'color';
  return null;
}

function empty(name: string, format: DesignSystem['format']): DesignSystem {
  return { name, format, colors: [], spacing: [], fontSizes: [], radius: [], fonts: [], skipped: 0 };
}

/** Adds one value to the right bucket; returns false if it could not be used. */
function add(ds: DesignSystem, bucket: Bucket, name: string, value: unknown): boolean {
  if (bucket === 'color' || (bucket === null && typeof value === 'string' && parseColor(value))) {
    const c = typeof value === 'string' ? parseColor(value) : null;
    if (!c) return false;
    ds.colors.push({ name, hex: toHex(c) });
    return true;
  }
  if (bucket === 'font') {
    const family = Array.isArray(value) ? value.map(String).join(', ') : typeof value === 'string' ? value : null;
    if (!family) return false;
    ds.fonts.push({ name, family });
    return true;
  }
  const px = toPx(Array.isArray(value) ? value[0] : value);
  if (px === null) return false;
  const target = bucket === 'radius' ? ds.radius : bucket === 'fontSize' ? ds.fontSizes : ds.spacing;
  target.push({ name, px });
  return true;
}

// ---------- W3C Design Tokens (DTCG) & Tokens Studio JSON ----------

function fromDtcg(doc: Record<string, unknown>, name: string): DesignSystem {
  const ds = empty(name, 'w3c');
  const flat = new Map<string, { value: unknown; type?: string }>();
  const walk = (node: unknown, path: string[], inherited?: string) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const o = node as Record<string, unknown>;
    const type = (o.$type ?? (('value' in o) ? o.type : undefined) ?? inherited) as string | undefined;
    if ('$value' in o || ('value' in o && 'type' in o)) {
      flat.set(path.join('.'), { value: o.$value ?? o.value, type });
      return;
    }
    for (const [k, v] of Object.entries(o)) if (!k.startsWith('$')) walk(v, [...path, k], type);
  };
  walk(doc, []);

  const resolve = (v: unknown, depth = 0): unknown => {
    if (typeof v !== 'string' || depth > 8) return v;
    const m = /^\{(.+)\}$/.exec(v.trim());
    return m ? resolve(flat.get(m[1]!)?.value, depth + 1) : v;
  };

  for (const [path, { value, type }] of flat) {
    const v = resolve(value);
    const t = (type ?? '').toLowerCase();
    const tokenName = path.replace(/\./g, '-');
    let ok = false;
    if (t === 'color') ok = add(ds, 'color', tokenName, v);
    else if (t === 'fontfamily' || t === 'fontfamilies') ok = add(ds, 'font', tokenName, v);
    else if (t === 'fontsize' || t === 'fontsizes') ok = add(ds, 'fontSize', tokenName, v);
    else if (t === 'borderradius') ok = add(ds, 'radius', tokenName, v);
    else if (t === 'spacing' || t === 'sizing') ok = add(ds, 'spacing', tokenName, v);
    else if (t === 'typography' && v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      ok = add(ds, 'fontSize', tokenName, resolve(o.fontSize));
      if (o.fontFamily) add(ds, 'font', tokenName, resolve(o.fontFamily));
    } else if (t === '' && typeof v === 'string' && parseColor(v)) {
      ok = add(ds, 'color', tokenName, v);
    } else if (t === 'dimension' || t === '' || t === 'number') {
      const b = bucketFromPath(path);
      ok = b !== null && b !== 'font' ? add(ds, b, tokenName, v) : t === '' ? add(ds, null, tokenName, v) : add(ds, 'spacing', tokenName, v);
    } else continue; // shadows, durations, weights…: not checked
    if (!ok) ds.skipped++;
  }
  return ds;
}

// ---------- CSS variables & Tailwind v4 @theme ----------

const TW_TEXT: Record<string, number> = { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36, '5xl': 48, '6xl': 60, '7xl': 72, '8xl': 96, '9xl': 128 };
const TW_RADIUS: Record<string, number> = { xs: 2, sm: 4, md: 6, lg: 8, xl: 12, '2xl': 16, '3xl': 24, '4xl': 32, full: 9999 };
const TW3_SPACING = [0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 208, 224, 240, 256, 288, 320, 384];

function tailwindDefaults(ds: DesignSystem, parts: { colors: boolean; spacing: boolean; text: boolean; radius: boolean }, v4: boolean) {
  if (parts.colors) for (const [n, v] of Object.entries(palette.colors as Record<string, string>)) add(ds, 'color', n, v);
  if (parts.spacing) {
    if (v4) ds.spacingBase ??= 4;
    else for (const px of TW3_SPACING) ds.spacing.push({ name: `${px / 4}`, px });
  }
  if (parts.text) for (const [n, px] of Object.entries(TW_TEXT)) ds.fontSizes.push({ name: `text-${n}`, px });
  if (parts.radius) for (const [n, px] of Object.entries(TW_RADIUS)) ds.radius.push({ name: `rounded-${n}`, px });
}

function fromCss(src: string, name: string): DesignSystem {
  const isTw4 = /@theme\b/.test(src);
  const ds = empty(name, isTw4 ? 'tailwind4' : 'css');
  const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = new Map<string, string>();
  for (const m of css.matchAll(/(--[\w-]+(?:\\\*|\*)?)\s*:\s*([^;}]+)/g)) vars.set(m[1]!.replace('\\', ''), m[2]!.trim());
  const resolve = (v: string, depth = 0): string =>
    depth > 8 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (_, n: string, fb?: string) => resolve(vars.get(n) ?? fb ?? '', depth + 1));

  const reset = (ns: string) => vars.get(`--${ns}-*`) === 'initial' || vars.get('--*') === 'initial';
  for (const [key, raw] of vars) {
    if (key.endsWith('*')) continue;
    const n = key.slice(2);
    if (n.includes('--')) continue; // --text-xs--line-height & other sub-properties
    const v = resolve(raw);
    let bucket: Bucket;
    if (isTw4 && n === 'spacing') { const px = toPx(v); if (px) ds.spacingBase = px; continue; }
    if (/^colou?r-/.test(n) || parseColor(v)) bucket = 'color';
    else if (/^(spacing|space)-/.test(n)) bucket = 'spacing';
    else if (/^(text|font-size)-/.test(n)) bucket = 'fontSize';
    else if (/^(radius|rounded)-/.test(n)) bucket = 'radius';
    else if (/^font-/.test(n) && !/^font-weight/.test(n)) bucket = toPx(v) !== null ? 'fontSize' : 'font';
    else if (/^(breakpoint|screen|container|shadow|inset-shadow|drop-shadow|blur|perspective|aspect|ease|animate|leading|tracking|font-weight|default-)/.test(n)) continue;
    else bucket = bucketFromPath(n);
    if (bucket === null) continue;
    if (!add(ds, bucket, n, v)) ds.skipped++;
  }
  if (isTw4) tailwindDefaults(ds, { colors: !reset('color'), spacing: !reset('spacing'), text: !reset('text'), radius: !reset('radius') }, true);
  return ds;
}

// ---------- Tailwind v3 config (JS object literal, no eval) ----------

/** Parses a JS object/array literal. Anything that is not a literal (function, variable, spread) becomes `undefined`. */
export function parseJsLiteral(src: string): { value: unknown; skipped: number } {
  let i = 0, skipped = 0;
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i]!)) i++;
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
      return;
    }
  };
  const str = (): string => {
    const q = src[i++]!;
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') { i++; out += src[i++] ?? ''; } else out += src[i++];
    }
    i++;
    return out;
  };
  /** Skips an unparseable expression up to the next top-level , } or ]. */
  const skipExpr = () => {
    let depth = 0;
    skipped++;
    while (i < src.length) {
      const ch = src[i]!;
      if (ch === '"' || ch === "'" || ch === '`') { str(); continue; }
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) { if (depth === 0) return; depth--; }
      else if (ch === ',' && depth === 0) return;
      i++;
    }
  };
  const value = (): unknown => {
    ws();
    const ch = src[i];
    if (ch === '{') {
      i++;
      const o: Record<string, unknown> = {};
      for (;;) {
        ws();
        if (src[i] === '}') { i++; return o; }
        if (src.startsWith('...', i)) { skipExpr(); }
        else {
          let key: string;
          if (src[i] === '"' || src[i] === "'" || src[i] === '`') key = str();
          else if (src[i] === '[') { skipExpr(); key = ''; }
          else { const m = /^[\w$-]+/.exec(src.slice(i)); key = m?.[0] ?? ''; i += key.length; if (!key) { skipExpr(); } }
          ws();
          if (src[i] === ':') { i++; const v = value(); if (key) o[key] = v; }
          else if (src[i] === '(') { skipExpr(); } // method shorthand
        }
        ws();
        if (src[i] === ',') i++;
        else if (src[i] === '}') { i++; return o; }
        else if (i >= src.length) return o;
      }
    }
    if (ch === '[') {
      i++;
      const a: unknown[] = [];
      for (;;) {
        ws();
        if (src[i] === ']') { i++; return a; }
        const v = value();
        if (v !== undefined) a.push(v); // spreads & expressions are dropped
        ws();
        if (src[i] === ',') i++;
        else if (src[i] === ']') { i++; return a; }
        else if (i >= src.length) return a;
      }
    }
    if (ch === '"' || ch === "'") return str();
    if (ch === '`') { const s = str(); if (s.includes('${')) { skipped++; return undefined; } return s; }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (num && !/[\w$]/.test(src[i + num[0].length] ?? '')) { i += num[0].length; return parseFloat(num[0]); }
    const lit = /^(true|false|null)\b/.exec(src.slice(i));
    if (lit) { i += lit[0].length; return lit[0] === 'true' ? true : lit[0] === 'false' ? false : null; }
    skipExpr();
    return undefined;
  };
  return { value: value(), skipped };
}

function fromTailwind3(src: string, name: string): DesignSystem {
  const ds = empty(name, 'tailwind3');
  const start = /(?:module\.exports\s*=|export\s+default)\s*(?:defineConfig\s*\()?\s*/.exec(src);
  const objStart = src.indexOf('{', start ? start.index + start[0].length - 1 : 0);
  const { value, skipped } = parseJsLiteral(src.slice(objStart));
  ds.skipped += skipped;
  const config = (value ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const theme = (config.theme ?? {}) as Record<string, unknown>;
  const extend = (theme.extend ?? {}) as Record<string, unknown>;

  const flatten = (obj: unknown, prefix: string, bucket: Bucket) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const n = k === 'DEFAULT' ? prefix : prefix ? `${prefix}-${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, n, bucket);
      else if (v === undefined) continue; // non-literal, already counted
      else if (!add(ds, bucket, n, v)) {
        if (!(typeof v === 'string' && /^(inherit|currentColor|transparent|current)$/i.test(v))) ds.skipped++;
      }
    }
  };
  for (const src of [theme, extend]) {
    flatten(src.colors, '', 'color');
    flatten(src.spacing, '', 'spacing');
    flatten(src.fontSize, 'text', 'fontSize');
    flatten(src.borderRadius, 'rounded', 'radius');
    if (src.fontFamily && typeof src.fontFamily === 'object') {
      for (const [k, v] of Object.entries(src.fontFamily as Record<string, unknown>)) add(ds, 'font', `font-${k}`, v);
    }
  }
  // Keys under theme.extend add to Tailwind's defaults; keys directly under theme replace them.
  tailwindDefaults(ds, { colors: !theme.colors, spacing: !theme.spacing, text: !theme.fontSize, radius: !theme.borderRadius }, false);
  return ds;
}

// ---------- entry points ----------

/** Reads a design system from file text. Throws with a readable message if nothing usable is found. */
export function parseDesignSystem(text: string, fileName = 'Pasted tokens'): DesignSystem {
  const t = text.trim();
  const name = fileName.replace(/\.[a-z]+$/i, '');
  let ds: DesignSystem;
  if (/^[{[]/.test(t)) {
    let doc: unknown;
    try { doc = JSON.parse(t); } catch { doc = parseJsLiteral(t).value; }
    ds = fromDtcg((doc ?? {}) as Record<string, unknown>, name);
  } else if (/module\.exports|export\s+default|require\(|defineConfig/.test(t)) {
    ds = fromTailwind3(t, name);
  } else if (/--[\w-]+\s*:/.test(t)) {
    ds = fromCss(t, name);
  } else {
    throw new Error('Unrecognised format. Use W3C Design Tokens JSON, a Tailwind config or CSS variables (@theme).');
  }
  dedupe(ds);
  if (!ds.colors.length && !ds.spacing.length && !ds.spacingBase && !ds.fontSizes.length && !ds.radius.length && !ds.fonts.length) {
    throw new Error('No colour, spacing, font-size, radius or font tokens found in this file.');
  }
  return ds;
}

/** A Token Extractor result as a design system (e.g. extract a reference site, then check other pages against it). */
export function fromTokenSet(t: TokenSet): DesignSystem {
  const ds = empty(`Extracted from ${hostOf(t.source)}`, 'extracted');
  for (const c of t.colors) add(ds, 'color', c.name, c.value);
  for (const s of t.spacing.tokens) ds.spacing.push({ name: s.name, px: s.px });
  for (const x of t.text) add(ds, 'fontSize', x.name, x.size);
  for (const r of t.radius) add(ds, 'radius', r.name, r.value);
  for (const f of t.fonts) add(ds, 'font', f.name, f.value);
  dedupe(ds);
  return ds;
}

const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

function dedupe(ds: DesignSystem) {
  const uniq = <T>(list: T[], key: (x: T) => string) => { const seen = new Set<string>(); return list.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; }); };
  ds.colors = uniq(ds.colors, (c) => c.hex);
  ds.spacing = uniq(ds.spacing, (s) => `${s.px}`).sort((a, b) => a.px - b.px);
  ds.fontSizes = uniq(ds.fontSizes, (s) => `${s.px}`).sort((a, b) => a.px - b.px);
  ds.radius = uniq(ds.radius, (s) => `${s.px}`).sort((a, b) => a.px - b.px);
  ds.fonts = uniq(ds.fonts, (f) => firstFamily(f.family));
}

export function describeSystem(ds: DesignSystem): string {
  const spacing = ds.spacingBase ? `${ds.spacingBase}px spacing scale` : `${ds.spacing.length} spacing`;
  return `${ds.colors.length} colours · ${spacing} · ${ds.fontSizes.length} font sizes · ${ds.radius.length} radii · ${ds.fonts.length} fonts`;
}

// ---------- check ----------

const COLOR_MATCH_DE = 0.006; // 8-bit rounding of the same colour
const PX_TOL = 0.5;

export interface Coverage { inSystem: number; total: number }
export interface SystemCheck {
  items: AuditItem[];
  coverage: { colors: Coverage; spacing: Coverage; fontSizes: Coverage; radius: Coverage; fonts: Coverage };
}

interface SysColor extends DsColor { rgba: Rgba; o: Oklch }
const sysColors = (ds: DesignSystem): SysColor[] =>
  ds.colors.map((c) => { const rgba = parseColor(c.hex)!; return { ...c, rgba, o: rgbToOklch(rgba) }; });

/** Nearest system colour by OKLab distance (alpha ignored: opacity modifiers on a system colour count as in-system). */
export function nearestColor(c: Rgba, colors: SysColor[]): { token: SysColor; de: number } | null {
  const o = rgbToOklch(c);
  let best: SysColor | null = null, bestDe = Infinity;
  for (const s of colors) { const de = deltaE(o, s.o); if (de < bestDe) { best = s; bestDe = de; } }
  return best ? { token: best, de: bestDe } : null;
}

function nearestLength(px: number, list: DsLength[], base?: number): { name: string; px: number } | null {
  const cands = [...list];
  if (base) for (const k of [Math.floor(px / base), Math.ceil(px / base)]) cands.push({ name: `step ${k}`, px: k * base });
  let best: DsLength | null = null;
  for (const c of cands) if (!best || Math.abs(c.px - px) < Math.abs(best.px - px)) best = c;
  return best;
}

const onScale = (px: number, list: DsLength[], base?: number) =>
  list.some((t) => Math.abs(t.px - px) <= PX_TOL) || (!!base && Math.abs(px / base - Math.round(px / base)) * base <= PX_TOL);

export function checkSystem(raw: RawStyles, ds: DesignSystem): SystemCheck {
  const items: AuditItem[] = [];
  const cov = () => ({ inSystem: 0, total: 0 });
  const coverage = { colors: cov(), spacing: cov(), fontSizes: cov(), radius: cov(), fonts: cov() };

  // Colours: merge text/background/border usage by hex.
  if (ds.colors.length) {
    const colors = sysColors(ds);
    const uses = new Map<string, { n: number; roles: Set<string>; rgba: Rgba }>();
    for (const role of ['text', 'background', 'border'] as const) {
      for (const [v, n] of raw.colors[role]) {
        const c = parseColor(v);
        if (!c || c.a === 0) continue;
        const hex = toHex(c);
        const u = uses.get(hex) ?? { n: 0, roles: new Set(), rgba: c };
        u.n += n; u.roles.add(role);
        uses.set(hex, u);
      }
    }
    for (const [hex, u] of [...uses].sort((a, b) => b[1].n - a[1].n)) {
      const near = nearestColor({ ...u.rgba, a: 1 }, colors);
      coverage.colors.total += u.n;
      if (near && near.de < COLOR_MATCH_DE) { coverage.colors.inSystem += u.n; continue; }
      items.push({
        kind: 'system', title: `${hex} not in system`, count: u.n,
        detail: `${[...u.roles].join(', ')}${near ? ` · nearest ${near.token.name} ${near.token.hex} (ΔE ${(near.de * 100).toFixed(1)})` : ''}`,
        query: { kind: 'color', hexes: [hex] },
      });
    }
  }

  const lengths = (label: string, values: [number, number][], list: DsLength[], c: Coverage, query: (px: number) => AuditItem['query'], base?: number) => {
    if (!list.length && !base) return;
    for (const [px, n] of values.sort((a, b) => b[1] - a[1])) {
      c.total += n;
      if (onScale(px, list, base)) { c.inSystem += n; continue; }
      const near = nearestLength(px, list, base);
      items.push({ kind: 'system', title: `${+px.toFixed(2)}px ${label} not in system`, count: n, detail: near ? `nearest ${near.name} (${near.px}px)` : '', query: query(px) });
    }
  };
  lengths('spacing', raw.spacing.map(([v, n]) => [parseFloat(v), n]), ds.spacing, coverage.spacing, (px) => ({ kind: 'spacing', px }), ds.spacingBase);

  const sizes = new Map<number, number>();
  for (const [key, n] of raw.text) { const px = parseFloat(key.split('|')[0] ?? ''); if (px) sizes.set(px, (sizes.get(px) ?? 0) + n); }
  lengths('text', [...sizes], ds.fontSizes, coverage.fontSizes, (px) => ({ kind: 'size', px }));

  const radii = new Map<number, number>();
  for (const [v, n] of raw.radius) {
    if (!v.endsWith('px')) continue; // % radii (circles) aren't on a px scale
    const px = Math.min(parseFloat(v), 9999);
    radii.set(px, (radii.get(px) ?? 0) + n);
  }
  if (ds.radius.length) {
    const full = ds.radius.some((r) => r.px >= 500);
    const vals = [...radii].filter(([px, n]) => { if (full && px >= 500) { coverage.radius.total += n; coverage.radius.inSystem += n; return false; } return true; });
    lengths('radius', vals, ds.radius, coverage.radius, (px) => ({ kind: 'radius', px }));
  }

  if (ds.fonts.length) {
    const known = new Set(ds.fonts.map((f) => firstFamily(f.family)));
    const display = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
    const byFamily = new Map<string, { n: number; label: string }>();
    for (const [stack, n] of raw.families) {
      const f = firstFamily(stack);
      const e = byFamily.get(f) ?? { n: 0, label: display(stack) };
      e.n += n;
      byFamily.set(f, e);
    }
    const sysNames = ds.fonts.map((f) => display(f.family)).slice(0, 4).join(', ');
    for (const [family, { n, label }] of [...byFamily].sort((a, b) => b[1].n - a[1].n)) {
      coverage.fonts.total += n;
      if (known.has(family)) { coverage.fonts.inSystem += n; continue; }
      items.push({ kind: 'system', title: `${label} font not in system`, count: n, detail: `system fonts: ${sysNames}`, query: { kind: 'family', family } });
    }
  }

  items.sort((a, b) => b.count - a.count);
  return { items, coverage };
}

export const pct = (c: Coverage) => (c.total ? Math.round((c.inSystem / c.total) * 100) : 100);
