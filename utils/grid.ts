// Layout-grid overlay (columns, 8/4 px grids, baselines) in its own closed shadow root.
// One fixed, pointer-events:none host on <html>: the page's layout & styles are untouched.
import { columnSpans, DEFAULT_GRID, gridLabel, gridStep, nextGrid, pickContainer, type ContainerCandidate, type GridSpec, type Span } from '@/core/grid';

const RED = 'oklch(0.63 0.22 20';
const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; }
.col { position: absolute; top: 0; bottom: 0; background: ${RED} / 0.1); border-inline: 1px solid ${RED} / 0.28); box-sizing: border-box; }
.badge { position: fixed; left: 12px; bottom: 12px; padding: 4px 10px; border-radius: 999px; font: 500 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums; color: #fff; background: oklch(0.22 0.01 260 / 0.9); white-space: nowrap; }
`;
const LINE = `${RED} / 0.22)`;
const MAX_CANDIDATES = 600;

/** Centred, max-width elements near the top of the tree: where a page's content container usually is. */
function candidates(): ContainerCandidate[] {
  const out: ContainerCandidate[] = [];
  const els = document.body?.querySelectorAll(':scope > *, :scope > * > *, :scope > * > * > *, :scope > * > * > * > *, :scope > * > * > * > * > *') ?? [];
  for (let i = 0; i < els.length && i < MAX_CANDIDATES; i++) {
    const el = els[i]!;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    out.push({
      left: r.left, width: r.width,
      paddingLeft: parseFloat(cs.paddingLeft) || 0, paddingRight: parseFloat(cs.paddingRight) || 0,
      maxWidth: cs.maxWidth !== 'none' && cs.maxWidth !== '100%',
    });
  }
  return out;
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
    container ??= pickContainer(candidates(), document.documentElement.clientWidth);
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
