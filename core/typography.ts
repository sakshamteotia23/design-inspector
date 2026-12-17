// Pure typography formatting (no DOM). The content script supplies raw computed values.
import { formatOklch, parseColor, rgbToOklch, toHex } from './color';

/** Raw computed-style values, as strings from getComputedStyle. */
export interface RawType {
  fontFamily: string;
  renderedFamily: string | null; // first family in the stack that is actually available
  renderedSource: 'web font' | 'installed' | 'system' | 'unknown';
  fontWeight: string;
  fontStyle: string;
  fontSize: string;
  lineHeight: string;
  letterSpacing: string;
  textTransform: string;
  color: string;
  rootFontSize: string;
  tag: string;
  text: string;
}

export interface TypeInfo {
  family: string;         // rendered family (or first in stack)
  source: RawType['renderedSource'];
  stack: string;          // full font-family declaration
  weight: string;         // e.g. "600 SemiBold"
  style: string;
  size: string;           // e.g. "16px · 1rem"
  lineHeight: string;     // e.g. "24px · 1.5"
  letterSpacing: string;  // e.g. "-0.32px · -0.02em"
  transform: string;
  colorHex: string;
  colorOklch: string;
  tag: string;
  text: string;
  short: string;          // one-line summary for the hover tooltip
}

const WEIGHTS: Record<number, string> = {
  100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium',
  600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black',
};

const round = (n: number, d = 2) => +n.toFixed(d);

/** Splits a font-family declaration into unquoted names. */
export function splitFamilies(stack: string): string[] {
  return stack.split(',').map((f) => f.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}

export function describeType(raw: RawType): TypeInfo {
  const size = parseFloat(raw.fontSize) || 0;
  const root = parseFloat(raw.rootFontSize) || 16;
  const w = parseInt(raw.fontWeight, 10);
  const weightName = WEIGHTS[Math.round(w / 100) * 100];

  let lineHeight = 'normal';
  if (raw.lineHeight !== 'normal') {
    const lh = parseFloat(raw.lineHeight);
    lineHeight = `${round(lh)}px · ${size ? round(lh / size) : '?'}`;
  }

  let letterSpacing = '0 (normal)';
  if (raw.letterSpacing !== 'normal' && parseFloat(raw.letterSpacing) !== 0) {
    const ls = parseFloat(raw.letterSpacing);
    letterSpacing = `${round(ls)}px · ${size ? round(ls / size, 3) : '?'}em`;
  }

  const rgba = parseColor(raw.color);
  const family = raw.renderedFamily ?? splitFamilies(raw.fontFamily)[0] ?? raw.fontFamily;
  const sizeStr = `${round(size)}px · ${round(size / root, 3)}rem`;
  const colorHex = rgba ? toHex(rgba) : raw.color;

  return {
    family,
    source: raw.renderedSource,
    stack: raw.fontFamily,
    weight: weightName ? `${raw.fontWeight} ${weightName}` : raw.fontWeight,
    style: raw.fontStyle,
    size: sizeStr,
    lineHeight,
    letterSpacing,
    transform: raw.textTransform,
    colorHex,
    colorOklch: rgba ? formatOklch(rgbToOklch(rgba)) : raw.color,
    tag: raw.tag,
    text: raw.text,
    short: `${family} · ${raw.fontWeight} · ${round(size)}/${raw.lineHeight === 'normal' ? 'normal' : round(parseFloat(raw.lineHeight))}px · ${colorHex}`,
  };
}
