import type { Code, InspectMode, MeasureInfo, Msg, Pick, ScanResult, StylesResult } from '@/utils/messages';
import type { LayoutInfo } from '@/core/layout';
import { audit, summarise, type AuditItem } from '@/core/audit';
import type { TypeInfo } from '@/core/typography';
import { sidesText, type BoxInfo } from '@/core/box';
import type { ColorInfo } from '@/core/contrast';
import { formatOklch, parseColor, rgbToOklch, toHex } from '@/core/color';
import type { Token, TokenSet } from '@/core/tokens';
import { exportTokens, FORMATS, type ExportFormat } from '@/core/export';
import { detect, requirements, type Detection, type Rule } from '@/core/detect';
import stackRules from '@/core/stack-rules.json';
import { COLOR_FORMATS, DEFAULT_FORMAT, LENGTH_FORMATS, formatValue, type ColorFormat, type CopyFormat, type CopySpec, type LengthFormat } from '@/core/formats';
import { checkSystem, describeSystem, fromTokenSet, parseDesignSystem, pct, type Coverage, type DesignSystem } from '@/core/design-system';
import type { HighlightQuery } from '@/core/audit';
import { loadCopyFormat, loadDesignSystem, loadDismissed, onDesignSystemChange, saveCopyFormat, saveDesignSystem, saveDismissed } from '@/utils/settings';
import { bySeverity, rank, SEVERITY_LABEL, type Ranked } from '@/core/triage';
import { cleanGrid, DEFAULT_GRID, GRID_KINDS, nextGrid, type GridKind, type GridSpec } from '@/core/grid';
import { loadGridPrefs, saveGridPrefs } from '@/utils/settings';
import { createPanelPalette, type PanelCommand } from './palette';
import './features.css';
import './tools.css';
import './handoff.css';
import { createHandoff } from './handoff';
import { createCapture } from './capture';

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
  void handoff.scanFonts();
}

// ---------- Tabs ----------
type Tab = 'inspect' | 'tokens' | 'summary' | 'handoff' | 'stack';
let scanned = false;

function showTab(tab: Tab) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#tab-inspect').hidden = tab !== 'inspect';
  $('#tab-tokens').hidden = tab !== 'tokens';
  $('#tab-summary').hidden = tab !== 'summary';
  $('#tab-handoff').hidden = tab !== 'handoff';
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
  layout: 'Hover inside a flex or grid container · click to pin',
  edit: 'Click an element, then change its text, colour or spacing here',
};
let mode: InspectMode | null = null;

function setMode(next: InspectMode | null, note?: string) {
  mode = next;
  for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === next));
  inspStatus.dataset.state = note ? 'error' : next ? 'on' : '';
  inspStatus.textContent = note ?? (next ? `${MODE_HINT[next]} · hold Alt for distances · Esc exits` : 'Pick a tool: I box · M measure · T type · C colour · L layout · V edit');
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

// ---------- Click to copy (format chosen in the "Copy as" bar, F cycles the colour format) ----------
let fmt: CopyFormat = { ...DEFAULT_FORMAT };
const fmtColor = $<HTMLSelectElement>('#fmt-color');
const fmtLength = $<HTMLSelectElement>('#fmt-length');
for (const [id, label] of Object.entries(COLOR_FORMATS)) fmtColor.append(el('option', { value: id, textContent: label }));
for (const [id, label] of Object.entries(LENGTH_FORMATS)) fmtLength.append(el('option', { value: id, textContent: label }));

function setFormat(next: CopyFormat) {
  fmt = next;
  fmtColor.value = fmt.color;
  fmtLength.value = fmt.length;
  void saveCopyFormat(fmt);
}
fmtColor.addEventListener('change', () => setFormat({ ...fmt, color: fmtColor.value as ColorFormat }));
fmtLength.addEventListener('change', () => setFormat({ ...fmt, length: fmtLength.value as LengthFormat }));

function cycleColorFormat() {
  const ids = Object.keys(COLOR_FORMATS) as ColorFormat[];
  setFormat({ ...fmt, color: ids[(ids.indexOf(fmt.color) + 1) % ids.length]! });
  flash(`Colours copy as ${COLOR_FORMATS[fmt.color]}`);
}

/** Brief confirmation in the format bar's live region. */
const fmtNote = $<HTMLSpanElement>('#fmt-note');
let noteTimer = 0;
function flash(text: string) {
  fmtNote.textContent = text;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => (fmtNote.textContent = ''), 1600);
}

/** A value that copies itself on click, converted to the chosen format (spec says what kind of value it is). */
function copyable(value: string, spec: CopySpec = { kind: 'text' }) {
  const b = el('button', { type: 'button', className: 'copy', textContent: value });
  const out = () => formatValue(value, spec, fmt);
  b.addEventListener('mouseenter', () => (b.title = `Copy ${out()}`));
  b.addEventListener('focus', () => (b.title = `Copy ${out()}`));
  b.addEventListener('click', () => {
    const text = out();
    void navigator.clipboard.writeText(text).then(() => {
      b.dataset.copied = '';
      flash(`Copied ${text}`);
      setTimeout(() => delete b.dataset.copied, 900);
    });
  });
  return b;
}
const COLOR = (role?: 'text' | 'bg' | 'border'): CopySpec => ({ kind: 'color', role });
const LEN = (role: import('@/core/formats').LengthRole, fontSize?: number): CopySpec => ({ kind: 'length', role, fontSize });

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
    ['Size', [copyable(t.size, LEN('text'))]],
    ['Line height', [copyable(t.lineHeight, LEN('leading'))]],
    ['Letter spacing', [copyable(t.letterSpacing, LEN('tracking', parseFloat(t.size)))]],
    ['Colour', [swatch(t.colorHex), copyable(t.colorHex, COLOR('text'))]],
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
    ['Size', [copyable(`${r(b.rect.width)} × ${r(b.rect.height)}`, LEN('size'))]],
    ['Content', [copyable(`${b.content.width} × ${b.content.height}`, LEN('size'))]],
    ['Margin', [copyable(sidesText(b.margin), LEN('m'))]],
    ['Border', [copyable(sidesText(b.border))]],
    ['Padding', [copyable(sidesText(b.padding), LEN('p'))]],
    ['Box sizing', [b.boxSizing]],
    ['Display', [b.display]],
  ])];
}

