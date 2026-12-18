// Inspector overlay in its own closed shadow root: page CSS can't leak in or out, and the page layout
// is untouched (one fixed, pointer-events:none host appended to <html>).
// Modes: box (I), measure (M), type (T), colour (C), layout (L). Shift+C copies CSS. Esc exits.
import { describeBox, measure, type Rect, type Sides } from '@/core/box';
import { describeColor } from '@/core/contrast';
import { describeType } from '@/core/typography';
import { toCss, toTailwind } from '@/core/codegen';
import { describeLayout } from '@/core/layout';
import type { Code, InspectMode, Pick } from '@/utils/messages';
import { readType } from '@/utils/fonts';
import { loadDesignSystem, onDesignSystemChange } from '@/utils/settings';
import type { NamedColor } from '@/core/contrast';
import { layoutContainer, readBox, readCode, readColor, readLayout, svgMarkup } from '@/utils/read';

const BLUE = 'oklch(0.65 0.2 255';
const CSS = `
:host { all: initial; }
/* Hint bar: moves to the top when the pointer comes near, so it never sits on what you're inspecting. */
.hint.dodge { top: 12px; bottom: auto; }
.tip.fail { background: oklch(0.45 0.18 25 / 0.96); max-width: 640px; } /* failing contrast in colour mode */
div { position: fixed; pointer-events: none; box-sizing: border-box; display: none; }
.outline { outline: 1px solid ${BLUE}); background: ${BLUE} / 0.08); }
.pinned { outline: 2px solid oklch(0.65 0.2 150); background: oklch(0.65 0.2 150 / 0.08); }
.ring { border-style: solid; background: transparent; }
.margin { border-color: oklch(0.8 0.12 60 / 0.55); }
.border { border-color: oklch(0.88 0.14 95 / 0.65); }
.padding { border-color: oklch(0.8 0.13 145 / 0.55); }
.content { background: ${BLUE} / 0.35); }
.line { background: oklch(0.62 0.25 15); }
.container { outline: 2px solid oklch(0.6 0.22 300); background: oklch(0.6 0.22 300 / 0.06); }
.child { outline: 1px dashed oklch(0.6 0.22 300); background: oklch(0.6 0.22 300 / 0.1); }
.label { padding: 1px 4px; border-radius: 4px; font: 600 11px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums; color: #fff; background: oklch(0.62 0.25 15); white-space: nowrap; }
.tip { max-width: 420px; padding: 6px 10px; border-radius: 6px; font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  font-variant-numeric: tabular-nums; font-variant-ligatures: none; color: oklch(0.96 0 0); background: oklch(0.22 0.01 260 / 0.96);
  box-shadow: 0 4px 16px oklch(0 0 0 / 0.18); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hint { right: 12px; bottom: 12px; padding: 6px 12px; border-radius: 999px; font: 500 12px/1.4 system-ui, -apple-system, sans-serif;
  color: #fff; background: oklch(0.22 0.01 260 / 0.94); box-shadow: 0 4px 16px oklch(0 0 0 / 0.18); display: block; }
.hint::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 999px;
  background: oklch(0.72 0.15 150); vertical-align: 0; }
`;

const HINTS: Record<InspectMode, string> = {
  box: 'Box model · click to pin',
  measure: 'Measure · click 1st element, then hover or click a 2nd',
  type: 'Type · click to pin',
  color: 'Colour & contrast · click to pin',
  layout: 'Flex & grid layout · click to pin',
};
const KEYS: Record<string, InspectMode> = { i: 'box', m: 'measure', t: 'type', c: 'color', l: 'layout' };

export function codeFor(el: Element): Code {
  const raw = readCode(el);
  return { css: toCss(raw), tailwind: toTailwind(raw), svg: svgMarkup(el) };
}

export interface OverlayCallbacks {
  onPick(pick: Pick): void;
  onMode(mode: InspectMode | null): void;
}

