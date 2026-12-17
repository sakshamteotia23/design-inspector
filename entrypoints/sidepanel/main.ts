import type { InspectMode, MeasureInfo, Msg, Pick, ScanResult } from '@/utils/messages';
import type { TypeInfo } from '@/core/typography';
import { sidesText, type BoxInfo } from '@/core/box';
import type { ColorInfo } from '@/core/contrast';
import { formatOklch, parseColor, rgbToOklch, toHex } from '@/core/color';
import { detect, requirements, type Detection, type Rule } from '@/core/detect';
import stackRules from '@/core/stack-rules.json';

const rules = stackRules.rules as Rule[];
const categories: Record<string, string> = stackRules.categories;
const req = requirements(rules);

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const status = $<HTMLParagraphElement>('#status');
const results = $<HTMLElement>('#results');
const rescanBtn = $<HTMLButtonElement>('#rescan');
const openedAt = performance.now();
const isMac = /Mac/i.test(navigator.userAgent);
let hint = 'click the toolbar icon';
let windowId: number | undefined;

/** The user's actual shortcut (they can change it), in Mac symbols on macOS. */
async function getShortcut(): Promise<string> {
  const cmd = (await browser.commands.getAll()).find((c) => c.name === 'toggle-panel');
  const raw = cmd?.shortcut ?? '';
  if (!isMac || raw === '') return raw;
  const symbols: Record<string, string> = { Alt: '⌥', Option: '⌥', Shift: '⇧', Ctrl: '⌃', MacCtrl: '⌃', Command: '⌘' };
  return raw.includes('+') ? raw.split('+').map((k) => symbols[k] ?? k).join('') : raw; // Chrome already uses symbols
}

function setStatus(text: string, state: 'ok' | 'error' | 'busy') {
  status.textContent = text;
  status.dataset.state = state;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function level(c: number): 'high' | 'mid' | 'low' {
  return c >= 0.9 ? 'high' : c >= 0.75 ? 'mid' : 'low';
}

function render(found: Detection[]) {
  results.replaceChildren();
  if (found.length === 0) {
    results.append(el('p', { className: 'empty', textContent: 'No designer-relevant tech detected on this page.' }));
    return;
  }
  // Category order follows stack-rules.json; detections are already sorted by confidence.
  for (const [id, label] of Object.entries(categories)) {
    const items = found.filter((d) => d.category === id);
    if (items.length === 0) continue;
    const list = el('ul');
    for (const d of items) {
      const pct = Math.round(d.confidence * 100);
      list.append(
        el('li', { className: 'item' },
          el('details', {},
            el('summary', {},
              el('span', { className: 'name', textContent: d.name }),
              el('span', { className: 'conf', textContent: `${pct}%`, title: `Confidence ${pct}%` }),
            ),
            el('ul', { className: 'evidence' }, ...d.evidence.map((e) => el('li', { textContent: e }))),
          ),
          el('p', { className: 'why', textContent: d.why }),
        ),
      );
      (list.lastElementChild!.querySelector('.conf') as HTMLElement).dataset.level = level(d.confidence);
    }
    results.append(el('section', {}, el('h2', { textContent: label }), list));
  }
}

async function scan() {
  if (windowId === undefined) return;
  setStatus('Scanning…', 'busy');
  const res: ScanResult | undefined = await browser.runtime
    .sendMessage({ type: 'stack:scan', windowId, req } satisfies Msg)
    .catch((e: unknown) => ({ ok: false as const, error: String(e) }));
  if (!res?.ok) {
    results.replaceChildren();
    setStatus(`Can't read this tab. Open a web page, then ${hint}. Browser pages (chrome://, about:) can't be inspected.`, 'error');
    return;
  }
  const found = detect(rules, res.snapshot);
  setStatus(`${new URL(res.url).host} · ${found.length} detected`, 'ok');
  render(found);
}

// ---------- Tabs ----------
type Tab = 'inspect' | 'stack';
let scanned = false;

function showTab(tab: Tab) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#tab-inspect').hidden = tab !== 'inspect';
  $('#tab-stack').hidden = tab !== 'stack';
  if (tab === 'stack' && !scanned) { scanned = true; void scan(); }
}

// ---------- Inspector ----------
const inspStatus = $<HTMLParagraphElement>('#insp-status');
const inspResults = $<HTMLElement>('#insp-results');
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('.mode')];
const MODE_HINT: Record<InspectMode, string> = {
  box: 'Hover an element to see its box model · click to pin',
  measure: 'Click one element, then hover or click another',
  type: 'Hover text · click to pin',
  color: 'Hover text · click to pin',
};
let mode: InspectMode | null = null;

