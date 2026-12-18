// Pure: value -> copy format (HEX, RGB, HSL, OKLCH, Tailwind; px, rem, Tailwind). No DOM.
import { formatOklch, parseColor, rgbToOklch, toHex, type Oklch, type Rgba } from './color';
import { deltaE } from './tokens';
import palette from './tailwind-palette.json';

export type ColorFormat = 'hex' | 'rgb' | 'hsl' | 'oklch' | 'tailwind';
export type LengthFormat = 'px' | 'rem' | 'tailwind';
export interface CopyFormat { color: ColorFormat; length: LengthFormat }

export const COLOR_FORMATS: Record<ColorFormat, string> = { hex: 'HEX', rgb: 'RGB', hsl: 'HSL', oklch: 'OKLCH', tailwind: 'Tailwind' };
export const LENGTH_FORMATS: Record<LengthFormat, string> = { px: 'px', rem: 'rem', tailwind: 'Tailwind' };
export const DEFAULT_FORMAT: CopyFormat = { color: 'hex', length: 'px' };

/** Where a colour is used: picks the Tailwind utility prefix. */
export type ColorRole = 'text' | 'bg' | 'border';
/** What a length is: picks the Tailwind utility. Spacing utilities (p, m, gap…) share the spacing scale. */
export type LengthRole = 'p' | 'm' | 'gap' | 'w' | 'h' | 'text' | 'leading' | 'tracking' | 'rounded' | 'size';

/** What a copyable value is, so the panel can convert it to the chosen format. */
export type CopySpec =
  | { kind: 'color'; role?: ColorRole }
  | { kind: 'length'; role?: LengthRole; fontSize?: number }
  | { kind: 'text' };

const r = (n: number, d = 2) => +n.toFixed(d);

// ---------- colour ----------

export function toRgbString({ r: R, g, b, a }: Rgba): string {
  const [x, y, z] = [R, g, b].map((v) => Math.round(v));
  return a < 1 ? `rgba(${x}, ${y}, ${z}, ${r(a)})` : `rgb(${x}, ${y}, ${z})`;
}

export function toHslString({ r: R, g, b, a }: Rgba): string {
  const [rr, gg, bb] = [R / 255, g / 255, b / 255] as [number, number, number];
  const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0, s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === rr ? ((gg - bb) / d) % 6 : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  const body = `${Math.round(h)}, ${r(s * 100, 1)}%, ${r(l * 100, 1)}%`;
  return a < 1 ? `hsla(${body}, ${r(a)})` : `hsl(${body})`;
}

interface PaletteColor { name: string; rgba: Rgba; o: Oklch }
let paletteCache: PaletteColor[] | null = null;
function tailwindPalette(): PaletteColor[] {
  // v4 (OKLCH) first, then v3 (hex): same names, slightly different values; a site may use either.
  paletteCache ??= [...Object.entries(palette.colors as Record<string, string>), ...Object.entries(palette.v3 as Record<string, string>)].map(([name, v]) => {
    const rgba = parseColor(v)!;
    return { name, rgba, o: rgbToOklch(rgba) };
  });
  return paletteCache;
}

/** Below this OKLab distance a colour counts as the palette colour (8-bit rounding of an OKLCH value). */
const PALETTE_DE = 0.006;

/** Nearest Tailwind default palette colour (v4 or v3), if the value is (practically) that colour. */
export function tailwindColorName(c: Rgba): string | null {
  const o = rgbToOklch(c);
  let best: PaletteColor | null = null, bestDe = Infinity;
  for (const p of tailwindPalette()) {
    const de = deltaE(o, p.o);
    if (de < bestDe) { best = p; bestDe = de; }
  }
  return best && bestDe < PALETTE_DE ? best.name : null;
}

/** e.g. text-blue-600, bg-white/80, border-[#1a2b3c]. Without a role: the palette name, e.g. blue-600. */
export function toTailwindColor(c: Rgba, role?: ColorRole): string {
  const name = tailwindColorName({ ...c, a: 1 });
  const alpha = c.a < 1 ? `/${Math.round(c.a * 100)}` : '';
  const value = name ? `${name}${alpha}` : `[${toHex(c)}]`;
  return role ? `${role}-${value}` : value;
}