function renderMeasure(m: MeasureInfo): Node[] {
  const dir = (s: MeasureInfo['segments'][number]) => (s.y1 === s.y2 ? 'Horizontal' : 'Vertical');
  return [
    el('p', { className: 'sample mono', textContent: `${m.a} → ${m.b}` }),
    m.segments.length
      ? table(m.segments.map((s): Row => [dir(s), [copyable(`${s.value}px`, LEN('gap'))]]))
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
    ['Text', [swatch(c.fgHex), copyable(c.fgHex, COLOR('text'))]],
    ['', [copyable(c.fgOklch)]],
    ['Background', [swatch(c.bgHex), copyable(c.bgHex, COLOR('bg'))]],
    ['', [copyable(c.bgOklch)]],
    ...(c.fix?.token ? [['Nearest token', [swatch(c.fix.token.hex), copyable(c.fix.token.hex, COLOR('text')), ` ${c.fix.token.name} · ${c.fix.token.ratio}:1`]] as Row] : []),
    ...(c.fix ? [[c.fix.token ? 'Or adjust' : 'Passing colour', [swatch(c.fix.adjusted.hex), copyable(c.fix.adjusted.hex, COLOR('text')), ` ${c.fix.adjusted.ratio}:1 · same hue`]] as Row] : []),
    ...(c.fix && !c.fix.token && !system ? [['Tip', ['Import your design system (Summary tab) to get the nearest passing token.']] as Row] : []),
    ...(c.approximate ? [['Note', ['Background image or gradient behind the text: ratio is approximate.']] as Row] : []),
  ]), failingButton()];
}

/** Outlines every text element on the page that fails WCAG AA. */
function failingButton() {
  const b = el('button', { type: 'button', className: 'flag', textContent: 'Flag all failing text on the page' });
  b.addEventListener('click', async () => {
    const n = await highlightQuery({ kind: 'contrast-fails' });
    b.textContent = n === null ? "Can't highlight on this tab" : n ? `${n} failing text element${n === 1 ? '' : 's'} outlined · Esc on the page clears` : 'No failing text on this page';
  });
  return b;
}

function renderLayout(l: LayoutInfo): Node[] {
  const rows: Row[] = [['Display', [l.display]]];
  if (l.kind === 'flex') rows.push(['Direction', [l.flexDirection]], ['Wrap', [l.flexWrap]], ['Justify', [l.justifyContent]], ['Align', [l.alignItems]]);
  if (l.kind === 'grid') rows.push(['Columns', [copyable(l.gridTemplateColumns)]], ['Rows', [copyable(l.gridTemplateRows)]], ['Justify', [l.justifyContent]], ['Align', [l.alignItems]]);
  rows.push(['Gap', [copyable(l.gap, LEN('gap'))]], ['Items', [`${l.children}`]]);
  return [el('p', { className: 'sample mono', textContent: l.label }), table(rows)];
}

let lastCode: Code | null = null;
let lastPickKind: Pick['kind'] | null = null;

function copyButton(label: string, text: string) {
  const b = el('button', { type: 'button', textContent: label });
  b.addEventListener('click', () => void navigator.clipboard.writeText(text).then(() => {
    b.textContent = 'Copied';
    setTimeout(() => (b.textContent = label), 900);
  }));
  return b;
}

function renderCode(code: Code): Node[] {
  const pre = el('pre', { className: 'code', textContent: code.css });
  return [
    el('div', { className: 'codebar' },
      copyButton('Copy CSS (⇧C)', code.css), copyButton('Copy Tailwind', code.tailwind),
      ...(code.svg ? [copyButton('Copy SVG', code.svg)] : [])),
    pre,
    el('pre', { className: 'code', textContent: code.tailwind }),
  ];
}

function renderPick(p: Pick) {
  const nodes =
    p.kind === 'type' ? renderType(p.info)
    : p.kind === 'box' ? renderBox(p.info)
    : p.kind === 'measure' ? renderMeasure(p.info)
    : p.kind === 'layout' ? renderLayout(p.info)
    : p.kind === 'edit' ? handoff.renderEdit(p.info)
    : renderColor(p.info);
  lastCode = 'code' in p ? p.code : null;
  lastPickKind = p.kind;
  inspResults.replaceChildren(...nodes, ...(lastCode ? renderCode(lastCode) : []));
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
        ['Hex', [swatch(toHex(rgba)), copyable(toHex(rgba), COLOR())]],
        ['OKLCH', [copyable(formatOklch(rgbToOklch(rgba)))]],
      ]));
    } catch { /* user cancelled */ }
  });
}
function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}


// ---------- Token Extractor ----------
const tokStatus = $<HTMLParagraphElement>('#tok-status');
const tokResults = $<HTMLElement>('#tok-results');
const tokExport = $<HTMLElement>('#tok-export');
const tokFormat = $<HTMLSelectElement>('#tok-format');
let tokens: TokenSet | null = null;

for (const [id, f] of Object.entries(FORMATS)) tokFormat.append(el('option', { value: id, textContent: f.label }));

function setTokStatus(text: string, state: 'ok' | 'error' | 'busy' | '') {
  tokStatus.textContent = text;
  tokStatus.dataset.state = state;
}

/** Clustering runs in a Web Worker so the panel stays responsive on large pages. */
function cluster(raw: import('@/core/tokens').RawStyles): Promise<TokenSet> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./tokens.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TokenSet>) => { resolve(e.data); worker.terminate(); };
    worker.onerror = (e) => { reject(new Error(e.message)); worker.terminate(); };
    worker.postMessage(raw);
  });
}

