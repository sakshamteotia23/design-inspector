// Browser-side readers: turn an element's computed style into plain data for core/. Never modify the page.
import type { RawBox, Sides } from '@/core/box';
import type { RawColor } from '@/core/contrast';
import { CODE_PROPS, type RawCode } from '@/core/codegen';
import type { RawLayout } from '@/core/layout';
import { parseColor } from '@/core/color';

const sides = (cs: CSSStyleDeclaration, prop: 'margin' | 'padding' | 'border'): Sides => {
  const get = (side: string) => parseFloat(cs.getPropertyValue(prop === 'border' ? `border-${side}-width` : `${prop}-${side}`)) || 0;
  return { top: get('top'), right: get('right'), bottom: get('bottom'), left: get('left') };
};

export function readBox(el: Element): RawBox {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return {
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    margin: sides(cs, 'margin'),
    border: sides(cs, 'border'),
    padding: sides(cs, 'padding'),
    boxSizing: cs.boxSizing,
    display: cs.display,
    tag: el.tagName.toLowerCase(),
    id: el.id,
    classes: [...el.classList],
  };
}

export function readColor(el: Element): RawColor {
  const cs = getComputedStyle(el);
  const backgrounds: string[] = [];
  let hasImageBg = false;
  // Gradient text (background-clip: text) or transparent text: the real colour is the background image.
  if (parseColor(cs.color)?.a === 0) hasImageBg = true;
  for (let n: Element | null = el; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.backgroundImage !== 'none') hasImageBg = true;
    if (s.backgroundClip === 'text' || s.getPropertyValue('-webkit-background-clip') === 'text') hasImageBg = true;
    backgrounds.push(s.backgroundColor);
    if ((parseColor(s.backgroundColor)?.a ?? 0) >= 1) break; // opaque: stop
  }
  return {
    color: cs.color,
    backgrounds,
    hasImageBg,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    tag: el.tagName.toLowerCase(),
    text: textOf(el),
  };
}


/** Visible text as rendered (innerText keeps the gaps between child elements), for previews. */
export const textOf = (el: Element) =>
  ((el instanceof HTMLElement ? el.innerText : el.textContent) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

/**
 * Text no one sees: screen-reader-only labels (1px boxes, clip/clip-path), or under an opacity: 0 ancestor
 * (e.g. "Skip to content" links until focused). Contrast checks skip it.
 */
export function visuallyHidden(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 1 || r.height <= 1) return true;
  const cs = getComputedStyle(el);
  if (/inset\(\s*50%/.test(cs.clipPath) || /rect\(\s*0(px)?[\s,]+0(px)?[\s,]+0(px)?[\s,]+0(px)?\s*\)/.test(cs.clip)) return true;
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (parseFloat(getComputedStyle(n).opacity) === 0) return true;
  }
  return false;
}

export function readCode(el: Element): RawCode {
  const cs = getComputedStyle(el);
  const style: Record<string, string> = {};
  for (const p of CODE_PROPS) style[p] = cs[p];
  return { tag: el.tagName.toLowerCase(), style };
}

export const elLabel = (el: Element) =>
  el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + [...el.classList].slice(0, 2).map((c) => `.${c}`).join('');

/** Nearest flex or grid container: the element itself or an ancestor. */
export function layoutContainer(el: Element): Element {
  for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
    if (/flex|grid/.test(getComputedStyle(n).display)) return n;
  }
  return el;
}

export function readLayout(el: Element): RawLayout {
  const cs = getComputedStyle(el);
  const visible = [...el.children].filter((c) => getComputedStyle(c).display !== 'none');
  return {
    label: elLabel(el),
    display: cs.display, flexDirection: cs.flexDirection, flexWrap: cs.flexWrap,
    justifyContent: cs.justifyContent, alignItems: cs.alignItems, rowGap: cs.rowGap, columnGap: cs.columnGap,
    gridTemplateColumns: cs.gridTemplateColumns, gridTemplateRows: cs.gridTemplateRows,
    children: visible.length,
  };
}

/** Outer SVG markup if the element is (inside) an inline <svg>, with computed currentColor kept. */
export function svgMarkup(el: Element): string | undefined {
  const svg = el.closest('svg');
  if (!svg) return undefined;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  if (!copy.getAttribute('xmlns')) copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return copy.outerHTML;
}

const ident = (s: string) => CSS.escape(s);
/** Generated or state classes that make poor selectors (CSS modules hashes, Tailwind arbitrary values). */
const noisyClass = (c: string) => /[:[\]/()]/.test(c) || /^(css|sc|jsx|svelte|emotion)-[\w-]*\d/.test(c) || /__[\w-]{5,}$/.test(c) || /^_[\w]{5,}$/.test(c);

/** A short, readable selector that matches the element: #id, or tag.class chain with :nth-of-type only when needed. */
export function cssSelector(el: Element): string {
  if (el.id && !/^\d|[:.]/.test(el.id) && document.querySelectorAll(`#${ident(el.id)}`).length === 1) return `#${ident(el.id)}`;
  const part = (e: Element) => {
    const classes = [...e.classList].filter((c) => !noisyClass(c)).slice(0, 3);
    return e.tagName.toLowerCase() + classes.map((c) => `.${ident(c)}`).join('');
  };
  const unique = (sel: string) => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
  let sel = part(el);
  if (unique(sel)) return sel;
  // Prefix ancestors (up to 3) until unique.
  let node: Element | null = el.parentElement;
  for (let depth = 0; node && node !== document.documentElement && depth < 3; depth++, node = node.parentElement) {
    const anc = node.id && !/^\d|[:.]/.test(node.id) ? `#${ident(node.id)}` : part(node);
    sel = `${anc} > ${sel}`;
    if (unique(sel)) return sel;
    if (anc.startsWith('#')) break;
  }
  // Still ambiguous (e.g. repeated wrappers, each with one span.line): add :nth-of-type at every level that needs
  // it, walking up until the selector names this element alone.
  const nth = (e: Element) => {
    const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [e];
    return same.length > 1 ? `${part(e)}:nth-of-type(${same.indexOf(e) + 1})` : part(e);
  };
  sel = nth(el);
  for (node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    if (unique(sel) && document.querySelector(sel) === el) return sel;
    if (node.id && !/^\d|[:.]/.test(node.id) && unique(`#${ident(node.id)}`)) return `#${ident(node.id)} > ${sel}`;
    sel = `${nth(node)} > ${sel}`;
  }
  return sel;
}

/** Calls visit for every rule in readable stylesheets (cross-origin sheets throw & are skipped). */
export function walkRules(visit: (r: CSSRule, sheet: CSSStyleSheet) => void, doc: Document = document) {
  const walk = (list: CSSRuleList, sheet: CSSStyleSheet) => {
    for (const r of list) {
      visit(r, sheet);
      if ('cssRules' in r && (r as CSSGroupingRule).cssRules) walk((r as CSSGroupingRule).cssRules, sheet);
    }
  };
  for (const sheet of doc.styleSheets) {
    try { walk(sheet.cssRules, sheet); } catch { /* cross-origin stylesheet */ }
  }
  for (const sheet of doc.adoptedStyleSheets ?? []) {
    try { walk(sheet.cssRules, sheet); } catch { /* ignore */ }
  }
}
