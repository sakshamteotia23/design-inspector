// Pure: text/background colour report with WCAG 2.x pass/fail (no DOM).
import { composite, contrastRatio, formatOklch, parseColor, rgbToOklch, toHex, type Rgba } from './color';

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

export function describeColor(raw: RawColor): ColorInfo {
  const bg = effectiveBackground(raw.backgrounds);
  const fgRaw = parseColor(raw.color) ?? { r: 0, g: 0, b: 0, a: 1 };
  const fg = fgRaw.a < 1 ? composite(fgRaw, bg) : fgRaw;
  const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
  const size = parseFloat(raw.fontSize) || 16;
  const large = size >= 24 || (size >= 18.66 && parseInt(raw.fontWeight, 10) >= 700);
  const fgHex = toHex(fgRaw);
  const bgHex = toHex(bg);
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
    short: `${fgHex} on ${bgHex} · ${ratio}:1 · ${ratio >= (large ? 3 : 4.5) ? 'AA ✓' : 'AA ✗'}`,
  };
}