export function formatColor(value: string, f: ColorFormat, role?: ColorRole): string {
  const c = parseColor(value);
  if (!c) return value;
  switch (f) {
    case 'hex': return toHex(c);
    case 'rgb': return toRgbString(c);
    case 'hsl': return toHslString(c);
    case 'oklch': return formatOklch(rgbToOklch(c));
    case 'tailwind': return toTailwindColor(c, role);
  }
}

// ---------- length ----------

const TEXT: Record<number, string> = { 12: 'xs', 14: 'sm', 16: 'base', 18: 'lg', 20: 'xl', 24: '2xl', 30: '3xl', 36: '4xl', 48: '5xl', 60: '6xl', 72: '7xl', 96: '8xl', 128: '9xl' };
const RADIUS: Record<number, string> = { 2: 'xs', 4: 'sm', 6: 'md', 8: 'lg', 12: 'xl', 16: '2xl', 24: '3xl', 32: '4xl' };
const TRACKING: Record<string, string> = { '-0.05': 'tighter', '-0.025': 'tight', '0': 'normal', '0.025': 'wide', '0.05': 'wider', '0.1': 'widest' };

/** Tailwind v4 spacing scale: 1 unit = 0.25rem = 4px at a 16px root. */
const step = (px: number) => { const q = px / 4; return Number.isInteger(q * 4) ? `${q}` : null; };

function tailwindLength(px: number, role: string, fontSize?: number): string {
  const arb = `[${r(px)}px]`;
  const neg = px < 0 ? '-' : '';
  const abs = Math.abs(px);
  switch (role) {
    case 'text': return `text-${TEXT[r(px)] ?? arb}`;
    case 'rounded': return px >= 500 ? 'rounded-full' : `rounded-${RADIUS[r(px)] ?? arb}`;
    case 'tracking': {
      const em = fontSize ? `${r(px / fontSize, 3)}` : null;
      return `tracking-${(em && TRACKING[em]) ?? arb}`;
    }
    default: return `${neg}${role}-${step(abs) ?? `[${r(abs)}px]`}`;
  }
}

/** Converts every px value in a CSS value ("8px 16px", "24px") to the chosen unit. */
export function formatLength(value: string, f: LengthFormat, role: LengthRole = 'p', rootPx = 16, fontSize?: number): string {
  // px values if any ("16px · 1rem"), else bare numbers ("8 16" from the box model, "320 × 48").
  const re = value.includes('px') ? /(-?\d*\.?\d+)px/g : /(?<![\w.])(-?\d*\.?\d+)(?![\w.%])/g;
  const nums = [...value.matchAll(re)].map((m) => parseFloat(m[1]!));
  if (!nums.length) return value;
  // Only the px values are copied: "16px · 1rem" (as displayed) copies as "16px".
  if (f === 'px') return nums.map((n) => `${r(n)}px`).join(' ');
  if (f === 'rem') return nums.map((n) => (n === 0 ? '0' : `${r(n / rootPx, 4)}rem`)).join(' ');
  // Tailwind: 1, 2 or 4 sides map to p-4 / py-2 px-4 / pt-… pr-… (padding & margin only).
  if (nums.length > 1 && (role === 'p' || role === 'm')) {
    const [t = 0, rr = t, b = t, l = rr] = nums as [number, number?, number?, number?];
    const parts: [string, number][] = t === b && rr === l ? [['y', t], ['x', rr]] : [['t', t], ['r', rr], ['b', b], ['l', l]];
    const set = parts.filter(([, v]) => v !== 0);
    return set.length ? set.map(([s, v]) => tailwindLength(v, `${role}${s}`)).join(' ') : `${role}-0`;
  }
  if (nums.length === 2 && role === 'gap') return `${tailwindLength(nums[0]!, 'gap-y')} ${tailwindLength(nums[1]!, 'gap-x')}`;
  if (nums.length === 2 && role === 'size') return `w-${step(nums[0]!) ?? `[${r(nums[0]!)}px]`} h-${step(nums[1]!) ?? `[${r(nums[1]!)}px]`}`;
  return tailwindLength(nums[0]!, role === 'size' ? 'w' : role, fontSize);
}

/** One entry point for the panel: converts `value` per its spec & the user's chosen format. */
export function formatValue(value: string, spec: CopySpec, f: CopyFormat): string {
  if (spec.kind === 'color') return formatColor(value, f.color, spec.role);
  if (spec.kind === 'length') return formatLength(value, f.length, spec.role, 16, spec.fontSize);
  return value;
}
