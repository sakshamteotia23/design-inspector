// Pure: text/background colour report with WCAG 2.x pass/fail (no DOM).
import { composite, contrastRatio, formatOklch, oklchToRgb, parseColor, rgbToOklch, toHex, type Rgba } from './color';
import { deltaE } from './tokens';

export interface RawColor {
  color: string;          // computed `color`
  backgrounds: string[];  // computed background-color of the element & its ancestors, nearest first
  hasImageBg: boolean;    // a background-image sits under the text: contrast is approximate
  fontSize: string;
  fontWeight: string;
  tag: string;
  text: string;
}

export interface ColorInfo {
  fgHex: string;
  fgOklch: string;
  bgHex: string;
  bgOklch: string;
  ratio: number;          // 1-21, 2 decimals
  large: boolean;         // WCAG "large text": >= 24px, or >= 18.66px & bold
  aa: boolean;
  aaa: boolean;
  approximate: boolean;
  tag: string;
  text: string;
  short: string;
  /** AA target for this text: 4.5, or 3 for large text. */
  target: number;
  /** Only when the text fails AA. */
  fix?: ContrastFix;
}

/** A named colour the fix may suggest (design-system tokens). */
export interface NamedColor { name: string; hex: string }

export interface ContrastFix {
  /** Passing design-system colour closest in hue & chroma to the text colour (none if every passing token is a different hue). */
  token?: { name: string; hex: string; ratio: number };
  /** Same hue & chroma, lightness moved just far enough to pass. */
  adjusted: { hex: string; ratio: number };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Beyond this hue/chroma distance (OKLab a,b) a token is a different colour, not a fix: e.g. slate for amber text. */
const TOKEN_DE = 0.08;

/** Suggests the closest passing text colour: a design-system token if any passes, plus a lightness-only tweak. */
export function suggestFix(fg: Rgba, bg: Rgba, target: number, tokens: NamedColor[] = []): ContrastFix {
  const o = rgbToOklch(fg);
  let token: ContrastFix['token'];
  let best = Infinity;
  for (const t of tokens) {
    const c = parseColor(t.hex);
    if (!c || c.a < 1) continue;
    const ratio = contrastRatio(c, bg);
    if (ratio < target) continue;
    // The fix changes lightness, so only hue & chroma must stay close; lightness just breaks ties.
    const t2 = rgbToOklch(c);
    const hueChroma = deltaE({ ...o, l: 0 }, { ...t2, l: 0 });
    if (hueChroma > TOKEN_DE) continue;
    const score = hueChroma + 0.25 * Math.abs(o.l - t2.l);
    if (score < best) { best = score; token = { name: t.name, hex: toHex(c), ratio: r2(ratio) }; }
  }
  // Walk lightness up & down in small steps; keep whichever passes with the smaller change.
  let adjusted: ContrastFix['adjusted'] | null = null;
  for (let d = 0.005; d <= 1 && !adjusted; d += 0.005) {
    for (const l of [o.l - d, o.l + d]) {
      if (l < 0 || l > 1) continue;
      const c = oklchToRgb({ ...o, l, a: 1 });
      const ratio = contrastRatio(c, bg);
      if (ratio >= target) { adjusted = { hex: toHex(c), ratio: r2(ratio) }; break; }
    }
  }
  adjusted ??= contrastRatio({ r: 0, g: 0, b: 0, a: 1 }, bg) >= contrastRatio({ r: 255, g: 255, b: 255, a: 1 }, bg)
    ? { hex: '#000000', ratio: r2(contrastRatio({ r: 0, g: 0, b: 0, a: 1 }, bg)) }
    : { hex: '#ffffff', ratio: r2(contrastRatio({ r: 255, g: 255, b: 255, a: 1 }, bg)) };
  return { token, adjusted };
}

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

/** Effective background: composites ancestor backgrounds (nearest on top) over white. */
export function effectiveBackground(backgrounds: string[]): Rgba {
  const layers: Rgba[] = [];
  for (const b of backgrounds) {
    const c = parseColor(b);
    if (!c || c.a === 0) continue;
    layers.push(c);
    if (c.a >= 1) break;
  }
  return layers.reduceRight<Rgba>((under, top) => composite(top, under), WHITE);
}

export function describeColor(raw: RawColor, tokens?: NamedColor[]): ColorInfo {
  const bg = effectiveBackground(raw.backgrounds);
  const fgRaw = parseColor(raw.color) ?? { r: 0, g: 0, b: 0, a: 1 };
  const fg = fgRaw.a < 1 ? composite(fgRaw, bg) : fgRaw;
  const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
  const size = parseFloat(raw.fontSize) || 16;
  const large = size >= 24 || (size >= 18.66 && parseInt(raw.fontWeight, 10) >= 700);
  const fgHex = toHex(fgRaw);
  const bgHex = toHex(bg);
  const target = large ? 3 : 4.5;
  const fix = ratio < target ? suggestFix(fg, bg, target, tokens) : undefined;
  const hint = fix ? ` → ${fix.token ? `${fix.token.name} ${fix.token.hex} (${fix.token.ratio}:1)` : `${fix.adjusted.hex} (${fix.adjusted.ratio}:1)`}` : '';
  return {
    fgHex,
    fgOklch: formatOklch(rgbToOklch(fgRaw)),
    bgHex,
    bgOklch: formatOklch(rgbToOklch(bg)),
    ratio,
    large,
    aa: ratio >= (large ? 3 : 4.5),
    aaa: ratio >= (large ? 4.5 : 7),
    approximate: raw.hasImageBg,
    tag: raw.tag,
    text: raw.text,
    short: `${fgHex} on ${bgHex} · ${ratio}:1 · ${ratio >= target ? 'AA ✓' : `AA ✗${hint}`}`,
    target,
    fix,
  };
}
