// Screenshot support on the page: hides the extension's own overlays, scrolls for stitching, hides fixed headers
// after the first slice, & sets a white or black matte behind an element for transparent captures.
// Every change is temporary & undone by end().
import type { Region } from '@/core/shot';

const HIDE_OWN = 'design-inspector-overlay, design-inspector-grid, design-inspector-highlight, design-inspector-palette, design-inspector-breakpoints { visibility: hidden !important; }';
// Matte: ancestors get a solid background & lose borders/shadows; everything beside the element (siblings of it &
// of its ancestors, ancestors' pseudo-elements) is hidden, so neighbours can't bleed into the cut-out's edge pixels.
const MATTE = `[data-di-matte] { background: var(--di-matte) !important; background-image: none !important; box-shadow: none !important; border-color: transparent !important; outline-color: transparent !important; }
[data-di-matte] > :not([data-di-matte]):not([data-di-target]), [data-di-matte]::before, [data-di-matte]::after { visibility: hidden !important; }`;
const NOFIXED = '[data-di-nofixed] { visibility: hidden !important; }';

export interface ShotBegin { ok: true; region: Region; viewW: number; viewH: number; dpr: number; maxScroll: number }

export function createShooter() {
  let style: HTMLStyleElement | null = null;
  let saved: { x: number; y: number; behavior: string } | null = null;
  let target: Element | null = null;
  const marked: Element[] = [];

  function begin(el: Element | null, kind: 'element' | 'page' | 'viewport'): ShotBegin | { ok: false; error: string } {
    end();
    if (kind === 'element' && !el) return { ok: false, error: 'Pin an element first (I, then click it).' };
    target = kind === 'element' ? el : null;
    saved = { x: scrollX, y: scrollY, behavior: document.documentElement.style.scrollBehavior };
    document.documentElement.style.scrollBehavior = 'auto'; // smooth scrolling would capture mid-scroll
    style = document.createElement('style');
    style.textContent = `${HIDE_OWN}\n${MATTE}\n${NOFIXED}`;
    document.documentElement.append(style);
    const doc = document.scrollingElement ?? document.documentElement;
    const maxScroll = Math.max(0, doc.scrollHeight - innerHeight);
    let region: Region;
    if (kind === 'viewport') region = { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight };
    else if (kind === 'page') region = { x: 0, y: 0, width: innerWidth, height: doc.scrollHeight };
    else {
      const r = el!.getBoundingClientRect();
      region = { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
      // Fixed or sticky bars could cover the element while scrolled: hide the ones outside it.
      hideFixed((n) => n !== el && !n.contains(el!) && !el!.contains(n));
    }
    return { ok: true, region, viewW: innerWidth, viewH: innerHeight, dpr: devicePixelRatio, maxScroll };
  }

  function hideFixed(keep: (n: Element) => boolean) {
    for (const n of document.body?.querySelectorAll('*') ?? []) {
      if (n.hasAttribute('data-di-nofixed')) continue;
      const p = getComputedStyle(n).position;
      if ((p === 'fixed' || p === 'sticky') && keep(n)) { n.setAttribute('data-di-nofixed', ''); marked.push(n); }
    }
  }

  /** Scrolls for one slice. After the first slice of a full page, fixed & sticky bars are hidden so they appear once. */
  async function scroll(y: number, index: number, kind: 'element' | 'page' | 'viewport'): Promise<{ scrollY: number }> {
    if (kind === 'page' && index >= 1) hideFixed(() => true);
    if (kind !== 'viewport') window.scrollTo(0, y);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // let lazy content & layout settle
    await new Promise((r) => setTimeout(r, 120));
    if (kind === 'page' && index >= 1) {
      // Some headers only turn fixed/sticky once the page scrolls (a scroll listener swaps their class): check again.
      hideFixed(() => true);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    return { scrollY: scrollY };
  }

  /** Puts a solid colour behind the element: on it & every ancestor up to <html>. null removes it. */
  async function setMatte(color: 'white' | 'black' | null) {
    clearMatte();
    if (color && target) {
      document.documentElement.style.setProperty('--di-matte', color === 'white' ? '#ffffff' : '#000000');
      target.setAttribute('data-di-target', '');
      for (let n = target.parentElement; n; n = n.parentElement) n.setAttribute('data-di-matte', '');
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 200)); // past most background-color transitions' first frames
  }

  function clearMatte() {
    for (const n of document.querySelectorAll('[data-di-matte]')) n.removeAttribute('data-di-matte');
    target?.removeAttribute('data-di-target');
    document.documentElement.style.removeProperty('--di-matte');
  }

  function end() {
    for (const n of marked) n.removeAttribute('data-di-nofixed');
    marked.length = 0;
    clearMatte();
    style?.remove();
    style = null;
    if (saved) {
      window.scrollTo(saved.x, saved.y);
      document.documentElement.style.scrollBehavior = saved.behavior;
      if (!document.documentElement.getAttribute('style')) document.documentElement.removeAttribute('style');
    }
    saved = null;
    target = null;
  }

  return { begin, scroll, setMatte, end };
}
