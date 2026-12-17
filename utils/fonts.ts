// Browser-side: works out which family in a font-family stack is actually rendered.
import { splitFamilies, type RawType } from '@/core/typography';

const GENERIC = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'math', 'emoji', 'fangsong',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', '-apple-system', 'blinkmacsystemfont',
]);
const SAMPLE = 'mmmmmmmmmmlliWW@#0123 Ag';
const cache = new Map<string, boolean>();
let ctx: CanvasRenderingContext2D | null = null;

/** True if the browser has this family, judged by comparing glyph widths with two fallbacks. */
function isInstalled(family: string): boolean {
  const hit = cache.get(family);
  if (hit !== undefined) return hit;
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return false;
  const width = (font: string) => {
    ctx!.font = font;
    return ctx!.measureText(SAMPLE).width;
  };
  const q = `"${family.replace(/"/g, '\\"')}"`;
  const result = ['monospace', 'serif'].some((fb) => width(`72px ${q}, ${fb}`) !== width(`72px ${fb}`));
  cache.set(family, result);
  return result;
}

function isLoadedWebFont(family: string, weight: string, style: string): boolean {
  const f = family.toLowerCase();
  let anyLoaded = false;
  for (const face of document.fonts) {
    if (face.family.replace(/^["']|["']$/g, '').toLowerCase() !== f || face.status !== 'loaded') continue;
    anyLoaded = true;
    if (face.style === style || face.weight === weight || face.weight.includes(' ')) return true; // variable fonts: "100 900"
  }
  return anyLoaded;
}

export function renderedFamily(stack: string, weight: string, style: string): Pick<RawType, 'renderedFamily' | 'renderedSource'> {
  for (const family of splitFamilies(stack)) {
    if (GENERIC.has(family.toLowerCase())) return { renderedFamily: `${family} (system font)`, renderedSource: 'system' };
    if (isLoadedWebFont(family, weight, style)) return { renderedFamily: family, renderedSource: 'web font' };
    if (isInstalled(family)) return { renderedFamily: family, renderedSource: 'installed' };
  }
  return { renderedFamily: null, renderedSource: 'unknown' };
}

/** Reads raw typography from an element without changing it. */
export function readType(el: Element): RawType {
  const cs = getComputedStyle(el);
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return {
    fontFamily: cs.fontFamily,
    ...renderedFamily(cs.fontFamily, cs.fontWeight, cs.fontStyle),
    fontWeight: cs.fontWeight,
    fontStyle: cs.fontStyle,
    fontSize: cs.fontSize,
    lineHeight: cs.lineHeight,
    letterSpacing: cs.letterSpacing,
    textTransform: cs.textTransform,
    color: cs.color,
    rootFontSize: getComputedStyle(document.documentElement).fontSize,
    tag: el.tagName.toLowerCase(),
    text,
  };
}
