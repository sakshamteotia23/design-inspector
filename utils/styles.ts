// Browser-side: gathers raw style usage from the live page for the Token Extractor.
// Reads only (getComputedStyle, CSSOM); never changes the page. Counts are aggregated here to keep messages small.
import type { RawStyles } from '@/core/tokens';
import { describeColor } from '@/core/contrast';
import { readColor, visuallyHidden } from '@/utils/read';

const MAX_ELEMENTS = 6000;
const MAX_VARS = 3000;

type Counter = Map<string, number>;
const bump = (m: Counter, v: string, n = 1) => m.set(v, (m.get(v) ?? 0) + n);
const entries = (m: Counter): [string, number][] => [...m.entries()];

function hasOwnText(el: Element): boolean {
  for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) return true;
  return false;
}

/** Walks accessible stylesheets (cross-origin sheets throw & are skipped). */
function walkRules(visit: (r: CSSRule) => void) {
  const walk = (list: CSSRuleList) => {
    for (const r of list) {
      visit(r);
      if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of document.styleSheets) {
    try { walk(sheet.cssRules); } catch { /* cross-origin stylesheet: not readable */ }
  }
}

export function collectStyles(): RawStyles {
  const colors = { text: new Map(), background: new Map(), border: new Map() } as Record<'text' | 'background' | 'border', Counter>;
  const spacing: Counter = new Map();
  const families: Counter = new Map();
  const text: Counter = new Map(); // "size|weight|lineHeight|letterSpacing|family"
  const radius: Counter = new Map();
  const shadows: Counter = new Map();
  const contrastFails: Counter = new Map();

  const all = document.body ? document.body.querySelectorAll('*') : [];
  let seen = 0;
  for (const el of all) {
    if (seen >= MAX_ELEMENTS) break;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    seen++;

    if (hasOwnText(el)) {
      bump(colors.text, cs.color);
      bump(families, cs.fontFamily);
      bump(text, [cs.fontSize, cs.fontWeight, cs.lineHeight, cs.letterSpacing, cs.fontFamily].join('|'));
      const c = describeColor(readColor(el));
      if (!c.aa && !c.approximate && !visuallyHidden(el)) bump(contrastFails, `${c.fgHex}|${c.bgHex}|${c.ratio}|${c.large ? 1 : 0}`);
    }
    bump(colors.background, cs.backgroundColor);
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none') bump(colors.border, cs[`border${side}Color`]);
    }
    for (const v of [cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft, cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.rowGap, cs.columnGap]) {
      const n = parseFloat(v);
      if (n > 0 && v.endsWith('px')) bump(spacing, `${Math.round(n * 100) / 100}`);
    }
    for (const v of [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius]) {
      if (parseFloat(v) > 0) bump(radius, v.split(' ')[0]!);
    }
    if (cs.boxShadow !== 'none') bump(shadows, cs.boxShadow);
  }

  // CSS custom properties declared in readable stylesheets, resolved on :root.
  const varNames = new Set<string>();
  const breakpoints: Counter = new Map();
  walkRules((rule) => {
    if (rule instanceof CSSStyleRule && varNames.size < MAX_VARS) {
      for (const p of rule.style) if (p.startsWith('--')) varNames.add(p);
    }
    if (rule instanceof CSSMediaRule) {
      for (const m of rule.conditionText.matchAll(/(?:min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g)) {
        const px = parseFloat(m[1]!) * (m[2] === 'px' ? 1 : 16);
        bump(breakpoints, `${Math.round(px)}`);
      }
      for (const m of rule.conditionText.matchAll(/width\s*[<>]=?\s*([\d.]+)(px|em|rem)/g)) {
        bump(breakpoints, `${Math.round(parseFloat(m[1]!) * (m[2] === 'px' ? 1 : 16))}`);
      }
    }
  });
  const rootStyle = getComputedStyle(document.documentElement);
  const cssVars: [string, string][] = [];
  for (const name of varNames) {
    const v = rootStyle.getPropertyValue(name).trim();
    if (v) cssVars.push([name, v]);
  }

  return {
    url: location.href,
    elements: seen,
    rootFontSize: parseFloat(rootStyle.fontSize) || 16,
    colors: { text: entries(colors.text), background: entries(colors.background), border: entries(colors.border) },
    spacing: entries(spacing),
    families: entries(families),
    text: entries(text),
    radius: entries(radius),
    shadows: entries(shadows),
    breakpoints: entries(breakpoints),
    cssVars,
    contrastFails: entries(contrastFails),
  };
}
