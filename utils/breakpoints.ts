// Breakpoint preview: the page at several widths side by side, in same-origin iframes inside a shadow-root overlay.
// Same-origin frames load where the page allows itself to be framed, & let us read each width's computed styles.
// Sandboxed (no top navigation, popups or forms) so framed copies can't navigate or submit anything. Esc closes.
import { diffBreakpoints, type BpReport, type BpSample, type ElSample } from '@/core/breakpoints';

export const DEFAULT_WIDTHS = [375, 768, 1440];
const MAX_ELEMENTS = 4000;
const LOAD_TIMEOUT = 20000;
const SETTLE = 1200;

const CSS = `
:host { all: initial; }
.shade { position: fixed; inset: 0; background: oklch(0.18 0.01 260 / 0.94); display: flex; flex-direction: column;
  font: 13px/1.4 system-ui, -apple-system, sans-serif; color: oklch(0.96 0 0); }
header { display: flex; align-items: center; gap: 12px; padding: 8px 16px; }
header strong { font-weight: 600; }
header .status { color: oklch(0.78 0.01 260); flex: 1; }
button { font: inherit; color: inherit; background: oklch(0.3 0.01 260); border: 1px solid oklch(0.42 0.01 260); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
button:focus-visible { outline: 2px solid oklch(0.65 0.17 255); outline-offset: 2px; }
.cols { flex: 1; display: flex; gap: 16px; padding: 0 16px 16px; min-height: 0; align-items: flex-start; justify-content: center; }
.col { display: flex; flex-direction: column; gap: 6px; min-width: 0; height: 100%; }
.col .label { font: 600 12px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; color: oklch(0.85 0.01 260); }
.col .label span { font-weight: 400; color: oklch(0.7 0.01 260); }
.frame { position: relative; overflow: hidden; background: #fff; border-radius: 6px; box-shadow: 0 4px 16px oklch(0 0 0 / 0.3); flex: 1; }
iframe { border: 0; transform-origin: 0 0; position: absolute; left: 0; top: 0; background: #fff; }
.err { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; color: oklch(0.35 0.01 260); background: oklch(0.96 0 0); }
`;

export interface PreviewCallbacks {
  onReport(report: BpReport | null, error?: string): void;
  onClose(): void;
}

