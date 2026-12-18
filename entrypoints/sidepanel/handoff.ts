// Side panel: spec sheet export, visual edit form, breakpoint preview, asset grabber & font licences.
import type { EditState, Msg } from '@/utils/messages';
import type { RawSpec } from '@/core/spec';
import { specFileName, specMarkdown } from '@/core/spec';
import type { DesignSystem } from '@/core/design-system';
import { editCss, editDiff, type EditProp } from '@/core/edit';
import { breakpointsMarkdown, scaleDiff, type BpReport } from '@/core/breakpoints';
import type { Asset, AssetKind } from '@/utils/assets';
import { zip, type ZipEntry } from '@/core/zip';
import { cleanSvg } from '@/core/svg';
import { fontLicences, type FontEnv, type FontLicence, type RawFont } from '@/core/font-licence';
import { parseColor, toHex } from '@/core/color';

export interface HandoffContext {
  windowId(): number | undefined;
  system(): DesignSystem | null;
  /** "press ⌥⇧D or click the toolbar icon" */
  hint(): string;
  showTab(tab: 'handoff' | 'inspect'): void;
  startEdit(): Promise<unknown>;
  startBox(note: string): Promise<unknown>;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function setStatus(p: HTMLElement, text: string, state: 'ok' | 'error' | 'busy' | '') {
  p.textContent = text;
  p.dataset.state = state;
}
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function copyButton(label: string, text: () => string) {
  const b = el('button', { type: 'button', textContent: label });
  b.addEventListener('click', () => void navigator.clipboard.writeText(text()).then(() => {
    b.textContent = 'Copied';
    setTimeout(() => (b.textContent = label), 900);
  }));
  return b;
}
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

export function createHandoff(ctx: HandoffContext) {
  async function tab<T>(msg: Msg): Promise<T | null> {
    const windowId = ctx.windowId();
    if (windowId === undefined) return null;
    return (await browser.runtime.sendMessage({ type: 'tab:send', windowId, msg } satisfies Msg).catch(() => null)) as T | null;
  }
  const cantRead = () => `Can't read this tab. Open a web page, then ${ctx.hint()}.`;

  // ---------- Spec sheet ----------
  const specStatus = $<HTMLParagraphElement>('#spec-status');
  const specOut = $<HTMLElement>('#spec-results');
  let spec: RawSpec | null = null;
  let specMd = '';

  function showSpec(raw: RawSpec) {
    spec = raw;
    specMd = specMarkdown(raw, { system: ctx.system() });
    ctx.showTab('handoff');
    setStatus(specStatus, `${raw.name} · ${raw.states.length} state${raw.states.length === 1 ? '' : 's'} · ${raw.vars.length} token${raw.vars.length === 1 ? '' : 's'}`, 'ok');
    specOut.replaceChildren(
      el('div', { className: 'codebar' },
        copyButton('Copy Markdown', () => specMd),
        Object.assign(el('button', { type: 'button', textContent: 'Download .md' }), { onclick: () => download(specFileName(raw), specMd, 'text/markdown') })),
      el('pre', { className: 'code spec', textContent: specMd }),
    );
    $<HTMLDetailsElement>('#hand-spec').open = true;
  }

  async function buildSpec() {
    ctx.showTab('handoff');
    setStatus(specStatus, 'Reading the component…', 'busy');
    const raw = await tab<RawSpec | null | { ok: false }>({ type: 'content:spec' });
    if (raw && 'selector' in raw) return showSpec(raw);
    if (raw === null && ctx.windowId() !== undefined) {
      // Nothing picked yet: start the box tool so the next click picks the component.
      await ctx.startBox('Click the component to spec, then press X');
      setStatus(specStatus, 'Click a component on the page, then press X (on the page or here).', '');
      return;
    }
    setStatus(specStatus, cantRead(), 'error');
  }

  // ---------- Visual edit ----------
  let edits: EditState | null = null;
  const GROUPS: [string, EditProp[]][] = [
    ['Colour', ['color', 'background-color', 'border-color']],
    ['Type', ['font-size', 'font-weight', 'line-height', 'letter-spacing']],
    ['Padding', ['padding-top', 'padding-right', 'padding-bottom', 'padding-left']],
    ['Margin', ['margin-top', 'margin-right', 'margin-bottom', 'margin-left']],
    ['Other', ['gap', 'border-radius', 'opacity']],
  ];
  const SHORT: Partial<Record<EditProp, string>> = {
    color: 'Text', 'background-color': 'Background', 'border-color': 'Border',
    'font-size': 'Size', 'font-weight': 'Weight', 'line-height': 'Line height', 'letter-spacing': 'Letter spacing',
    'padding-top': 'T', 'padding-right': 'R', 'padding-bottom': 'B', 'padding-left': 'L',
    'margin-top': 'T', 'margin-right': 'R', 'margin-bottom': 'B', 'margin-left': 'L',
    gap: 'Gap', 'border-radius': 'Radius', opacity: 'Opacity',
  };
  let diffPre: HTMLPreElement | null = null;
  let editCount: HTMLElement | null = null;

  type EditOp = { op: 'state' | 'reset' | 'reset-all' } | { op: 'set'; prop: EditProp; value: string } | { op: 'text'; text: string };
  async function sendEdit(op: EditOp) {
    const st = await tab<EditState>({ type: 'content:edit', ...op } as Msg);
    if (st && 'records' in st) onEditState(st, false);
    return st;
  }

  /** Arrow keys nudge numbers like devtools & Figma: 1, Shift 10, Alt 0.1. */
  function nudge(input: HTMLInputElement, e: KeyboardEvent) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const m = /^(-?[\d.]+)([a-z%]*)$/.exec(input.value.trim());
    if (!m) return;
    e.preventDefault();
    const step = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    const n = Math.round((parseFloat(m[1]!) + step) * 100) / 100;
    input.value = `${n}${m[2]}`;
    input.dispatchEvent(new Event('input'));
  }