async function extract() {
  if (windowId === undefined) return;
  setTokStatus('Reading styles…', 'busy');
  const res: StylesResult | null = await browser.runtime.sendMessage({ type: 'tokens:collect', windowId } satisfies Msg).catch(() => null);
  if (!res?.ok) {
    tokResults.replaceChildren();
    tokExport.hidden = true;
    return setTokStatus(`Can't read this tab. Open a web page, then ${hint}.`, 'error');
  }
  setTokStatus('Clustering…', 'busy');
  try {
    tokens = await cluster(res.raw);
  } catch (e) {
    return setTokStatus(`Extraction failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
  }
  const host = new URL(tokens.source).host;
  setTokStatus(`${host} · ${tokens.elements} elements · ${tokens.cssVarCount} CSS variables read`, 'ok');
  tokExport.hidden = false;
  renderTokens(tokens);
}

const kebab = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

/** One token row: [visual] [editable name] [count] / value line. */
function tokRow(t: Token, visual: Node, value: (string | Node)[]) {
  const input = document.createElement('input');
  input.value = t.name;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Token name');
  input.addEventListener('change', () => { t.name = kebab(input.value) || t.name; input.value = t.name; });
  return el('div', { className: 'tok' }, visual, input, el('span', { className: 'count', textContent: `${t.count}×`, title: `Used ${t.count} times` }),
    el('span', { className: 'val' }, ...value));
}

function group(title: string, meta: string, rows: Node[], open = true) {
  const d = el('details', { className: 'group', open },
    el('summary', {}, title, ' ', el('span', { className: 'meta', textContent: meta })), ...rows);
  return d;
}

function renderTokens(t: TokenSet) {
  const maxSpace = Math.max(1, ...t.spacing.tokens.map((s) => s.px));
  const box = (css: string) => { const b = el('span', { className: 'swatch' }); b.style.cssText = css; return b; };
  const varNote = (v?: string) => (v ? ` · var(${v})` : '');
  const sections = [
    group('Colour', `${t.colors.length}`, t.colors.map((c) =>
      tokRow(c, swatch(c.value), [`${c.value} · ${c.oklch} · ${c.roles.join(', ')}${varNote(c.cssVar)}`]))),
    group('Spacing', `base ${t.spacing.base}px · ${t.spacing.tokens.length}`, t.spacing.tokens.map((s) => {
      const bar = el('span', { className: 'bar' });
      bar.style.width = `${Math.max(2, (s.px / maxSpace) * 100)}%`;
      return tokRow(s, el('span'), [bar, ' ', s.value, s.onScale ? '' : el('span', { className: 'off', textContent: ' · off-scale' }), varNote(s.cssVar)]);
    })),
    group('Font families', `${t.fonts.length}`, t.fonts.map((f) => tokRow(f, el('span', { textContent: 'Aa' }), [f.value]))),
    group('Type ramp', `${t.text.length}`, t.text.map((x) => {
      const sample = el('span', { textContent: 'Aa' });
      sample.style.cssText = `font-family:${x.family};font-size:${Math.min(parseFloat(x.size), 22)}px;font-weight:${x.weight}`;
      return tokRow(x, sample, [`${x.size} / ${x.lineHeight} · ${x.weight}${x.letterSpacing !== 'normal' ? ` · ${x.letterSpacing}` : ''}`]);
    })),
    group('Radius', `${t.radius.length}`, t.radius.map((r) => tokRow(r, box(`border-radius:${r.name === "radius-full" ? 8 : Math.min(parseFloat(r.value) / 2, 6)}px;background:oklch(0.65 0.2 255 / 0.35)`), [r.value]))),
    group('Shadows', `${t.shadows.length}`, t.shadows.map((x) => tokRow(x, box(`box-shadow:${x.value};background:Canvas`), [x.value]))),
    group('Breakpoints', `${t.breakpoints.length}`, t.breakpoints.map((b) => tokRow(b, el('span'), [b.value]))),
  ];
  tokResults.replaceChildren(...sections);
}

$<HTMLButtonElement>('#extract').addEventListener('click', () => void extract());
$<HTMLButtonElement>('#tok-copy').addEventListener('click', async (e) => {
  if (!tokens) return;
  const btn = e.currentTarget as HTMLButtonElement;
  await navigator.clipboard.writeText(exportTokens(tokens, tokFormat.value as ExportFormat));
  btn.textContent = 'Copied';
  setTimeout(() => (btn.textContent = 'Copy'), 900);
});
$<HTMLButtonElement>('#tok-system').addEventListener('click', async (e) => {
  if (!tokens) return;
  await setSystem(fromTokenSet(tokens));
  (e.currentTarget as HTMLButtonElement).textContent = 'Saved as system';
  setTimeout(() => ($<HTMLButtonElement>('#tok-system').textContent = 'Use as system'), 1200);
});
$<HTMLButtonElement>('#tok-download').addEventListener('click', () => {
  if (!tokens) return;
  const f = FORMATS[tokFormat.value as ExportFormat];
  const url = URL.createObjectURL(new Blob([exportTokens(tokens, tokFormat.value as ExportFormat)], { type: f.mime }));
  const a = el('a', { href: url, download: f.file });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});


// ---------- Summary & audit ----------
const sumStatus = $<HTMLParagraphElement>('#sum-status');
const sumResults = $<HTMLElement>('#sum-results');

/** Outlines matching elements on the page; returns how many, or null if the tab can't be reached. */
async function highlightQuery(query: HighlightQuery | null): Promise<number | null> {
  if (windowId === undefined) return null;
  const res = await browser.runtime.sendMessage({ type: 'audit:highlight', windowId, query } satisfies Msg).catch(() => null);
  return res?.ok ? (res.count as number) : null;
}

async function highlightOnPage(item: AuditItem | null) {
  const n = await highlightQuery(item?.query ?? null);
  if (item) sumStatus.textContent = n !== null ? `${n} element${n === 1 ? '' : 's'} highlighted · Esc on the page clears` : "Can't highlight on this tab.";
}

// ---------- Design system (import, persisted locally) ----------
let system: DesignSystem | null = null;
const dsStatus = $<HTMLParagraphElement>('#ds-status');
const dsRemove = $<HTMLButtonElement>('#ds-remove');
const dsPasteBox = $<HTMLDivElement>('#ds-paste-box');
const dsText = $<HTMLTextAreaElement>('#ds-text');
const dsFile = $<HTMLInputElement>('#ds-file');
let lastRaw: import('@/core/tokens').RawStyles | null = null;

function renderSystemBar(error?: string) {
  dsStatus.dataset.state = error ? 'error' : system ? 'ok' : '';
  dsStatus.textContent = error ?? (system ? `${system.name} · ${describeSystem(system)}${system.skipped ? ` · ${system.skipped} skipped` : ''}` : 'No design system: import tokens to check this page against it.');
  dsStatus.title = system ? describeSystem(system) : '';
  dsRemove.hidden = !system;
}

async function setSystem(ds: DesignSystem | null) {
  system = ds;
  await saveDesignSystem(ds);
  renderSystemBar();
  if (lastRaw) renderSummary(lastRaw);
}

function importText(text: string, name?: string) {
  try {
    void setSystem(parseDesignSystem(text, name));
    dsPasteBox.hidden = true;
    dsText.value = '';
  } catch (e) {
    renderSystemBar(e instanceof Error ? e.message : String(e));
  }
}

$<HTMLButtonElement>('#ds-import').addEventListener('click', () => dsFile.click());
dsFile.addEventListener('change', async () => {
  const file = dsFile.files?.[0];
  if (file) importText(await file.text(), file.name);
  dsFile.value = '';
});
$<HTMLButtonElement>('#ds-paste').addEventListener('click', () => {
  dsPasteBox.hidden = !dsPasteBox.hidden;
  if (!dsPasteBox.hidden) dsText.focus();
});
$<HTMLButtonElement>('#ds-use').addEventListener('click', () => importText(dsText.value));
dsText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) importText(dsText.value);
  if (e.key === 'Escape') { dsPasteBox.hidden = true; $<HTMLButtonElement>('#ds-paste').focus(); }
});
dsRemove.addEventListener('click', () => void setSystem(null));

function countRows(rows: [string, number][], visual?: (v: string) => Node, spec?: CopySpec) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return rows.map(([v, n]) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${Math.max(2, (n / max) * 100)}%`;
    return el('div', { className: 'srow' },
      el('span', { className: 'name', title: v }, ...(visual ? [visual(v), ' '] : []), spec ? copyable(v, spec) : v),
      el('span', {}, bar),
      el('span', { className: 'count', textContent: `${n}×` }));
  });
}

