// Hover overlay in its own shadow root: page CSS can't leak in or out, and the page layout is untouched
// (one fixed, pointer-events:none host appended to <html>).
import { describeType, type TypeInfo } from '@/core/typography';
import { readType } from '@/utils/fonts';

export type Mode = 'type';

const CSS = `
:host { all: initial; }
.box { position: fixed; pointer-events: none; outline: 1px solid oklch(0.65 0.2 255); background: oklch(0.65 0.2 255 / 0.08); display: none; }
.box.pinned { outline: 2px solid oklch(0.65 0.2 150); background: oklch(0.65 0.2 150 / 0.08); }
.tip { position: fixed; pointer-events: none; display: none; max-width: 360px; padding: 4px 8px; border-radius: 4px;
  font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #fff; background: oklch(0.25 0.02 260 / 0.95);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hint { position: fixed; right: 12px; bottom: 12px; pointer-events: none; padding: 4px 8px; border-radius: 4px;
  font: 12px/1.4 system-ui, sans-serif; color: #fff; background: oklch(0.25 0.02 260 / 0.9); }
`;

export interface OverlayCallbacks {
  onPick(info: TypeInfo): void;
  onStop(): void;
}

export function createOverlay(cb: OverlayCallbacks) {
  const host = document.createElement('design-inspector-overlay');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const div = (className: string, text = '') => Object.assign(document.createElement('div'), { className, textContent: text });
  const style = document.createElement('style');
  style.textContent = CSS;
  const hoverBox = div('box');
  const pinBox = div('box pinned');
  const tip = div('tip');
  root.append(style, hoverBox, pinBox, tip, div('hint', 'Type mode · click to pin · Esc to exit'));

  let active = false;
  let hovered: Element | null = null;
  let pinned: Element | null = null;
  let frame = 0;

  const place = (box: HTMLDivElement, el: Element | null) => {
    if (!el || !el.isConnected) { box.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  };

  const showTip = (el: Element) => {
    tip.textContent = describeType(readType(el)).short;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const below = r.bottom + 6 + 24 < innerHeight;
    tip.style.left = `${Math.max(4, Math.min(r.left, innerWidth - tip.offsetWidth - 4))}px`;
    tip.style.top = `${below ? r.bottom + 6 : Math.max(4, r.top - 30)}px`;
  };

  const targetAt = (x: number, y: number): Element | null => {
    const el = document.elementFromPoint(x, y);
    return el && el !== host ? el : null;
  };

  const onMove = (e: MouseEvent) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const el = targetAt(e.clientX, e.clientY);
      if (!el || el === hovered) return;
      hovered = el;
      place(hoverBox, el);
      showTip(el);
    });
  };

  const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };

  const onClick = (e: MouseEvent) => {
    block(e);
    const el = targetAt(e.clientX, e.clientY);
    if (!el) return;
    pinned = el;
    place(pinBox, el);
    cb.onPick(describeType(readType(el)));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { block(e); stop(); }
  };

  const onScroll = () => {
    place(hoverBox, hovered);
    place(pinBox, pinned);
    if (hovered) showTip(hovered);
  };

  const swallow = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu'] as const;

  function start(_mode: Mode) {
    if (active) return;
    active = true;
    document.documentElement.append(host);
    addEventListener('mousemove', onMove, true);
    addEventListener('click', onClick, true);
    addEventListener('keydown', onKey, true);
    addEventListener('scroll', onScroll, true);
    addEventListener('resize', onScroll);
    for (const t of swallow) addEventListener(t, block, true);
  }

  function stop() {
    if (!active) return;
    active = false;
    cancelAnimationFrame(frame);
    removeEventListener('mousemove', onMove, true);
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    removeEventListener('scroll', onScroll, true);
    removeEventListener('resize', onScroll);
    for (const t of swallow) removeEventListener(t, block, true);
    host.remove();
    hovered = pinned = null;
    cb.onStop();
  }

  return { start, stop, get active() { return active; } };
}