  function field(prop: EditProp, value: string) {
    const input: HTMLInputElement = Object.assign(document.createElement('input'), { type: 'text', value, spellcheck: false });
    input.setAttribute('aria-label', prop);
    input.dataset.prop = prop;
    input.addEventListener('keydown', (e) => nudge(input, e));
    input.addEventListener('input', () => void sendEdit({ op: 'set', prop, value: input.value }));
    const wrap = el('label', { className: 'efield' }, el('span', { textContent: SHORT[prop] ?? prop }));
    if (/color/.test(prop)) {
      const c = parseColor(value);
      const pick: HTMLInputElement = Object.assign(document.createElement('input'), { type: 'color', value: c ? toHex({ ...c, a: 1 }).slice(0, 7) : '#000000' });
      pick.setAttribute('aria-label', `${prop} picker`);
      pick.addEventListener('input', () => { input.value = pick.value; input.dispatchEvent(new Event('input')); });
      wrap.append(pick);
    }
    wrap.append(input);
    return wrap;
  }

  function renderEdit(st: EditState): Node[] {
    edits = st;
    const f = st.fields;
    if (!f) return [el('p', { className: 'empty', textContent: 'Click an element on the page to edit it.' })];
    const rows: Node[] = [el('p', { className: 'sample mono', textContent: f.selector })];
    if (f.text !== null) {
      const ta: HTMLTextAreaElement = Object.assign(document.createElement('textarea'), { rows: 2, value: f.text, spellcheck: true });
      ta.setAttribute('aria-label', 'Text');
      ta.addEventListener('input', () => void sendEdit({ op: 'text', text: ta.value }));
      rows.push(el('label', { className: 'efield wide' }, el('span', { textContent: 'Text' }), ta));
    }
    for (const [title, props] of GROUPS) {
      rows.push(el('fieldset', { className: `egroup ${props.length === 4 && title !== 'Type' ? 'sides' : ''}` },
        el('legend', { textContent: title }), ...props.map((p) => field(p, f.values[p]))));
    }
    diffPre = el('pre', { className: 'code', textContent: editDiff(st.records) || '/* No edits yet */' });
    editCount = el('span', { className: 'meta' });
    const resetOne = el('button', { type: 'button', textContent: 'Reset element' });
    resetOne.addEventListener('click', async () => { const s = await sendEdit({ op: 'reset' }); if (s) onEditState(s, true); });
    const resetAll = el('button', { type: 'button', textContent: 'Reset all' });
    resetAll.addEventListener('click', async () => { const s = await sendEdit({ op: 'reset-all' }); if (s) onEditState(s, true); });
    rows.push(
      el('div', { className: 'codebar' }, copyButton('Copy diff', () => editDiff(edits?.records ?? [])), copyButton('Copy CSS', () => editCss(edits?.records ?? [])), resetOne, resetAll, editCount),
      diffPre,
    );
    updateDiff(st);
    return rows;
  }