async function summariseAndAudit(scrollToAudit = false) {
  if (windowId === undefined) return;
  sumStatus.dataset.state = 'busy';
  sumStatus.textContent = 'Reading styles…';
  const res: StylesResult | null = await browser.runtime.sendMessage({ type: 'tokens:collect', windowId } satisfies Msg).catch(() => null);
  if (!res?.ok) {
    sumResults.replaceChildren();
    sumStatus.dataset.state = 'error';
    sumStatus.textContent = `Can't read this tab. Open a web page, then ${hint}.`;
    return;
  }
  lastRaw = res.raw;
  dismissedHost = new URL(res.raw.url).host;
  dismissed = await loadDismissed(dismissedHost).catch(() => new Set<string>());
  renderSummary(res.raw);
  if (scrollToAudit) $('#top').scrollIntoView({ block: 'start' });
}

// Issues dismissed on this site (by host, saved locally), so re-runs only show what's left.
let dismissed = new Set<string>();
let dismissedHost = '';

async function setDismissed(next: Set<string>, focusAfter?: string) {
  dismissed = next;
  await saveDismissed(dismissedHost, dismissed);
  if (lastRaw) renderSummary(lastRaw);
  if (focusAfter) document.querySelector<HTMLElement>(focusAfter)?.focus();
}

/** One finding: the row highlights it on the page; × dismisses it on this site. */
function issueRow(it: Ranked) {
  const b = el('button', { type: 'button', className: 'issue', title: 'Highlight on the page' },
    el('strong', { textContent: it.title }), el('span', { className: 'count', textContent: `${it.count}×` }),
    el('span', { className: 'detail', textContent: it.detail }));
  b.dataset.kind = it.kind;
  b.dataset.severity = it.severity;
  b.addEventListener('click', () => void highlightOnPage(it));
  const x = el('button', { type: 'button', className: 'dismiss', textContent: '×', title: 'Dismiss on this site' });
  x.setAttribute('aria-label', `Dismiss "${it.title}" on this site`);
  x.addEventListener('click', () => {
    // Keep keyboard focus in the list: move to the next row's dismiss button (or the Run button).
    const next = x.closest('.irow')?.nextElementSibling?.querySelector<HTMLElement>('.issue');
    void setDismissed(new Set([...dismissed, it.key]), next ? undefined : '#summarise').then(() => {
      if (next?.dataset.key) document.querySelector<HTMLElement>(`.issue[data-key="${CSS.escape(next.dataset.key)}"]`)?.focus();
    });
  });
  b.dataset.key = it.key;
  return el('div', { className: 'irow' }, b, x);
}

/** Findings split into Must fix / Should fix / Minor; Minor starts collapsed when there are many. */
function severitySections(items: Ranked[]): Node[] {
  return bySeverity(items).map(([sev, list]) => {
    const d = el('details', { className: 'sev', open: sev !== 'low' || list.length <= 5 },
      el('summary', {}, el('span', { className: 'sev-dot' }), `${SEVERITY_LABEL[sev]} `, el('span', { className: 'meta', textContent: `${list.length}` })),
      ...list.map(issueRow));
    d.dataset.severity = sev;
    return d;
  });
}

