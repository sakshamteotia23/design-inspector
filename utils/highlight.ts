// Highlights elements matching an audit finding, in its own shadow root. Read-only: the page is only scrolled.
import type { HighlightQuery } from '@/core/audit';
import { describeColor } from '@/core/contrast';
import { parseColor, toHex } from '@/core/color';
import { readColor, visuallyHidden } from '@/utils/read';
import { firstFamily } from '@/core/design-system';

const MAX = 400;
let host: HTMLElement | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;

const hexOf = (v: string) => { const c = parseColor(v); return c && c.a > 0 ? toHex(c) : null; };
const ownText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());

function matches(el: Element, cs: CSSStyleDeclaration, q: HighlightQuery): boolean {
  switch (q.kind) {
    case 'spacing':
      return [cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft, cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft, cs.rowGap, cs.columnGap]
        .some((v) => v.endsWith('px') && Math.abs(parseFloat(v) - q.px) < 0.01);
    case 'color': {
      const used = [ownText(el) ? cs.color : '', cs.backgroundColor, parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : ''].map(hexOf);
      return used.some((h) => h && q.hexes.includes(h));
    }
    case 'size':
      return ownText(el) && Math.abs(parseFloat(cs.fontSize) - q.px) < 0.01;
    case 'radius':
      return [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius]
        .some((v) => v.endsWith('px') && Math.abs(Math.min(parseFloat(v), 9999) - q.px) < 0.01);
    case 'family':
      return ownText(el) && firstFamily(cs.fontFamily) === q.family;
    case 'contrast-fails': {
      if (!ownText(el)) return false;
      const c = describeColor(readColor(el));
      return !c.aa && !c.approximate && !visuallyHidden(el);
    }
    case 'contrast': {
      if (!ownText(el)) return false;
      const c = describeColor(readColor(el));
      return c.fgHex === q.fg && c.bgHex === q.bg && !visuallyHidden(el);
    }
  }
}

export function clearHighlight() {
  host?.remove();
  host = null;
  if (onKey) removeEventListener('keydown', onKey, true);
  onKey = null;
}

/** Outlines matching visible elements & scrolls the first into view. Returns the number found. */
export function highlight(q: HighlightQuery | null): number {
  clearHighlight();
  if (!q || !document.body) return 0;
  const found: Element[] = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (found.length >= MAX) break;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    if (matches(el, cs, q)) found.push(el);
  }
  if (!found.length) return 0;

  host = document.createElement('design-inspector-highlight');
  host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `div{position:absolute;pointer-events:none;outline:2px solid oklch(0.62 0.25 15);background:oklch(0.62 0.25 15 / 0.12)}
    p{position:fixed;right:12px;bottom:12px;margin:0;padding:4px 8px;border-radius:4px;font:12px/1.4 system-ui,sans-serif;color:#fff;background:oklch(0.25 0.02 260 / 0.9)}`;
  root.append(style);
  for (const el of found) {
    const r = el.getBoundingClientRect();
    const d = document.createElement('div');
    Object.assign(d.style, { left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, width: `${r.width}px`, height: `${r.height}px` });
    root.append(d);
  }
  const note = document.createElement('p');
  note.textContent = `${found.length}${found.length >= MAX ? '+' : ''} highlighted · Esc clears`;
  root.append(note);
  document.documentElement.append(host);
  found[0]!.scrollIntoView({ block: 'center', behavior: 'smooth' });
  onKey = (e) => { if (e.key === 'Escape') clearHighlight(); };
  addEventListener('keydown', onKey, true);
  return found.length;
}
