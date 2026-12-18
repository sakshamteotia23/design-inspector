// Layout-grid overlay (columns, 8/4 px grids, baselines) in its own closed shadow root.
// One fixed, pointer-events:none host on <html>: the page's layout & styles are untouched.
import { columnSpans, contentSpan, DEFAULT_GRID, gridLabel, gridStep, insetChild, nextGrid, pickCandidate, pickContainer, type ContainerCandidate, type GridSpec, type Span } from '@/core/grid';

const RED = 'oklch(0.63 0.22 20';
const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; }
.col { position: absolute; top: 0; bottom: 0; background: ${RED} / 0.1); border-inline: 1px solid ${RED} / 0.28); box-sizing: border-box; }
.badge { position: fixed; left: 12px; bottom: 12px; padding: 4px 10px; border-radius: 999px; font: 500 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums; color: #fff; background: oklch(0.22 0.01 260 / 0.9); white-space: nowrap; }
`;
const LINE = `${RED} / 0.22)`;
const MAX_SCANNED = 4000;

const candidate = (el: Element, cs = getComputedStyle(el)): ContainerCandidate => {
  const r = el.getBoundingClientRect();
  return {
    left: r.left, width: r.width,
    paddingLeft: parseFloat(cs.paddingLeft) || 0, paddingRight: parseFloat(cs.paddingRight) || 0,
    maxWidth: cs.maxWidth !== 'none' && cs.maxWidth !== '100%',
  };
};

/**
 * Finds the page's content container: the widest centred max-width element anywhere in the tree (breadth first,
 * skipping hidden & narrow subtrees), then steps into full-width children that add their own side padding.
 */
function findContainer(): Span {
  const vw = document.documentElement.clientWidth;
  const found: { el: Element; c: ContainerCandidate }[] = [];
  const queue: Element[] = document.body ? [document.body] : [];
  for (let i = 0; i < queue.length && i < MAX_SCANNED; i++) {
    for (const el of queue[i]!.children) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.position === 'fixed' || cs.visibility === 'hidden') continue;
      const c = candidate(el, cs);
      if (c.width < 320 && cs.display !== 'contents') continue; // too narrow to hold the page grid (or its container)
      // Absolutely positioned layers (hero shaders, backdrops) are decoration, not the content container.
      if (cs.position !== 'absolute') found.push({ el, c });
      queue.push(el);
    }
  }
  const best = pickCandidate(found.map((f) => f.c), vw);
  if (!best) return pickContainer([], vw);
  let el = found.find((f) => f.c === best)!.el;
  let span = contentSpan(best);
  for (let depth = 0; depth < 4; depth++) {
    const kids = [...el.children].filter((k) => getComputedStyle(k).display !== 'none');
    const inner = kids.map((k) => ({ k, c: candidate(k) })).find(({ c }) => insetChild(span, c));
    if (!inner || kids.length > 3) break;
    el = inner.k;
    span = contentSpan(inner.c);
  }
  return fitsContent(span, vw) ?? span;
}

/**
 * Checks the container against where body text actually starts in the first screen. Full-width layouts (content to
 * 24 px from the edges) may still have a narrower centred block somewhere; when most first-screen text sits
 * outside the picked span AND the most common text left edge is left of it, use that edge symmetrically.
 * Nav & header-chrome items are ignored: logos & menus often sit closer to the edge than the content. Returns null
 * when the span fits.
 */
function fitsContent(span: Span, vw: number): Span | null {
  const lefts: number[] = [];
  const rights: number[] = [];
  for (const el of document.body?.querySelectorAll('h1, h2, h3, p, li, a, button') ?? []) {
    if (lefts.length >= 300) break;
    if (inChrome(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.top > innerHeight || r.bottom < 0 || r.width > vw * 0.98) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    lefts.push(r.left);
    rights.push(r.right);
  }
  if (lefts.length < 5) return null;
  const outside = lefts.filter((l, i) => l < span.left - 4 || rights[i]! > span.left + span.width + 4).length;
  if (outside / lefts.length < 0.3) return null;
  const left = Math.max(0, modalEdge(lefts));
  if (left >= span.left - 4) return null; // text starts inside the container: keep it
  return left * 2 < vw - 320 ? { left, width: vw - 2 * left } : null;
}

/** Inside nav, or a header/banner that is only site chrome (a header holding the page's h1 is the hero). */
function inChrome(el: Element): boolean {
  if (el.closest('nav, [role="navigation"]')) return true;
  const head = el.closest('header, [role="banner"]');
  return !!head && !head.querySelector('h1');
}

/** Most common edge (to the pixel), ties to the leftmost. */
function modalEdge(xs: number[]): number {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(Math.round(x), (counts.get(Math.round(x)) ?? 0) + 1);
  let best = Infinity;
  let n = 0;
  for (const [x, c] of counts) if (c > n || (c === n && x < best)) { best = x; n = c; }
  return best;
}

export function createGrid(cb: { onChange(grid: GridSpec | null): void; busy(): boolean }) {
  const host = document.createElement('design-inspector-grid');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const layer = Object.assign(document.createElement('div'), { className: 'layer' });
  const badge = Object.assign(document.createElement('div'), { className: 'badge' });
  root.append(style, layer, badge);

  let grid: GridSpec | null = null;
  let prefs = { columns: DEFAULT_GRID.columns, gutter: DEFAULT_GRID.gutter }; // last column settings, for G from the page
  let container: Span | null = null;
  let frame = 0;

  function drawColumns() {
    container ??= findContainer();
    layer.style.backgroundImage = '';
    layer.replaceChildren(...columnSpans(container, grid!.columns, grid!.gutter).map((s) => {
      const d = Object.assign(document.createElement('div'), { className: 'col' });
      d.style.left = `${s.left}px`;
      d.style.width = `${s.width}px`;
      return d;
    }));
  }

  function draw() {
    if (!grid) return;
    const step = gridStep(grid.kind);
    if (step === null) drawColumns();
    else {
      layer.replaceChildren();
      const h = `linear-gradient(to bottom, ${LINE} 1px, transparent 1px)`;
      const v = `linear-gradient(to right, ${LINE} 1px, transparent 1px)`;
      // Lines follow the document, not the viewport: offset by the scroll position.
      Object.assign(layer.style, {
        backgroundImage: grid.kind.startsWith('baseline') ? h : `${h}, ${v}`,
        backgroundSize: `${step}px ${step}px`,
        backgroundPosition: `${-scrollX}px ${-scrollY}px`,
      });
    }
    badge.textContent = `${gridLabel(grid, step === null ? container ?? undefined : undefined)} · G cycles · Esc hides`;
  }

  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  const onResize = () => { container = null; schedule(); };
  // Esc hides the grid when nothing else (inspector, palette) is using the key. Never blocks the page's own Esc.
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cb.busy()) set(null, true); };

  function set(next: GridSpec | null, notify = false) {
    const was = grid;
    grid = next;
    container = null;
    if (next) prefs = { columns: next.columns, gutter: next.gutter };
    if (next && !was) {
      document.documentElement.append(host);
      addEventListener('scroll', schedule, { capture: true, passive: true });
      addEventListener('resize', onResize);
      addEventListener('keydown', onKey, true);
    } else if (!next && was) {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', schedule, true);
      removeEventListener('resize', onResize);
      removeEventListener('keydown', onKey, true);
      host.remove();
    }
    draw();
    if (notify) cb.onChange(grid);
  }

  /** G: steps through the grid kinds, then off. */
  const cycle = () => set(nextGrid(grid, prefs), true);

  return { set, cycle, get grid() { return grid; } };
}