function renderSummary(raw: import('@/core/tokens').RawStyles) {
  const s = summarise(raw);
  const a = audit(raw, system?.colors);
  const sys = system ? checkSystem(raw, system) : null;
  const sysRanked = rank(sys?.items ?? [], dismissed);
  const audRanked = rank(a.items, dismissed);
  const all = rank([...(sys?.items ?? []), ...a.items], dismissed);
  const issueCount = all.items.length;
  const high = all.items.filter((i) => i.severity === 'high').length;
  sumStatus.dataset.state = 'ok';
  sumStatus.textContent = `${new URL(raw.url).host} · ${raw.elements} elements · ${issueCount} issue${issueCount === 1 ? '' : 's'}${high ? ` · ${high} must fix` : ''}`;

  let systemGroup: HTMLElement;
  if (sys && system) {
    const c = sys.coverage;
    const meter = (label: string, cov: Coverage): Node[] => {
      if (!cov.total) return [];
      const p = pct(cov);
      const span = el('span', { className: 'cov', textContent: `${label} ${p}%` });
      span.dataset.level = p >= 90 ? 'high' : p >= 70 ? 'mid' : 'low';
      return [span];
    };
    const coverage = el('p', { className: 'coverage', title: 'Share of uses on this page that match a token' },
      ...meter('Colours', c.colors), ...meter('Spacing', c.spacing), ...meter('Font sizes', c.fontSizes), ...meter('Radius', c.radius), ...meter('Fonts', c.fonts));
    systemGroup = group('Design system', `${system.name} · ${sys.items.length} off-system · click to highlight`, [
      coverage,
      ...(sysRanked.items.length ? severitySections(sysRanked.items) : [el('p', { className: 'ok', textContent: sys.items.length ? 'Every remaining off-system value is dismissed.' : 'Every checked value on this page is in the design system.' })]),
    ]);
  } else {
    const btn = el('button', { type: 'button', textContent: 'Import design system…' });
    btn.addEventListener('click', () => dsFile.click());
    systemGroup = group('Design system', 'not imported', [el('p', { className: 'muted', textContent: 'Import W3C Design Tokens JSON, a Tailwind config or CSS variables to flag values that are not in your system.' }), btn], false);
  }
  systemGroup.id = 'system';

  const issues = audRanked.items.length
    ? severitySections(audRanked.items)
    : [el('p', { className: 'ok', textContent: a.items.length ? 'Every remaining audit issue is dismissed.' : `No issues: spacing sits on a ${a.base}px scale, colours are distinct & text passes AA.` })];

  const auditGroup = group('Audit', `${audRanked.items.length} · ${a.base}px scale · click to highlight`, issues);
  auditGroup.id = 'audit';

  // Top 5 across both lists: what to fix first.
  const top = all.items.slice(0, 5);
  const topGroup = group('Top issues', top.length ? `fix these first · ${issueCount} in total` : 'none', top.length
    ? top.map(issueRow)
    : [el('p', { className: 'ok', textContent: 'Nothing left to fix on this page.' })]);
  topGroup.id = 'top';
  const restore: Node[] = [];
  if (all.dismissed) {
    const r = el('button', { type: 'button', className: 'restore', textContent: `${all.dismissed} dismissed on ${dismissedHost} · Restore` });
    r.addEventListener('click', () => void setDismissed(new Set(), '#summarise'));
    restore.push(el('p', { className: 'muted' }, r));
  }
  sumResults.replaceChildren(
    topGroup,
    ...restore,
    systemGroup,
    auditGroup,
    group('Fonts', `${s.fonts.length}`, countRows(s.fonts)),
    group('Font sizes', `${s.sizes.length}`, countRows(s.sizes, undefined, LEN('text'))),
    group('Weights', `${s.weights.length}`, countRows(s.weights)),
    group('Colours', `${s.colors.length} · click a value to copy`, countRows(s.colors, (v) => swatch(v), COLOR())),
    group('Spacing', `${s.spacing.length}`, countRows(s.spacing, undefined, LEN('p'))),
  );
}

$<HTMLButtonElement>('#summarise').addEventListener('click', () => void summariseAndAudit());

// ---------- Grid overlay (G cycles: columns, 8 px, 4 px, 8 px & 4 px baseline, off) ----------
const gridKind = $<HTMLSelectElement>('#grid-kind');
const gridCols = $<HTMLInputElement>('#grid-cols');
const gridGutter = $<HTMLInputElement>('#grid-gutter');
for (const [id, label] of Object.entries(GRID_KINDS)) gridKind.append(el('option', { value: id, textContent: label }));
let grid: GridSpec | null = null;
let gridPrefs = { columns: DEFAULT_GRID.columns, gutter: DEFAULT_GRID.gutter };

/** Shows a grid state in the controls without touching the page (used for changes made on the page). */
function showGrid(next: GridSpec | null) {
  grid = next;
  if (next) gridPrefs = { columns: next.columns, gutter: next.gutter };
  gridKind.value = next?.kind ?? '';
  gridCols.value = String(gridPrefs.columns);
  gridGutter.value = String(gridPrefs.gutter);
  $('#grid-cols-wrap').hidden = $('#grid-gutter-wrap').hidden = next?.kind !== 'columns';
}

async function setGrid(next: GridSpec | null) {
  if (windowId === undefined) return;
  if (next) next = cleanGrid(next);
  const res = await browser.runtime.sendMessage({ type: 'grid:set', windowId, grid: next } satisfies Msg).catch(() => null);
  if (next && !res?.ok) {
    showGrid(null);
    inspStatus.dataset.state = 'error';
    inspStatus.textContent = `Can't show a grid on this tab. Open a web page, then ${hint}.`;
    return;
  }
  showGrid(next);
  void saveGridPrefs(gridPrefs);
}
const gridWith = (kind: GridKind): GridSpec => ({ kind, ...gridPrefs });
const cycleGrid = () => setGrid(nextGrid(grid, gridPrefs));