  function updateDiff(st: EditState) {
    if (diffPre) diffPre.textContent = editDiff(st.records) || '/* No edits yet: change a value above. ↑↓ nudge numbers (⇧ ×10) */';
    if (editCount) editCount.textContent = `${st.count} element${st.count === 1 ? '' : 's'} edited`;
  }

  /** New state from the page: refresh the diff; re-render the form only when asked (keeps focus while typing). */
  let rerender: ((st: EditState) => void) | null = null;
  function onEditState(st: EditState, full: boolean) {
    edits = st;
    if (full && rerender) rerender(st);
    else updateDiff(st);
  }

  // ---------- Breakpoints ----------
  const bpStatus = $<HTMLParagraphElement>('#bp-status');
  const bpOut = $<HTMLElement>('#bp-results');
  const bpWidths = $<HTMLInputElement>('#bp-widths');
  let bpOpen = false;
  let bpReport: BpReport | null = null;
  let bpUrl = '';

  const widths = () => {
    const w = bpWidths.value.split(/[\s,]+/).map(Number).filter((n) => n >= 200 && n <= 3840).slice(0, 4);
    return w.length >= 2 ? w : [375, 768, 1440];
  };

  async function openBreakpoints() {
    ctx.showTab('handoff');
    $<HTMLDetailsElement>('#hand-bp').open = true;
    setStatus(bpStatus, `Loading the page at ${widths().join(', ')} px…`, 'busy');
    const res = await tab<{ ok: boolean }>({ type: 'content:breakpoints', widths: widths() });
    if (!res?.ok) return setStatus(bpStatus, cantRead(), 'error');
    bpOpen = true;
    bpUrl = (await tab<{ url: string }>({ type: 'content:ping' }))?.url ?? '';
  }
  async function closeBreakpoints() {
    await tab({ type: 'content:breakpoints', widths: null });
    bpOpen = false;
  }

  function onBpReport(report: BpReport | null, error?: string, url?: string) {
    if (!report) { setStatus(bpStatus, error ?? 'No report.', 'error'); return; }
    bpReport = report;
    bpUrl = url ?? bpUrl;
    setStatus(bpStatus, `${report.changes.length} changes · ${report.compared} elements compared · Esc on the page closes the preview`, 'ok');
    const fs = scaleDiff(report, 'fontSizes');
    const sp = scaleDiff(report, 'spacing');
    const scale = el('table', { className: 'props bp' },
      el('tr', {}, el('th', {}), ...report.widths.map((w) => el('th', { scope: 'col', textContent: `${w}px` }))),
      el('tr', {}, el('th', { scope: 'row', textContent: 'Font sizes' }), ...report.scales.map((s, i) => el('td', {}, ...chips(s.fontSizes.map(([v]) => v), fs[i]!.only)))),
      el('tr', {}, el('th', { scope: 'row', textContent: 'Spacing' }), ...report.scales.map((s, i) => el('td', {}, ...chips(s.spacing.map(([v]) => v), sp[i]!.only)))),
    );
    const list = report.changes.length
      ? el('table', { className: 'props bp' },
          el('tr', {}, el('th', { textContent: 'Changes' }), ...report.widths.map((w) => el('th', { scope: 'col', textContent: `${w}` }))),
          ...report.changes.map((c) => el('tr', { title: c.examples.join(', ') },
            el('th', { scope: 'row' }, c.kind, el('span', { className: 'meta', textContent: ` ${c.count}× · ${c.examples[0] ?? ''}` })),
            ...c.values.map((v) => el('td', { className: 'mono', textContent: v })))))
      : el('p', { className: 'ok', textContent: 'Nothing changes between these widths.' });
    bpOut.replaceChildren(
      el('div', { className: 'codebar' }, copyButton('Copy as Markdown', () => breakpointsMarkdown(bpReport!, bpUrl))),
      el('p', { className: 'muted', textContent: 'Highlighted values are only used at that width.' }),
      scale, list);
  }
  function chips(values: string[], only: string[]): Node[] {
    return values.map((v) => { const s = el('span', { className: `chip${only.includes(v) ? ' only' : ''}`, textContent: v }); return s; });
  }

