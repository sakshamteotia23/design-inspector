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
type Tab = 'inspect' | 'tokens' | 'summary' | 'stack';
let scanned = false;

function showTab(tab: Tab) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#tab-inspect').hidden = tab !== 'inspect';
  $('#tab-tokens').hidden = tab !== 'tokens';
  $('#tab-summary').hidden = tab !== 'summary';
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
};
let mode: InspectMode | null = null;

function setMode(next: InspectMode | null, note?: string) {
  mode = next;
  for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === next));
  inspStatus.dataset.state = note ? 'error' : next ? 'on' : '';
  inspStatus.textContent = note ?? (next ? `${MODE_HINT[next]} · Esc exits` : 'Pick a tool: I box · M measure · T type · C colour · L layout');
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

function renderLayout(l: LayoutInfo): Node[] {
  const rows: Row[] = [['Display', [l.display]]];
  if (l.kind === 'flex') rows.push(['Direction', [l.flexDirection]], ['Wrap', [l.flexWrap]], ['Justify', [l.justifyContent]], ['Align', [l.alignItems]]);
  if (l.kind === 'grid') rows.push(['Columns', [copyable(l.gridTemplateColumns)]], ['Rows', [copyable(l.gridTemplateRows)]], ['Justify', [l.justifyContent]], ['Align', [l.alignItems]]);
  rows.push(['Gap', [copyable(l.gap)]], ['Items', [`${l.children}`]]);
  return [el('p', { className: 'sample mono', textContent: l.label }), table(rows)];
}

let lastCode: Code | null = null;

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
    : renderColor(p.info);
  lastCode = 'code' in p ? p.code : null;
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

async function highlightOnPage(item: AuditItem | null) {
  if (windowId === undefined) return;
  const res = await browser.runtime.sendMessage({ type: 'audit:highlight', windowId, query: item?.query ?? null } satisfies Msg).catch(() => null);
  if (item) sumStatus.textContent = res?.ok ? `${res.count} element${res.count === 1 ? '' : 's'} highlighted · Esc on the page clears` : "Can't highlight on this tab.";
}

function countRows(rows: [string, number][], visual?: (v: string) => Node) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return rows.map(([v, n]) => {
    const bar = el('span', { className: 'bar' });
    bar.style.width = `${Math.max(2, (n / max) * 100)}%`;
    return el('div', { className: 'srow' },
      el('span', { className: 'name', title: v }, ...(visual ? [visual(v), ' '] : []), v),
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
  const s = summarise(res.raw);
  const a = audit(res.raw);
  sumStatus.dataset.state = 'ok';
  sumStatus.textContent = `${new URL(res.raw.url).host} · ${res.raw.elements} elements · ${a.items.length} issue${a.items.length === 1 ? '' : 's'}`;

  const issues = a.items.length
    ? a.items.map((it) => {
        const b = el('button', { type: 'button', className: 'issue', title: 'Highlight on the page' },
          el('strong', { textContent: it.title }), el('span', { className: 'count', textContent: `${it.count}×` }),
          el('span', { className: 'detail', textContent: it.detail }));
        b.dataset.kind = it.kind;
        b.addEventListener('click', () => void highlightOnPage(it));
        return b;
      })
    : [el('p', { className: 'ok', textContent: `No issues: spacing sits on a ${a.base}px scale, colours are distinct & text passes AA.` })];

  const auditGroup = group('Audit', `${a.items.length} · ${a.base}px scale · click to highlight`, issues);
  auditGroup.id = 'audit';
  sumResults.replaceChildren(
    auditGroup,
    group('Fonts', `${s.fonts.length}`, countRows(s.fonts)),
    group('Font sizes', `${s.sizes.length}`, countRows(s.sizes)),
    group('Weights', `${s.weights.length}`, countRows(s.weights)),
    group('Colours', `${s.colors.length}`, countRows(s.colors, (v) => swatch(v))),
    group('Spacing', `${s.spacing.length}`, countRows(s.spacing)),
  );
  if (scrollToAudit) auditGroup.scrollIntoView({ block: 'start' });
}

$<HTMLButtonElement>('#summarise').addEventListener('click', () => void summariseAndAudit());

// ---------- Init ----------
const PANEL_KEYS: Record<string, InspectMode> = { i: 'box', m: 'measure', t: 'type', c: 'color', l: 'layout' };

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
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea')) return; // typing a token name
    if (e.shiftKey) {
      if (e.key.toLowerCase() === 'c' && lastCode) void navigator.clipboard.writeText(lastCode.css);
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
    else if (e.key === 'Escape' && mode) void startMode(null);
  });

  showTab('inspect');
  setMode(null);
}

void init();