gridKind.addEventListener('change', () => void setGrid(gridKind.value ? gridWith(gridKind.value as GridKind) : null));
for (const input of [gridCols, gridGutter]) {
  input.addEventListener('change', () => {
    gridPrefs = cleanGrid({ kind: 'columns', columns: +gridCols.value, gutter: +gridGutter.value });
    if (grid) void setGrid(gridWith(grid.kind));
    else { showGrid(null); void saveGridPrefs(gridPrefs); }
  });
}

// ---------- Command palette (⌘K / Ctrl+K): every action, searchable ----------
const MOD = isMac ? '⌘' : 'Ctrl ';
const MODE_LABEL: Record<InspectMode, string> = { box: 'Box model', measure: 'Measure distance', type: 'Type', color: 'Colour & contrast', layout: 'Flex & grid layout', edit: 'Visual edit: text, colour & spacing' };
const MODE_KEY: Record<InspectMode, string> = { box: 'I', measure: 'M', type: 'T', color: 'C', layout: 'L', edit: 'V' };
const TAB_LABEL: Record<Tab, string> = { inspect: 'Inspect', tokens: 'Tokens', summary: 'Summary', handoff: 'Handoff', stack: 'Stack' };

// ---------- Handoff: spec sheet, visual edit, breakpoints, assets, font licences ----------
const handoff = createHandoff({
  windowId: () => windowId,
  system: () => system,
  hint: () => hint,
  showTab: (t) => showTab(t),
  startEdit: () => startMode('edit'),
  startBox: async (note) => { if (mode !== 'box') await startMode('box'); inspStatus.textContent = note; },
});
const capture = createCapture({
  windowId: () => windowId,
  hint: () => hint,
  showTab: (t) => showTab(t),
  startBox: async (note) => { if (mode !== 'box') await startMode('box'); inspStatus.textContent = note; },
});
handoff.setRerender((st) => { if (lastPickKind === 'edit') inspResults.replaceChildren(...handoff.renderEdit(st)); });
$<HTMLButtonElement>('#spec-build').addEventListener('click', () => void handoff.buildSpec());
$<HTMLButtonElement>('#bp-open').addEventListener('click', () => void handoff.openBreakpoints());
$<HTMLInputElement>('#bp-widths').addEventListener('keydown', (e) => { if (e.key === 'Enter') void handoff.openBreakpoints(); });
$<HTMLButtonElement>('#asset-find').addEventListener('click', () => void handoff.findAssets());
$<HTMLButtonElement>('#asset-download').addEventListener('click', () => void handoff.downloadAssets());
const toggleBreakpoints = () => (handoff.bpOpen ? handoff.closeBreakpoints() : handoff.openBreakpoints());