function setMode(next: InspectMode | null, note?: string) {
  mode = next;
  for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === next));
  inspStatus.dataset.state = note ? 'error' : next ? 'on' : '';
  inspStatus.textContent = note ?? (next ? `${MODE_HINT[next]} · Esc exits` : 'Pick a tool: I box · M measure · T type · C colour');
}

async function startMode(next: InspectMode | null) {
  if (windowId === undefined) return;
  if (next === mode && next) next = null; // pressing the active tool again turns it off
  const res = await browser.runtime
    .sendMessage((next ? { type: 'inspect:start', windowId, mode: next } : { type: 'inspect:stop', windowId }) satisfies Msg)
    .catch(() => null);
  if (next && !res?.ok) return setMode(null, `Can't inspect this tab. Open a web page, then ${hint}.`);
  setMode(next);
}

function copyable(value: string) {
  const b = el('button', { type: 'button', className: 'copy', title: 'Copy', textContent: value });
  b.addEventListener('click', () => {
    void navigator.clipboard.writeText(value).then(() => {
      b.textContent = 'Copied';
      setTimeout(() => (b.textContent = value), 900);
    });
  });
  return b;
}

type Row = [string, (Node | string)[]];
const table = (rows: Row[]) =>
  el('table', { className: 'props' }, ...rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row', textContent: k }), el('td', {}, ...v))));

function swatch(color: string) {
  const s = el('span', { className: 'swatch' });
  s.style.background = color;
  return s;
}

function renderType(t: TypeInfo): Node[] {
  const sample = el('p', { className: 'sample', textContent: t.text || `<${t.tag}>` });
  sample.style.cssText = `font-family:${t.stack};font-weight:${t.weight.split(' ')[0]};font-style:${t.style};color:${t.colorHex}`;
  return [sample, table([
    ['Font', [copyable(t.family), ' ', el('span', { className: 'src', textContent: `(${t.source})` })]],
    ['Weight', [copyable(t.weight)]],
    ['Size', [copyable(t.size)]],
    ['Line height', [copyable(t.lineHeight)]],
    ['Letter spacing', [copyable(t.letterSpacing)]],
    ['Colour', [swatch(t.colorHex), copyable(t.colorHex)]],
    ['', [copyable(t.colorOklch)]],
    ['Style', [t.style]],
    ['Transform', [t.transform]],
    ['Stack', [copyable(t.stack)]],
    ['Element', [`<${t.tag}>`]],
  ])];
}

function renderBox(b: BoxInfo): Node[] {
  // Nested diagram: margin > border > padding > content, like browser devtools.
  const layer = (cls: string, label: string, s: BoxInfo['margin'], inner: Node) =>
    el('div', { className: `bm ${cls}` },
      el('span', { className: 'bm-label', textContent: label }),
      el('span', { className: 'bm-t', textContent: `${Math.round(s.top * 100) / 100 || '–'}` }),
      el('div', { className: 'bm-row' },
        el('span', { textContent: `${Math.round(s.left * 100) / 100 || '–'}` }), inner,
        el('span', { textContent: `${Math.round(s.right * 100) / 100 || '–'}` })),
      el('span', { className: 'bm-b', textContent: `${Math.round(s.bottom * 100) / 100 || '–'}` }));
  const content = el('div', { className: 'bm content', textContent: `${b.content.width} × ${b.content.height}` });
  const diagram = layer('margin', 'margin', b.margin, layer('border', 'border', b.border, layer('padding', 'padding', b.padding, content)));
  const r = (n: number) => Math.round(n * 100) / 100;
  return [el('p', { className: 'sample mono', textContent: b.label }), diagram, table([
    ['Size', [copyable(`${r(b.rect.width)} × ${r(b.rect.height)}`)]],
    ['Content', [copyable(`${b.content.width} × ${b.content.height}`)]],
    ['Margin', [copyable(sidesText(b.margin))]],
    ['Border', [copyable(sidesText(b.border))]],
    ['Padding', [copyable(sidesText(b.padding))]],
    ['Box sizing', [b.boxSizing]],
    ['Display', [b.display]],
  ])];
}

function renderMeasure(m: MeasureInfo): Node[] {
  const dir = (s: MeasureInfo['segments'][number]) => (s.y1 === s.y2 ? 'Horizontal' : 'Vertical');
  return [
    el('p', { className: 'sample mono', textContent: `${m.a} → ${m.b}` }),
    m.segments.length
      ? table(m.segments.map((s): Row => [dir(s), [copyable(`${s.value}px`)]]))
      : el('p', { className: 'empty', textContent: 'The elements overlap: no gap to measure.' }),
  ];
}

function renderColor(c: ColorInfo): Node[] {
  const sample = el('p', { className: 'sample contrast', textContent: c.text || 'Sample text' });
  sample.style.cssText = `color:${c.fgHex};background:${c.bgHex}`;
  const badge = (label: string, pass: boolean) => el('span', { className: `badge ${pass ? 'pass' : 'fail'}`, textContent: `${label} ${pass ? '✓' : '✗'}` });
  return [sample, table([
    ['Contrast', [el('strong', { textContent: `${c.ratio}:1` }), ' ', badge('AA', c.aa), ' ', badge('AAA', c.aaa)]],
    ['Text size', [c.large ? 'Large (needs 3:1 for AA)' : 'Normal (needs 4.5:1 for AA)']],
    ['Text', [swatch(c.fgHex), copyable(c.fgHex)]],
    ['', [copyable(c.fgOklch)]],
    ['Background', [swatch(c.bgHex), copyable(c.bgHex)]],
    ['', [copyable(c.bgOklch)]],
    ...(c.approximate ? [['Note', ['Background image or gradient behind the text: ratio is approximate.']] as Row] : []),
  ])];
}

function renderPick(p: Pick) {
  const nodes =
    p.kind === 'type' ? renderType(p.info)
    : p.kind === 'box' ? renderBox(p.info)
    : p.kind === 'measure' ? renderMeasure(p.info)
    : renderColor(p.info);
  inspResults.replaceChildren(...nodes);
}

// Eyedropper: Chromium only (EyeDropper API); hidden where unsupported, e.g. Firefox.
type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };
const EyeDropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
const dropperBtn = $<HTMLButtonElement>('#eyedropper');
if (EyeDropper) {
  dropperBtn.hidden = false;
  dropperBtn.addEventListener('click', async () => {
    try {
      const { sRGBHex } = await new EyeDropper().open();
      const rgba = parseColor(sRGBHex.startsWith('#') ? hexToRgb(sRGBHex) : sRGBHex);
      if (!rgba) return;
      inspResults.replaceChildren(el('p', { className: 'sample mono', textContent: 'Picked colour' }), table([
        ['Hex', [swatch(toHex(rgba)), copyable(toHex(rgba))]],
        ['OKLCH', [copyable(formatOklch(rgbToOklch(rgba)))]],
      ]));
    } catch { /* user cancelled */ }
  });
}
function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