export function createBreakpointPreview(cb: PreviewCallbacks) {
  let host: HTMLElement | null = null;
  let onKey: ((e: KeyboardEvent) => void) | null = null;

  function close() {
    if (!host) return;
    host.remove();
    host = null;
    if (onKey) removeEventListener('keydown', onKey, true);
    onKey = null;
    cb.onClose();
  }

  function open(widths: number[] = DEFAULT_WIDTHS) {
    close();
    if (!/^https?:$/.test(location.protocol)) { cb.onReport(null, 'Breakpoint preview needs a web page (http or https).'); return; }
    host = document.createElement('design-inspector-breakpoints');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const shade = document.createElement('div');
    shade.className = 'shade';
    shade.setAttribute('role', 'dialog');
    shade.setAttribute('aria-label', 'Breakpoint preview');
    const header = document.createElement('header');
    const title = Object.assign(document.createElement('strong'), { textContent: 'Breakpoints' });
    const status = Object.assign(document.createElement('span'), { className: 'status', textContent: 'Loading…' });
    const closeBtn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Close · Esc' });
    closeBtn.addEventListener('click', close);
    header.append(title, status, closeBtn);
    const cols = document.createElement('div');
    cols.className = 'cols';
    shade.append(header, cols);
    root.append(style, shade);
    document.documentElement.append(host);

    // Fit all frames in the window: same scale for each, so sizes compare at a glance.
    const avail = innerWidth - 32 - 16 * (widths.length - 1);
    const scale = Math.min(1, avail / widths.reduce((a, b) => a + b, 0));
    const frameH = innerHeight - 44 - 16 - 24;

    const frames = widths.map((w) => {
      const col = document.createElement('div');
      col.className = 'col';
      const label = document.createElement('div');
      label.className = 'label';
      label.append(`${w}px `, Object.assign(document.createElement('span'), { textContent: w < 600 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop' }));
      const frame = document.createElement('div');
      frame.className = 'frame';
      frame.style.width = `${Math.round(w * scale)}px`;
      frame.style.height = `${frameH}px`;
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts');
      iframe.setAttribute('tabindex', '-1');
      iframe.title = `Page at ${w}px`;
      iframe.style.width = `${w}px`;
      iframe.style.height = `${Math.round(frameH / scale)}px`;
      iframe.style.transform = `scale(${scale})`;
      iframe.src = location.href;
      frame.append(iframe);
      col.append(label, frame);
      cols.append(col);
      return { w, iframe, frame };
    });

    onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
    addEventListener('keydown', onKey, true);
    closeBtn.focus();

    const current = host;
    void Promise.all(frames.map(({ w, iframe, frame }) => loadFrame(iframe).then((doc) => {
      if (!doc) {
        frame.append(Object.assign(document.createElement('div'), { className: 'err', textContent: "This width couldn't load: the site blocks being framed." }));
        return null;
      }
      doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true); // focus may land in a frame
      return { width: w, els: sample(doc) } satisfies BpSample;
    }))).then((samples) => {
      if (host !== current) return; // closed meanwhile
      const ok = samples.filter((s): s is BpSample => !!s);
      if (ok.length < 2) {
        status.textContent = 'Too few widths loaded to compare.';
        cb.onReport(null, 'This site blocks being framed, so its widths can\'t be compared here.');
        return;
      }
      const report = diffBreakpoints(ok);
      status.textContent = `${report.changes.length} changes across ${report.compared} elements · details in the panel`;
      cb.onReport(report);
    });
  }

  return { open, close, get isOpen() { return host !== null; } };
}

function loadFrame(iframe: HTMLIFrameElement): Promise<Document | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(read()), LOAD_TIMEOUT);
    function read(): Document | null {
      try {
        const doc = iframe.contentDocument;
        return doc && doc.location.href !== 'about:blank' && doc.body ? doc : null;
      } catch { return null; }
    }
    iframe.addEventListener('load', () => {
      clearTimeout(timer);
      setTimeout(() => resolve(read()), SETTLE); // let fonts, hydration & late styles settle
    }, { once: true });
  });
}

const sides = (cs: CSSStyleDeclaration, p: 'padding') => {
  const v = ['top', 'right', 'bottom', 'left'].map((s) => cs.getPropertyValue(`${p}-${s}`));
  if (v.every((x) => x === v[0])) return v[0]!;
  if (v[0] === v[2] && v[1] === v[3]) return `${v[0]} ${v[1]}`;
  return v.join(' ');
};

/** Reads the design-relevant computed values of every element in a framed copy, keyed by structural path. */
function sample(doc: Document): (ElSample | null)[] {
  const win = doc.defaultView!;
  const out: (ElSample | null)[] = [];
  const walk = (parent: Element, base: string) => {
    const seen = new Map<string, number>();
    for (const el of parent.children) {
      if (out.length >= MAX_ELEMENTS) return;
      const tag = el.tagName.toLowerCase();
      const n = (seen.get(tag) ?? 0) + 1;
      seen.set(tag, n);
      const path = `${base}/${tag}${n > 1 ? `[${n}]` : ''}`;
      if (/^(script|style|link|meta|noscript|template)$/.test(tag)) continue;
      const cs = win.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const classes = [...el.classList].slice(0, 2);
      out.push({
        sig: path,
        label: tag + classes.map((c) => `.${c}`).join(''),
        visible: cs.display !== 'none' && cs.visibility !== 'hidden' && (r.width > 0 || r.height > 0),
        text: [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim()),
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        padding: sides(cs, 'padding'),
        // Vertical only: horizontal auto margins (centring) resolve to px that change with every width.
        margin: cs.marginTop === cs.marginBottom ? cs.marginTop : `${cs.marginTop} ${cs.marginBottom}`,
        gap: cs.rowGap === cs.columnGap ? cs.rowGap : `${cs.rowGap} ${cs.columnGap}`,
        display: cs.display,
        direction: cs.flexDirection,
        columns: cs.gridTemplateColumns === 'none' ? 0 : cs.gridTemplateColumns.split(' ').filter(Boolean).length,
      });
      if (cs.display !== 'none') walk(el, path);
    }
  };
  walk(doc.body, 'body');
  return out;
}