function commands(): PanelCommand[] {
  const out: PanelCommand[] = [];
  for (const m of Object.keys(MODE_LABEL) as InspectMode[]) {
    out.push({ id: `mode:${m}`, group: 'Inspect', label: MODE_LABEL[m], keys: MODE_KEY[m], run: () => { showTab('inspect'); return mode === m ? undefined : startMode(m); } });
  }
  out.push({ id: 'mode:off', group: 'Inspect', label: 'Stop inspecting', keys: 'Esc', when: () => mode !== null, run: () => startMode(null) });
  for (const k of Object.keys(GRID_KINDS) as GridKind[]) {
    out.push({ id: `grid:${k}`, group: 'Grid', label: k === 'columns' ? `${gridPrefs.columns} columns · ${gridPrefs.gutter} px gutter` : GRID_KINDS[k], run: () => setGrid(gridWith(k)) });
  }
  out.push({ id: 'grid:cycle', group: 'Grid', label: 'Next grid', keys: 'G', run: cycleGrid });
  out.push({ id: 'grid:off', group: 'Grid', label: 'Hide grid', when: () => grid !== null, run: () => setGrid(null) });
  out.push(
    { id: 'tokens:extract', group: 'Tokens', label: 'Extract design tokens', keys: 'E', run: () => { showTab('tokens'); return extract(); } },
    ...(Object.entries(FORMATS) as [ExportFormat, (typeof FORMATS)[ExportFormat]][]).map(([id, f]): PanelCommand => ({
      id: `tokens:copy:${id}`, group: 'Tokens', label: `Copy tokens as ${f.label}`, panelOnly: true, when: () => tokens !== null,
      run: async () => { await navigator.clipboard.writeText(exportTokens(tokens!, id)); setTokStatus(`Copied tokens as ${f.label}`, 'ok'); },
    })),
    { id: 'tokens:download', group: 'Tokens', label: 'Download tokens', when: () => tokens !== null, run: () => $<HTMLButtonElement>('#tok-download').click() },
    { id: 'tokens:system', group: 'Tokens', label: 'Use extracted tokens as design system', when: () => tokens !== null, run: () => $<HTMLButtonElement>('#tok-system').click() },
    { id: 'summary:run', group: 'Summary', label: 'Summarise page', keys: 'S', run: () => { showTab('summary'); return summariseAndAudit(); } },
    { id: 'summary:audit', group: 'Summary', label: 'Audit page', keys: 'A', run: () => { showTab('summary'); return summariseAndAudit(true); } },
    { id: 'summary:contrast', group: 'Summary', label: 'Flag all failing text', run: () => highlightQuery({ kind: 'contrast-fails' }) },
    { id: 'summary:clear', group: 'Summary', label: 'Clear highlights', run: () => highlightQuery(null) },
    { id: 'ds:import', group: 'Design system', label: 'Import tokens file…', panelOnly: true, run: () => { showTab('summary'); dsFile.click(); } },
    { id: 'ds:paste', group: 'Design system', label: 'Paste tokens', panelOnly: true, run: () => { showTab('summary'); dsPasteBox.hidden = false; dsText.focus(); } },
    { id: 'ds:remove', group: 'Design system', label: 'Remove design system', when: () => system !== null, run: () => setSystem(null) },
    { id: 'spec:build', group: 'Handoff', label: 'Spec sheet of pinned component', keys: 'X', run: () => handoff.buildSpec() },
    { id: 'spec:copy', group: 'Handoff', label: 'Copy spec sheet as Markdown', panelOnly: true, when: () => handoff.hasSpec, run: () => navigator.clipboard.writeText(handoff.specMd).then(() => flash('Copied spec')) },
    { id: 'edit:start', group: 'Handoff', label: 'Visual edit: tweak text, colour & spacing', keys: 'V', run: () => { showTab('inspect'); return mode === 'edit' ? undefined : startMode('edit'); } },
    { id: 'edit:diff', group: 'Handoff', label: 'Copy visual edits as CSS diff', panelOnly: true, when: () => handoff.editCount > 0, run: () => navigator.clipboard.writeText(handoff.editDiff()).then(() => flash('Copied diff')) },
    { id: 'edit:css', group: 'Handoff', label: 'Copy visual edits as CSS', panelOnly: true, when: () => handoff.editCount > 0, run: () => navigator.clipboard.writeText(handoff.editCss()).then(() => flash('Copied CSS')) },
    { id: 'edit:reset', group: 'Handoff', label: 'Reset all visual edits', when: () => handoff.editCount > 0, run: () => handoff.resetEdits() },
    { id: 'bp:open', group: 'Handoff', label: 'Breakpoint preview: mobile, tablet & desktop', keys: 'B', run: () => handoff.openBreakpoints() },
    { id: 'bp:close', group: 'Handoff', label: 'Close breakpoint preview', keys: 'Esc', when: () => handoff.bpOpen, run: () => handoff.closeBreakpoints() },
    { id: 'bp:copy', group: 'Handoff', label: 'Copy breakpoint changes as Markdown', panelOnly: true, when: () => handoff.bpReport !== null, run: () => navigator.clipboard.writeText(handoff.bpMarkdown()).then(() => flash('Copied breakpoints')) },
    { id: 'shot:element', group: 'Capture', label: 'Screenshot pinned element', keys: '⇧P', run: () => capture.screenshot('element') },
    { id: 'shot:page', group: 'Capture', label: 'Screenshot full page', run: () => capture.screenshot('page') },
    { id: 'shot:viewport', group: 'Capture', label: 'Screenshot visible area', run: () => capture.screenshot('viewport') },
    { id: 'board:add', group: 'Capture', label: 'Add pinned element to moodboard', keys: 'P', run: () => capture.addToBoard() },
    { id: 'board:export', group: 'Capture', label: 'Export moodboard (.zip)', when: () => capture.boardCount > 0, run: () => capture.exportBoard() },
    { id: 'board:clear', group: 'Capture', label: 'Clear moodboard', when: () => capture.boardCount > 0, run: () => capture.clearBoard() },
    { id: 'assets:find', group: 'Handoff', label: 'Find images, SVGs, icons & favicons', keys: '⇧A', run: () => handoff.findAssets() },
    { id: 'assets:download', group: 'Handoff', label: 'Download all assets (.zip)', run: () => { showTab('handoff'); return handoff.downloadAssets(); } },
    { id: 'fonts:licences', group: 'Stack', label: 'Font sources & licences', run: () => { showTab('stack'); scanned = true; return scan(); } },
    { id: 'fonts:copy', group: 'Stack', label: 'Copy font licences as Markdown', panelOnly: true, when: () => handoff.hasFonts, run: () => navigator.clipboard.writeText(handoff.fontsMarkdown()).then(() => flash('Copied font licences')) },
    { id: 'stack:show', group: 'Stack', label: 'Detect stack', keys: 'D', run: () => showTab('stack') },
    { id: 'stack:rescan', group: 'Stack', label: 'Rescan stack', keys: 'R', run: () => { showTab('stack'); scanned = true; return scan(); } },
    { id: 'copy:css', group: 'Copy', label: 'Copy CSS of last pick', keys: '⇧C', panelOnly: true, when: () => lastCode !== null, run: () => navigator.clipboard.writeText(lastCode!.css).then(() => flash('Copied CSS')) },
    { id: 'copy:tailwind', group: 'Copy', label: 'Copy Tailwind of last pick', panelOnly: true, when: () => lastCode !== null, run: () => navigator.clipboard.writeText(lastCode!.tailwind).then(() => flash('Copied Tailwind')) },
    { id: 'copy:svg', group: 'Copy', label: 'Copy SVG of last pick', panelOnly: true, when: () => !!lastCode?.svg, run: () => navigator.clipboard.writeText(lastCode!.svg!).then(() => flash('Copied SVG')) },
    { id: 'format:cycle', group: 'Copy', label: 'Next colour format', keys: 'F', run: cycleColorFormat },
    ...(Object.entries(COLOR_FORMATS) as [ColorFormat, string][]).map(([id, label]): PanelCommand => ({
      id: `format:color:${id}`, group: 'Copy', label: `Copy colours as ${label}`, when: () => fmt.color !== id, run: () => { setFormat({ ...fmt, color: id }); flash(`Colours copy as ${label}`); },
    })),
    ...(Object.entries(LENGTH_FORMATS) as [LengthFormat, string][]).map(([id, label]): PanelCommand => ({
      id: `format:length:${id}`, group: 'Copy', label: `Copy lengths as ${label}`, when: () => fmt.length !== id, run: () => { setFormat({ ...fmt, length: id }); flash(`Lengths copy as ${label}`); },
    })),
    ...(EyeDropper ? [{ id: 'eyedropper', group: 'Inspect', label: 'Eyedropper: pick any pixel', panelOnly: true, run: () => { showTab('inspect'); dropperBtn.click(); } } satisfies PanelCommand] : []),
    ...(Object.keys(TAB_LABEL) as Tab[]).map((t): PanelCommand => ({ id: `tab:${t}`, group: 'Go to', label: `${TAB_LABEL[t]} tab`, run: () => showTab(t) })),
    { id: 'panel:feedback', group: 'Help', label: 'Send feedback', panelOnly: true, run: () => $<HTMLAnchorElement>('#feedback').click() },
  );
  return out;
}
const palette = createPanelPalette(commands);
$<HTMLButtonElement>('#palette-open').addEventListener('click', () => palette.open());

