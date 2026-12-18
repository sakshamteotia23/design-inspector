// Side panel: screenshots (element, full page, visible area; 1x–3x; transparent) & the moodboard.
// The panel captures the visible tab (activeTab); the content script scrolls & sets mattes between captures.
import type { BoardInfo, Msg, ShotKind } from '@/utils/messages';
import type { ShotBegin } from '@/utils/shot';
import { MAX_SIDE, matte, planSteps, scalesFor } from '@/core/shot';
import { boardHtml, boardMarkdown, type BoardItem } from '@/core/board';
import { zip, type ZipEntry } from '@/core/zip';
import { loadBoard, saveBoard } from '@/utils/settings';

export interface CaptureContext {
  windowId(): number | undefined;
  hint(): string;
  showTab(tab: 'handoff'): void;
  startBox(note: string): Promise<unknown>;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CAPTURE_GAP = 550; // Chrome allows 2 captureVisibleTab calls per second
const BOARD_MAX_W = 640;

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const toBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Image too large to encode'))), type, q));
const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Capture failed')); i.src = src; });
const host = (u: string) => { try { return new URL(u).host; } catch { return 'page'; } };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'shot';

export function createCapture(ctx: CaptureContext) {
  async function tab<T>(msg: Msg): Promise<T | null> {
    const windowId = ctx.windowId();
    if (windowId === undefined) return null;
    return (await browser.runtime.sendMessage({ type: 'tab:send', windowId, msg } satisfies Msg).catch(() => null)) as T | null;
  }

  let lastCapture = 0;
  async function grab(): Promise<HTMLImageElement> {
    const wait = lastCapture + CAPTURE_GAP - performance.now();
    if (wait > 0) await sleep(wait);
    lastCapture = performance.now();
    const url = await browser.tabs.captureVisibleTab(ctx.windowId()!, { format: 'png' });
    return loadImage(url);
  }

  /** Captures a region of the page into a canvas at `scale` (output px per CSS px). */
  async function capture(kind: ShotKind, scale: number, transparent: boolean, progress: (t: string) => void): Promise<HTMLCanvasElement> {
    const b = await tab<ShotBegin | { ok: false; error: string }>({ type: 'content:shot', op: 'begin', kind });
    if (!b) throw new Error(`Can't read this tab. Open a web page, then ${ctx.hint()}.`);
    if (!b.ok) throw new Error(b.error);
    try {
      const region = { ...b.region };
      // Keep inside the page horizontally & within canvas limits.
      region.width = Math.max(1, Math.min(region.width, b.viewW - Math.max(0, region.x)));
      region.height = Math.max(1, Math.min(region.height, Math.floor(MAX_SIDE / scale)));
      const canvas = el('canvas');
      canvas.width = Math.round(region.width * scale);
      canvas.height = Math.round(region.height * scale);
      const g = canvas.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      const steps = kind === 'viewport' ? [{ scrollY: region.y, from: region.y, to: region.y + region.height }] : planSteps(region, b.viewH, b.maxScroll);
      for (const [i, step] of steps.entries()) {
        progress(steps.length > 1 ? `Capturing ${i + 1} of ${steps.length}…` : 'Capturing…');
        const at = kind === 'viewport' ? { scrollY: step.scrollY } : await tab<{ scrollY: number }>({ type: 'content:shot', op: 'scroll', y: step.scrollY, index: i, kind });
        const scrollY = at?.scrollY ?? step.scrollY;
        const viewX = kind === 'viewport' ? 0 : region.x;
        const crop = (img: HTMLImageElement) => {
          const k = img.width / b.viewW; // device px per CSS px in the capture
          // Whole device pixels, clamped to the capture: fractional or out-of-image rows would blend or come out empty.
          const sx = Math.max(0, Math.round(viewX * k));
          const sy = Math.max(0, Math.round((step.from - scrollY) * k));
          return { sx, sy, sw: Math.max(1, Math.min(Math.round(region.width * k), img.width - sx)), sh: Math.max(1, Math.min(Math.round((step.to - step.from) * k), img.height - sy)) };
        };
        const dy = Math.round((step.from - region.y) * scale);
        const dh = Math.round((step.to - step.from) * scale);
        if (!transparent) {
          const img = await grab();
          const c = crop(img);
          g.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, dy, canvas.width, dh);
          continue;
        }
        await tab({ type: 'content:shot', op: 'matte', color: 'white' });
        const white = await grab();
        await tab({ type: 'content:shot', op: 'matte', color: 'black' });
        const black = await grab();
        await tab({ type: 'content:shot', op: 'matte', color: null });
        const c = crop(white);
        const w = Math.max(1, Math.round(c.sw));
        const h = Math.max(1, Math.round(c.sh));
        const read = (img: HTMLImageElement) => {
          const t = el('canvas'); t.width = w; t.height = h;
          const tg = t.getContext('2d', { willReadFrequently: true })!;
          tg.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, w, h);
          return tg.getImageData(0, 0, w, h).data;
        };
        const out = el('canvas'); out.width = w; out.height = h;
        out.getContext('2d')!.putImageData(new ImageData(matte(read(white), read(black)) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
        g.drawImage(out, 0, 0, w, h, 0, dy, canvas.width, dh);
      }
      return canvas;
    } finally {
      await tab({ type: 'content:shot', op: 'end' });
    }
  }

  // ---------- Screenshot UI ----------
  const shotStatus = $<HTMLParagraphElement>('#shot-status');
  const shotOut = $<HTMLElement>('#shot-results');
  const scaleSel = $<HTMLSelectElement>('#shot-scale');
  const transparentBox = $<HTMLInputElement>('#shot-transparent');
  const setStatus = (t: string, state: 'ok' | 'error' | 'busy' | '') => { shotStatus.textContent = t; shotStatus.dataset.state = state; };
  let last: { canvas: HTMLCanvasElement; name: string } | null = null;

  function fillScales() {
    const scales = scalesFor(devicePixelRatio);
    const prev = scaleSel.value;
    scaleSel.replaceChildren(...scales.map((s) => el('option', { value: String(s), textContent: `${s}x` })));
    scaleSel.value = scales.includes(Number(prev)) ? prev : String(scales[scales.length - 1]);
    scaleSel.title = scales.length < 3 ? `Up to ${scales[scales.length - 1]}x on this screen: captures can't exceed its pixel density` : '';
  }
  fillScales();
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', fillScales);

  async function screenshot(kind: ShotKind) {
    ctx.showTab('handoff');
    $<HTMLDetailsElement>('#hand-shot').open = true;
    const transparent = kind === 'element' && transparentBox.checked;
    try {
      const info = kind === 'element' ? await tab<BoardInfo | null>({ type: 'content:board-info' }) : null;
      if (kind === 'element' && !info) {
        await ctx.startBox('Click the element to capture, then press ⇧P');
        return setStatus('Pin an element on the page (I, then click), then press ⇧P.', '');
      }
      const canvas = await capture(kind, Number(scaleSel.value) || 1, transparent, (t) => setStatus(t, 'busy'));
      const page = host((await tab<{ url: string }>({ type: 'content:ping' }))?.url ?? '');
      last = { canvas, name: `${slug(page)}-${kind === 'element' ? slug(info!.label) : kind}-${scaleSel.value}x.png` };
      const preview = el('img', { alt: 'Screenshot preview', className: 'shot' });
      preview.src = canvas.toDataURL('image/png');
      const copy = el('button', { type: 'button', textContent: 'Copy image' });
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(canvas) })]);
          copy.textContent = 'Copied';
        } catch { copy.textContent = 'Copy blocked: use Download'; }
        setTimeout(() => (copy.textContent = 'Copy image'), 1200);
      });
      const dl = el('button', { type: 'button', textContent: 'Download PNG' });
      dl.addEventListener('click', () => void toBlob(canvas).then((b) => download(last!.name, b)));
      shotOut.replaceChildren(el('div', { className: 'codebar' }, copy, dl), preview);
      setStatus(`${canvas.width} × ${canvas.height} px${transparent ? ' · transparent' : ''}`, 'ok');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  // ---------- Moodboard ----------
  const boardStatus = $<HTMLParagraphElement>('#board-status');
  const boardOut = $<HTMLElement>('#board-results');
  let board: BoardItem[] = [];
  const setBoardStatus = (t: string, state: 'ok' | 'error' | 'busy' | '') => { boardStatus.textContent = t; boardStatus.dataset.state = state; };

  function renderBoard() {
    $<HTMLButtonElement>('#board-export').hidden = $<HTMLButtonElement>('#board-clear').hidden = board.length === 0;
    if (!board.length) {
      setBoardStatus('Pin elements from any page (P while inspecting) to collect them here.', '');
      boardOut.replaceChildren();
      return;
    }
    setBoardStatus(`${board.length} item${board.length === 1 ? '' : 's'} from ${new Set(board.map((i) => host(i.url))).size} site(s)`, 'ok');
    boardOut.replaceChildren(el('div', { className: 'board' }, ...board.map((it) => {
      const img = el('img', { alt: it.label, loading: 'lazy' });
      img.src = it.image;
      const note: HTMLInputElement = Object.assign(document.createElement('input'), { type: 'text', value: it.note, placeholder: 'Note', spellcheck: true });
      note.setAttribute('aria-label', `Note for ${it.label}`);
      note.addEventListener('change', () => { it.note = note.value; void saveBoard(board); });
      const x = el('button', { type: 'button', className: 'dismiss', textContent: '×', title: 'Remove' });
      x.setAttribute('aria-label', `Remove ${it.label}`);
      x.addEventListener('click', () => { board = board.filter((b) => b.id !== it.id); void saveBoard(board).then(renderBoard); });
      const sw = el('span', { className: 'sw' }, ...it.colors.slice(0, 6).map((c) => { const s = el('i', { title: c }); s.style.background = c; return s; }));
      const link = el('a', { href: it.url, target: '_blank', rel: 'noopener', textContent: host(it.url) });
      return el('figure', {}, img, el('figcaption', {}, el('strong', { textContent: it.label }), link, sw, note), x);
    })));
  }

  async function addToBoard() {
    ctx.showTab('handoff');
    $<HTMLDetailsElement>('#hand-board').open = true;
    const info = await tab<BoardInfo | null>({ type: 'content:board-info' });
    if (!info) {
      if (ctx.windowId() !== undefined) await ctx.startBox('Click the element to collect, then press P');
      return setBoardStatus('Pin an element on the page (I, then click), then press P.', '');
    }
    try {
      setBoardStatus('Capturing…', 'busy');
      const full = await capture('element', 1, false, (t) => setBoardStatus(t, 'busy'));
      // Small preview keeps storage well under the browser's local quota.
      const k = Math.min(1, BOARD_MAX_W / full.width);
      const small = el('canvas');
      small.width = Math.max(1, Math.round(full.width * k));
      small.height = Math.max(1, Math.round(full.height * k));
      small.getContext('2d')!.drawImage(full, 0, 0, small.width, small.height);
      const image = small.toDataURL('image/webp', 0.85);
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      board = [...board, { ...info, id, note: '', addedAt: new Date().toISOString(), image, file: `${board.length + 1}-${slug(info.label)}.${image.startsWith('data:image/webp') ? 'webp' : 'png'}` }];
      await saveBoard(board);
      renderBoard();
    } catch (e) {
      setBoardStatus(e instanceof Error ? `Couldn't add: ${e.message}` : String(e), 'error');
    }
  }

  async function exportBoard() {
    if (!board.length) return;
    const enc = new TextEncoder();
    const entries: ZipEntry[] = board.map((it) => {
      const bin = atob(it.image.split(',')[1] ?? '');
      const data = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
      return { name: `images/${it.file}`, data };
    });
    entries.push({ name: 'board.md', data: enc.encode(boardMarkdown(board)) }, { name: 'board.html', data: enc.encode(boardHtml(board)) }, { name: 'board.json', data: enc.encode(JSON.stringify(board.map(({ image: _i, ...rest }) => rest), null, 2)) });
    download(`moodboard-${new Date().toISOString().slice(0, 10)}.zip`, new Blob([zip(entries) as BlobPart], { type: 'application/zip' }));
  }

  $<HTMLButtonElement>('#shot-element').addEventListener('click', () => void screenshot('element'));
  $<HTMLButtonElement>('#shot-page').addEventListener('click', () => void screenshot('page'));
  $<HTMLButtonElement>('#shot-viewport').addEventListener('click', () => void screenshot('viewport'));
  $<HTMLButtonElement>('#board-add').addEventListener('click', () => void addToBoard());
  $<HTMLButtonElement>('#board-export').addEventListener('click', () => void exportBoard());
  $<HTMLButtonElement>('#board-clear').addEventListener('click', () => { board = []; void saveBoard(board).then(renderBoard); });
  void loadBoard().then((b) => { board = b; renderBoard(); }).catch(() => renderBoard());
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'moodboard' in changes) { board = (changes.moodboard!.newValue as BoardItem[] | undefined) ?? []; renderBoard(); }
  });

  return {
    screenshot, addToBoard, exportBoard,
    get boardCount() { return board.length; },
    clearBoard: () => { board = []; return saveBoard(board).then(renderBoard); },
  };
}