  // ---------- Assets ----------
  const assetStatus = $<HTMLParagraphElement>('#asset-status');
  const assetOut = $<HTMLElement>('#asset-results');
  const dlBtn = $<HTMLButtonElement>('#asset-download');
  let assets: Asset[] = [];
  let assetHost = '';
  const KIND_LABEL: Record<AssetKind, string> = { icon: 'Favicons & touch icons', svg: 'SVG & icons', image: 'Images', background: 'CSS backgrounds' };
  const FOLDER: Record<AssetKind, string> = { icon: 'favicons', svg: 'svg', image: 'images', background: 'backgrounds' };

  async function findAssets() {
    ctx.showTab('handoff');
    $<HTMLDetailsElement>('#hand-assets').open = true;
    setStatus(assetStatus, 'Finding assets…', 'busy');
    const list = await tab<Asset[]>({ type: 'content:assets' });
    if (!Array.isArray(list)) { dlBtn.hidden = true; return setStatus(assetStatus, cantRead(), 'error'); }
    assets = list;
    const st = await tab<{ url: string }>({ type: 'content:ping' });
    assetHost = st?.url ? hostOf(st.url) : 'page';
    const count = (k: AssetKind) => list.filter((a) => a.kind === k).length;
    setStatus(assetStatus, `${list.length} assets · ${count('image')} images · ${count('svg')} SVG · ${count('icon')} favicons · ${count('background')} backgrounds`, 'ok');
    dlBtn.hidden = list.length === 0;
    assetOut.replaceChildren(...(Object.keys(KIND_LABEL) as AssetKind[]).filter((k) => count(k)).map((k) => {
      const items = list.filter((a) => a.kind === k).map((a) => {
        const thumb = el('img', { alt: '', loading: 'lazy', decoding: 'async' });
        thumb.src = a.inline ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(a.inline)}` : a.url;
        const size = a.width && a.height ? `${a.width}×${a.height}` : '';
        const tile = el(a.url ? 'a' : 'span', { className: 'asset', title: `${a.name}${size ? ` · ${size}` : ''}` }, thumb, el('span', { className: 'aname', textContent: a.name }));
        if (tile instanceof HTMLAnchorElement) { tile.href = a.url; tile.target = '_blank'; tile.rel = 'noopener'; }
        return tile;
      });
      return el('details', { className: 'group', open: k !== 'background' }, el('summary', {}, KIND_LABEL[k], ' ', el('span', { className: 'meta', textContent: String(items.length) })), el('div', { className: 'assets' }, ...items));
    }));
  }

  const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };

  async function fetchAsset(a: Asset): Promise<{ data: Uint8Array; type: string } | string> {
    if (a.inline) return { data: new TextEncoder().encode(a.inline), type: 'image/svg+xml' };
    try {
      // The panel can read the page's own origin (activeTab) & CORS-open hosts.
      const res = await fetch(a.url, { credentials: 'include' });
      if (res.ok) return { data: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '' };
    } catch { /* fall back to the page */ }
    const r = await tab<{ ok: true; type: string; b64: string } | { ok: false; error: string }>({ type: 'content:fetch', url: a.url });
    if (r?.ok) {
      const bin = atob(r.b64);
      const data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      return { data, type: r.type };
    }
    return r && !r.ok ? r.error : 'blocked by the browser (cross-origin)';
  }

  async function downloadAssets() {
    if (!assets.length) await findAssets();
    if (!assets.length) return;
    dlBtn.disabled = true;
    const entries: ZipEntry[] = [];
    const names = new Set<string>();
    const failed: string[] = [];
    const lines: string[] = [];
    let done = 0;
    const queue = [...assets];
    const worker = async () => {
      for (let a = queue.shift(); a; a = queue.shift()) {
        const got = await fetchAsset(a);
        done++;
        setStatus(assetStatus, `Downloading ${done} of ${assets.length}…`, 'busy');
        if (typeof got === 'string') { failed.push(`${a.url}  (${got})`); continue; }
        let { data } = got;
        const type = got.type.split(';')[0]!.trim();
        let name = a.name;
        if (!/\.\w{2,5}$/.test(name)) name += `.${EXT[type] ?? 'bin'}`;
        if (type === 'image/svg+xml' || name.endsWith('.svg')) data = new TextEncoder().encode(cleanSvg(new TextDecoder().decode(data)));
        let path = `${FOLDER[a.kind]}/${name}`;
        for (let i = 2; names.has(path); i++) path = `${FOLDER[a.kind]}/${name.replace(/(\.\w+)?$/, `-${i}$1`)}`;
        names.add(path);
        entries.push({ name: path, data });
        lines.push(`${path}\t${a.url || '(inline SVG)'}`);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const manifest = [`Assets from ${assetHost} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`, '', ...lines.sort(),
      ...(failed.length ? ['', `Not downloaded (${failed.length}): the browser blocks reading these cross-origin files without extra permissions. Open them directly:`, ...failed] : [])].join('\n');
    entries.push({ name: 'assets.txt', data: new TextEncoder().encode(manifest + '\n') });
    const bytes = zip(entries);
    download(`assets-${assetHost.replace(/[^\w.-]+/g, '-')}.zip`, bytes as BlobPart, 'application/zip');
    setStatus(assetStatus, `Saved ${entries.length - 1} of ${assets.length} assets${failed.length ? ` · ${failed.length} blocked cross-origin (listed in assets.txt)` : ''}`, failed.length ? '' : 'ok');
    dlBtn.disabled = false;
  }

  // ---------- Fonts & licences (Stack tab) ----------
  const fontsOut = $<HTMLElement>('#fonts');
  let fonts: FontLicence[] = [];

  async function scanFonts() {
    const res = await tab<{ fonts: RawFont[]; env: FontEnv }>({ type: 'content:fonts' });
    if (!res || !('fonts' in res)) { fontsOut.replaceChildren(); return; }
    fonts = fontLicences(res.fonts, res.env);
    fontsOut.replaceChildren(el('section', {},
      el('h2', { textContent: 'Fonts & licences' }),
      fonts.length ? el('ul', {}, ...fonts.map(fontRow)) : el('p', { className: 'empty', textContent: 'No text found.' }),
      el('p', { className: 'muted', textContent: 'Licences come from the font host or the Google Fonts licence list. "Unknown" means the page doesn\'t reveal it: check the font files or ask the site owner.' }),
    ));
  }

  function fontRow(f: FontLicence) {
    const lic = f.licenceUrl
      ? el('a', { href: f.licenceUrl, target: '_blank', rel: 'noopener', textContent: f.licence })
      : el('span', { textContent: f.licence });
    const badge = el('span', { className: 'lic', title: f.licence }, lic);
    badge.dataset.known = String(f.licence !== 'Unknown');
    return el('li', { className: 'item font' },
      el('details', {},
        el('summary', {},
          el('span', { className: 'name', textContent: f.family }),
          el('span', { className: 'src', textContent: `${f.source}${f.uses ? ` · ${f.uses}×` : ' · not in text'}` }),
        ),
        el('ul', { className: 'evidence' }, ...f.evidence.map((e) => el('li', { textContent: e })), ...(f.host ? [el('li', { textContent: `Host: ${f.host}` })] : [])),
      ),
      el('p', { className: 'why' }, badge, ...(f.note ? [' ', el('span', { textContent: f.note })] : [])),
    );
  }

  function fontsMarkdown(): string {
    return ['| Font | Source | Licence | Note |', '| --- | --- | --- | --- |', ...fonts.map((f) => `| ${f.family} | ${f.source}${f.host ? ` (${f.host})` : ''} | ${f.licence} | ${f.note ?? ''} |`)].join('\n') + '\n';
  }

  return {
    buildSpec, showSpec, get hasSpec() { return spec !== null; }, get specMd() { return specMd; },
    renderEdit, setRerender: (fn: (st: EditState) => void) => { rerender = fn; },
    onEditState, get editCount() { return edits?.count ?? 0; },
    editDiff: () => editDiff(edits?.records ?? []), editCss: () => editCss(edits?.records ?? []),
    resetEdits: () => sendEdit({ op: 'reset-all' }).then((s) => { if (s) onEditState(s, true); }),
    openBreakpoints, closeBreakpoints, onBpReport, onBpClosed: () => { bpOpen = false; }, get bpOpen() { return bpOpen; },
    get bpReport() { return bpReport; }, bpMarkdown: () => (bpReport ? breakpointsMarkdown(bpReport, bpUrl) : ''),
    setBpUrl: (u: string) => { bpUrl = u; },
    findAssets, downloadAssets, get hasAssets() { return assets.length > 0; },
    scanFonts, fontsMarkdown, get hasFonts() { return fonts.length > 0; },
  };
}