// ---------- Init ----------
const PANEL_KEYS: Record<string, InspectMode> = { i: 'box', m: 'measure', t: 'type', c: 'color', l: 'layout', v: 'edit' };
const isPaletteKey = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';

// Feedback goes to the repo's issue tracker. Only version & browser are prefilled: never the page URL.
const REPO = 'https://github.com/sakshamteotia23/design-inspector';
function feedbackUrl(version: string): string {
  const browserName = import.meta.env.FIREFOX ? 'Firefox' : 'Chromium';
  const q = new URLSearchParams({ template: 'feedback.yml', version: `${version} (${browserName})` });
  return `${REPO}/issues/new?${q}`;
}

async function init() {
  const { version } = browser.runtime.getManifest();
  $('#version').textContent = `v${version}`;
  $<HTMLAnchorElement>('#feedback').href = feedbackUrl(version);

  setFormat(await loadCopyFormat().catch(() => fmt));
  gridPrefs = cleanGrid({ kind: 'columns', ...gridPrefs, ...(await loadGridPrefs().catch(() => null)) });
  showGrid(null);
  $('#palette-key').textContent = `${MOD}K`;
  system = await loadDesignSystem().catch(() => null);
  renderSystemBar();
  onDesignSystemChange((ds) => { system = ds; renderSystemBar(); });

  const shortcut = await getShortcut();
  $('#shortcut').textContent = shortcut || 'No shortcut';
  if (shortcut) hint = `press ${shortcut} or click the toolbar icon`;

  windowId = (await browser.windows.getCurrent()).id;
  browser.runtime.connect({ name: `panel:${windowId}` }); // lets the background clean up when the panel closes

  browser.runtime.onMessage.addListener((msg: Msg, sender, sendResponse) => {
    // Page messages reach every open panel: with panels open in several windows, only this window's panel acts.
    if (sender.tab?.windowId !== undefined && windowId !== undefined && sender.tab.windowId !== windowId) return;
    // Chromium has no native toggle: the shortcut re-sends "open", so an already-open panel closes itself.
    if (msg.type === 'panel:toggle' && msg.windowId === windowId && performance.now() - openedAt > 500) {
      void startMode(null).finally(() => window.close());
    } else if (msg.type === 'inspect:picked') {
      renderPick(msg.pick);
    } else if (msg.type === 'inspect:mode') {
      setMode(msg.mode); // changed from the page (I M T C keys or Esc)
    } else if (msg.type === 'grid:changed') {
      showGrid(msg.grid); // G or Esc on the page
    } else if (msg.type === 'palette:list') {
      sendResponse(palette.forPage()); // the on-page palette (⌘K while inspecting)
    } else if (msg.type === 'palette:run') {
      palette.run(msg.id);
    } else if (msg.type === 'spec:ready') {
      handoff.showSpec(msg.spec); // X on the page
    } else if (msg.type === 'edit:changed') {
      handoff.onEditState(msg.state, true);
    } else if (msg.type === 'breakpoints:report') {
      handoff.onBpReport(msg.report, msg.error);
    } else if (msg.type === 'page:board-add') {
      void capture.addToBoard(); // P on the page
    } else if (msg.type === 'page:shot') {
      void capture.screenshot('element'); // Shift+P on the page
    } else if (msg.type === 'breakpoints:closed') {
      handoff.onBpClosed();
    }
  });

  // Follow the user: on tab switch or page load the overlay is gone; rescan if the Stack tab was used.
  browser.tabs.onActivated.addListener((info) => {
    if (info.windowId !== windowId) return;
    setMode(null);
    handoff.onBpClosed();
    showGrid(null);
    if (scanned) void scan();
  });
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.status !== 'complete' || !tab.active || tab.windowId !== windowId) return;
    setMode(null);
    showGrid(null);
    if (scanned) void scan();
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.addEventListener('click', () => showTab(b.dataset.tab as Tab));
  for (const b of modeButtons) b.addEventListener('click', () => { showTab('inspect'); void startMode(b.dataset.mode as InspectMode); });
  rescanBtn.addEventListener('click', () => void scan());

  document.addEventListener('keydown', (e) => {
    if (isPaletteKey(e)) { e.preventDefault(); palette.toggle(); return; }
    if (palette.isOpen) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea')) return; // typing a token name or pasting tokens
    if (e.shiftKey) {
      if (e.key.toLowerCase() === 'c' && lastCode) void navigator.clipboard.writeText(lastCode.css);
      if (e.key.toLowerCase() === 'a') void handoff.findAssets();
      if (e.key.toLowerCase() === 'p') void capture.screenshot('element');
      return;
    }
    const k = e.key.toLowerCase();
    const next = PANEL_KEYS[k];
    if (next) { showTab('inspect'); void startMode(next); }
    else if (k === 's') { showTab('summary'); void summariseAndAudit(); }
    else if (k === 'a') { showTab('summary'); void summariseAndAudit(true); }
    else if (k === 'd') showTab('stack');
    else if (k === 'e') { showTab('tokens'); void extract(); }
    else if (k === 'r' && !$('#tab-stack').hidden) void scan();
    else if (k === 'f') cycleColorFormat();
    else if (k === 'g') void cycleGrid();
    else if (k === 'x') void handoff.buildSpec();
    else if (k === 'b') void toggleBreakpoints();
    else if (k === 'h') showTab('handoff');
    else if (k === 'p') void capture.addToBoard();
    else if (e.key === 'Escape' && handoff.bpOpen) void handoff.closeBreakpoints();
    else if (e.key === 'Escape' && mode) void startMode(null);
    else if (e.key === 'Escape' && grid) void setGrid(null);
  });

  showTab('inspect');
  setMode(null);
}

void init();