export function createOverlay(cb: OverlayCallbacks) {
  const host = document.createElement('design-inspector-overlay');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const div = (className: string) => Object.assign(document.createElement('div'), { className });
  const style = document.createElement('style');
  style.textContent = CSS;
  const outline = div('outline');
  const pinBox = div('pinned');
  const rings = { margin: div('ring margin'), border: div('ring border'), padding: div('ring padding'), content: div('content') };
  const tip = div('tip');
  const hint = div('hint');
  const lines = document.createElement('section'); // measure lines & labels
  root.append(style, rings.margin, rings.border, rings.padding, rings.content, outline, pinBox, lines, tip, hint);

  // Design-system colours, so failing contrast can suggest the nearest passing token.
  let tokens: NamedColor[] = [];
  const setTokens = (ds: { colors: NamedColor[] } | null) => { tokens = ds?.colors ?? []; };
  void loadDesignSystem().then(setTokens).catch(() => {});
  onDesignSystemChange(setTokens);

  let mode: InspectMode | null = null;
  let hovered: Element | null = null;
  let pinned: Element | null = null;
  let frame = 0;
  let hintTimer = 0;
  /** Puts the hint bar at the bottom-right, or the top-right while the pointer is near the bottom spot (and back). */
  function dodgeHint(x: number, y: number) {
    const { width, height } = hint.getBoundingClientRect();
    const nearX = x > innerWidth - 12 - width - 64;
    const nearBottom = nearX && y > innerHeight - 12 - height - 64;
    const nearTop = nearX && y < 12 + height + 64;
    if (nearBottom) hint.classList.add('dodge');
    else if (nearTop) hint.classList.remove('dodge');
  }

  const show = (d: HTMLElement, r: Rect, extra: Partial<CSSStyleDeclaration> = {}) =>
    Object.assign(d.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${Math.max(0, r.width)}px`, height: `${Math.max(0, r.height)}px`, ...extra });
  const hide = (...ds: HTMLElement[]) => ds.forEach((d) => (d.style.display = 'none'));
  const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const grow = (r: Rect, s: Sides, sign: 1 | -1): Rect => ({
    left: r.left - sign * s.left, top: r.top - sign * s.top,
    width: r.width + sign * (s.left + s.right), height: r.height + sign * (s.top + s.bottom),
  });
  const widths = (s: Sides) => `${s.top}px ${s.right}px ${s.bottom}px ${s.left}px`;
  const pos = (s: Sides): Sides => ({ top: Math.max(0, s.top), right: Math.max(0, s.right), bottom: Math.max(0, s.bottom), left: Math.max(0, s.left) });

  function drawBoxModel(el: Element) {
    const b = readBox(el);
    const m = pos(b.margin);
    show(rings.margin, grow(b.rect, m, 1), { borderWidth: widths(m) });
    show(rings.border, b.rect, { borderWidth: widths(b.border) });
    const paddingBox = grow(b.rect, b.border, -1);
    show(rings.padding, paddingBox, { borderWidth: widths(b.padding) });
    show(rings.content, grow(paddingBox, b.padding, -1));
  }

  function drawMeasure(a: Element, b: Element) {
    lines.replaceChildren();
    for (const s of measure(rectOf(a), rectOf(b))) {
      const line = div('line');
      const horizontal = s.y1 === s.y2;
      show(line, horizontal
        ? { left: Math.min(s.x1, s.x2), top: s.y1, width: Math.abs(s.x2 - s.x1), height: 1 }
        : { left: s.x1, top: Math.min(s.y1, s.y2), width: 1, height: Math.abs(s.y2 - s.y1) });
      const label = div('label');
      label.textContent = `${s.value}`;
      Object.assign(label.style, { display: 'block', left: `${(s.x1 + s.x2) / 2 + (horizontal ? -12 : 4)}px`, top: `${(s.y1 + s.y2) / 2 + (horizontal ? 4 : -8)}px` });
      lines.append(line, label);
    }
    show(outline, rectOf(b));
  }

  function drawLayout(el: Element) {
    const box = layoutContainer(el);
    show(outline, rectOf(box));
    outline.className = 'container';
    for (const child of box.children) {
      const r = rectOf(child);
      if (!r.width && !r.height) continue;
      const d = div('child');
      show(d, r);
      lines.append(d);
    }
    return box;
  }

  function summary(el: Element): string {
    switch (mode) {
      case 'layout': return describeLayout(readLayout(layoutContainer(el))).short;
      case 'type': return describeType(readType(el)).short;
      case 'color': return describeColor(readColor(el), tokens).short;
      default: return describeBox(readBox(el)).short;
    }
  }

  function showTip(el: Element) {
    tip.textContent = summary(el);
    tip.classList.toggle('fail', mode === 'color' && tip.textContent.includes('AA ✗'));
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const below = r.bottom + 30 < innerHeight;
    tip.style.left = `${Math.max(4, Math.min(r.left, innerWidth - tip.offsetWidth - 4))}px`;
    tip.style.top = `${below ? r.bottom + 6 : Math.max(4, r.top - 30)}px`;
  }

  function redraw() {
    hide(outline, pinBox, rings.margin, rings.border, rings.padding, rings.content, tip);
    outline.className = 'outline';
    lines.replaceChildren();
    if (!mode) return;
    if (mode === 'measure') {
      if (pinned?.isConnected) show(pinBox, rectOf(pinned));
      if (pinned?.isConnected && hovered?.isConnected && hovered !== pinned) drawMeasure(pinned, hovered);
      else if (hovered?.isConnected) { show(outline, rectOf(hovered)); showTip(hovered); }
      return;
    }
    if (pinned?.isConnected) show(pinBox, rectOf(pinned));
    if (!hovered?.isConnected) return;
    if (mode === 'box') drawBoxModel(hovered);
    else if (mode === 'layout') { showTip(drawLayout(hovered)); return; }
    else show(outline, rectOf(hovered));
    showTip(hovered);
  }

  const targetAt = (x: number, y: number): Element | null => {
    const el = document.elementFromPoint(x, y);
    return el && el !== host ? el : null;
  };

  const onMove = (e: MouseEvent) => {
    dodgeHint(e.clientX, e.clientY);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const el = targetAt(e.clientX, e.clientY);
      if (!el || el === hovered) return;
      hovered = el;
      redraw();
    });
  };

  const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };

  function pick(el: Element): Pick {
    switch (mode) {
      case 'type': return { kind: 'type', info: describeType(readType(el)), code: codeFor(el) };
      case 'color': return { kind: 'color', info: describeColor(readColor(el), tokens), code: codeFor(el) };
      case 'layout': { const box = layoutContainer(el); return { kind: 'layout', info: describeLayout(readLayout(box)), code: codeFor(box) }; }
      default: return { kind: 'box', info: describeBox(readBox(el)), code: codeFor(el) };
    }
  }

  const onClick = (e: MouseEvent) => {
    block(e);
    const el = targetAt(e.clientX, e.clientY);
    if (!el || !mode) return;
    if (mode === 'measure') {
      if (pinned && pinned !== el) {
        const a = describeBox(readBox(pinned));
        const b = describeBox(readBox(el));
        cb.onPick({ kind: 'measure', info: { a: a.label, b: b.label, segments: measure(a.rect, b.rect) } });
        pinned = null; // next click starts a new measurement
      } else {
        pinned = el;
      }
    } else {
      pinned = mode === 'layout' ? layoutContainer(el) : el;
      cb.onPick(pick(el));
    }
    redraw();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { block(e); stop(); return; }
    if (e.shiftKey && e.key.toLowerCase() === 'c') { block(e); void copyCss(); return; }
    const next = KEYS[e.key.toLowerCase()];
    if (next && !e.shiftKey) { block(e); start(next); }
  };

  /** Shift+C: copies the pinned (else hovered) element's CSS. Runs in the page, which has focus. */
  async function copyCss() {
    const el = pinned ?? hovered;
    if (!el) return;
    const target = mode === 'layout' ? layoutContainer(el) : el;
    const before = hint.textContent;
    try {
      await navigator.clipboard.writeText(codeFor(target).css);
      hint.textContent = 'CSS copied';
    } catch {
      hint.textContent = 'Copy blocked by this page: use Copy CSS in the panel';
    }
    setTimeout(() => (hint.textContent = before), 1200);
  }

  const onScroll = () => redraw();
  const swallow = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu'] as const;

  function start(next: InspectMode) {
    if (!mode) {
      document.documentElement.append(host);
      addEventListener('mousemove', onMove, true);
      addEventListener('click', onClick, true);
      addEventListener('keydown', onKey, true);
      addEventListener('scroll', onScroll, true);
      addEventListener('resize', onScroll);
      for (const t of swallow) addEventListener(t, block, true);
    }
    if (mode !== next) pinned = null;
    mode = next;
    // Full help first, then a compact label so it covers less of the page.
    hint.textContent = `${HINTS[next]} · I M T C L switch · Shift+C copy CSS · Esc exits`;
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => { if (mode) hint.textContent = `${HINTS[mode].split(' · ')[0]} · Esc exits`; }, 3500);
    redraw();
    cb.onMode(mode);
  }

  function stop() {
    if (!mode) return;
    mode = null;
    cancelAnimationFrame(frame);
    clearTimeout(hintTimer);
    hint.classList.remove('dodge');
    removeEventListener('mousemove', onMove, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    removeEventListener('scroll', onScroll, true);
    removeEventListener('resize', onScroll);
    for (const t of swallow) removeEventListener(t, block, true);
    host.remove();
    hovered = pinned = null;
    cb.onMode(null);
  }

  return { start, stop, get mode() { return mode; } };
}