// ---------- Init ----------
const PANEL_KEYS: Record<string, InspectMode> = { i: 'box', m: 'measure', t: 'type', c: 'color' };

async function init() {
  const shortcut = await getShortcut();
  $('#shortcut').textContent = shortcut || 'No shortcut';
  if (shortcut) hint = `press ${shortcut} or click the toolbar icon`;

  windowId = (await browser.windows.getCurrent()).id;
  browser.runtime.connect({ name: `panel:${windowId}` }); // lets the background clean up when the panel closes

  browser.runtime.onMessage.addListener((msg: Msg) => {
    // Chromium has no native toggle: the shortcut re-sends "open", so an already-open panel closes itself.
    if (msg.type === 'panel:toggle' && msg.windowId === windowId && performance.now() - openedAt > 500) {
      void startMode(null).finally(() => window.close());
    } else if (msg.type === 'inspect:picked') {
      renderPick(msg.pick);
    } else if (msg.type === 'inspect:mode') {
      setMode(msg.mode); // changed from the page (I M T C keys or Esc)
    }
  });

  // Follow the user: on tab switch or page load the overlay is gone; rescan if the Stack tab was used.
  browser.tabs.onActivated.addListener((info) => {
    if (info.windowId !== windowId) return;
    setMode(null);
    if (scanned) void scan();
  });
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.status !== 'complete' || !tab.active || tab.windowId !== windowId) return;
    setMode(null);
    if (scanned) void scan();
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.addEventListener('click', () => showTab(b.dataset.tab as Tab));
  for (const b of modeButtons) b.addEventListener('click', () => { showTab('inspect'); void startMode(b.dataset.mode as InspectMode); });
  rescanBtn.addEventListener('click', () => void scan());

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    const next = PANEL_KEYS[k];
    if (next) { showTab('inspect'); void startMode(next); }
    else if (k === 's') showTab('stack');
    else if (k === 'r' && !$('#tab-stack').hidden) void scan();
    else if (e.key === 'Escape' && mode) void startMode(null);
  });

  showTab('inspect');
  setMode(null);
}

void init();
