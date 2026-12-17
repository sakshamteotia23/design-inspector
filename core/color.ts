// Pure colour conversion (no DOM). sRGB <-> OKLCH via OKLab (Björn Ottosson).

export interface Rgba { r: number; g: number; b: number; a: number } // r,g,b 0-255; a 0-1
export interface Oklch { l: number; c: number; h: number; a: number } // l 0-1, c ~0-0.4, h degrees

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function rgbToOklch({ r, g, b, a }: Rgba): Oklch {
  const [lr, lg, lb] = [r, g, b].map((v) => toLinear(v / 255)) as [number, number, number];
  const l_ = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m_ = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s_ = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.hypot(A, B);
  const h = c < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h, a };
}

export function oklchToRgb({ l, c, h, a }: Oklch): Rgba {
  const hr = (h * Math.PI) / 180;
  const A = c * Math.cos(hr);
  const B = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  const [r, g, b] = lin.map((v) => Math.round(clamp(toGamma(v), 0, 1) * 255)) as [number, number, number];
  return { r, g, b, a };
}

/** Parses #hex, rgb()/rgba() (legacy & space syntax) and oklch(). */
export function parseColor(css: string): Rgba | null {
  const s = css.trim().toLowerCase();
  const nums = (body: string) =>
    body.split(/[\s,/]+/).filter(Boolean).map((t) => (t.endsWith('%') ? parseFloat(t) / 100 : t === 'none' ? 0 : parseFloat(t)));
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\((.+)\)$/.exec(s);
  if (m) {
    const [r = 0, g = 0, b = 0, a = 1] = nums(m[1]!);
    return { r, g, b, a };
  }
  m = /^oklch\((.+)\)$/.exec(s);
  if (m) {
    const parts = m[1]!.split(/[\s/]+/).filter(Boolean);
    const l = parts[0]!.endsWith('%') ? parseFloat(parts[0]!) / 100 : parseFloat(parts[0]!);
    const c = parseFloat(parts[1] ?? '0') || 0;
    const h = parseFloat(parts[2] ?? '0') || 0;
    const a = parts[3] ? (parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1;
    return oklchToRgb({ l, c, h, a });
  }
  return null;
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');

export function toHex({ r, g, b, a }: Rgba): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a < 1 ? hex2(a * 255) : ''}`;
}

export function formatOklch(o: Oklch): string {
  const alpha = o.a < 1 ? ` / ${+o.a.toFixed(2)}` : '';
  return `oklch(${+(o.l * 100).toFixed(1)}% ${+o.c.toFixed(3)} ${+o.h.toFixed(1)}${alpha})`;
}

// ---------- Contrast (WCAG 2.x) ----------

/** Paints `top` over an opaque `bottom` (alpha compositing). */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a;
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1,
  };
}

export function luminance({ r, g, b }: Rgba): number {
  const [lr, lg, lb] = [r, g, b].map((v) => toLinear(v / 255)) as [number, number, number];
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
