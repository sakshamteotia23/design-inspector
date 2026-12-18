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

/** Parses #hex, rgb()/rgba() (legacy & space syntax), hsl(), oklch(), oklab(), lab(), lch() & color(srgb|display-p3|xyz …). */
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
  // Modern computed colours (Chrome reports color-mix(), lab() & wide-gamut values in these forms).
  m = /^(oklab|lab|lch|hsla?|color)\((.+)\)$/.exec(s);
  if (m) {
    const fn = m[1]!;
    const [body, alphaPart] = m[2]!.split('/') as [string, string?];
    const a = alphaPart ? pct(alphaPart.trim(), 1) : 1;
    const t = body.split(/[\s,]+/).filter(Boolean);
    if (fn === 'oklab') {
      const l = pct(t[0], 1), A = pct(t[1], 0.4), B = pct(t[2], 0.4);
      return oklchToRgb({ l, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI, a });
    }
    if (fn === 'lab' || fn === 'lch') {
      const L = pct(t[0], 100);
      let A = pct(t[1], 125), B = pct(t[2], 125);
      if (fn === 'lch') { const C = pct(t[1], 150), H = (parseFloat(t[2] ?? '0') || 0) * Math.PI / 180; A = C * Math.cos(H); B = C * Math.sin(H); }
      return fromXyzD50(labToXyzD50(L, A, B), a);
    }
    if (fn.startsWith('hsl')) {
      const h = ((parseFloat(t[0] ?? '0') || 0) % 360 + 360) % 360, sat = pct(t[1], 100) / 100, li = pct(t[2], 100) / 100;
      const f = (n: number) => { const k = (n + h / 30) % 12; return li - sat * Math.min(li, 1 - li) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
      return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a: alphaPart ? a : t[3] ? pct(t[3], 1) : 1 };
    }
    // color(<space> r g b)
    const [space, ...ch] = t;
    const [x = 0, y = 0, z = 0] = ch.map((v) => pct(v, 1));
    if (space === 'srgb') return { r: Math.round(clamp(x, 0, 1) * 255), g: Math.round(clamp(y, 0, 1) * 255), b: Math.round(clamp(z, 0, 1) * 255), a };
    if (space === 'srgb-linear') return fromLinear([x, y, z], a);
    if (space === 'display-p3') {
      const [lr, lg, lb] = [x, y, z].map((v) => toLinear(v));
      // display-p3 linear -> XYZ D65 -> linear sRGB
      const X = 0.4865709486 * lr! + 0.2656676932 * lg! + 0.1982172852 * lb!;
      const Y = 0.2289745641 * lr! + 0.6917385218 * lg! + 0.0792869141 * lb!;
      const Z = 0.0451133819 * lg! + 1.0439443689 * lb!;
      return fromXyzD65([X, Y, Z], a);
    }
    if (space === 'xyz' || space === 'xyz-d65') return fromXyzD65([x, y, z], a);
    if (space === 'xyz-d50') return fromXyzD50([x, y, z], a);
  }
  return null;
}

/** Number or percentage; `full` is what 100% means for this channel. "none" is 0. */
function pct(v: string | undefined, full: number): number {
  if (!v || v === 'none') return 0;
  return v.endsWith('%') ? (parseFloat(v) / 100) * full : parseFloat(v) || 0;
}

function fromLinear([r, g, b]: number[], a: number): Rgba {
  const [R, G, B] = [r!, g!, b!].map((v) => Math.round(clamp(toGamma(v), 0, 1) * 255)) as [number, number, number];
  return { r: R, g: G, b: B, a };
}

function fromXyzD65([X, Y, Z]: number[], a: number): Rgba {
  return fromLinear([
    3.2409699419 * X! - 1.5373831776 * Y! - 0.4986107603 * Z!,
    -0.9692436363 * X! + 1.8759675015 * Y! + 0.0415550574 * Z!,
    0.0556300797 * X! - 0.2039769589 * Y! + 1.0569715142 * Z!,
  ], a);
}

/** Bradford-adapted D50 -> D65. */
function fromXyzD50([X, Y, Z]: number[], a: number): Rgba {
  return fromXyzD65([
    0.9554734528 * X! - 0.0230985369 * Y! + 0.0632593086 * Z!,
    -0.0283697094 * X! + 1.0099954580 * Y! + 0.0210413990 * Z!,
    0.0123140017 * X! - 0.0205076964 * Y! + 1.3303659366 * Z!,
  ], a);
}

/** CIE Lab (D50) -> XYZ D50. */
function labToXyzD50(L: number, A: number, B: number): number[] {
  const e = 216 / 24389, k = 24389 / 27;
  const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - B / 200;
  const inv = (f: number) => (f ** 3 > e ? f ** 3 : (116 * f - 16) / k);
  return [inv(fx) * 0.96422, (L > k * e ? fy ** 3 : L / k) * 1, inv(fz) * 0.82521];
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
