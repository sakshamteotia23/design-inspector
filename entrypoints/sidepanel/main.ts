import type { Msg, ScanResult } from '@/utils/messages';
import type { TypeInfo } from '@/core/typography';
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
type Tab = 'type' | 'stack';
let scanned = false;

function showTab(tab: Tab) {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#tab-type').hidden = tab !== 'type';
  $('#tab-stack').hidden = tab !== 'stack';
  if (tab === 'stack' && !scanned) { scanned = true; void scan(); }
}

// ---------- Type inspector ----------
const typeStatus = $<HTMLParagraphElement>('#type-status');
const typeResults = $<HTMLElement>('#type-results');
const typeToggle = $<HTMLButtonElement>('#type-toggle');
let inspecting = false;

function setInspecting(on: boolean, note?: string) {
  inspecting = on;
  typeToggle.firstChild!.textContent = on ? 'Stop ' : 'Start ';
  typeStatus.dataset.state = note ? 'error' : on ? 'on' : '';
  typeStatus.textContent = note ?? (on ? 'Hover text on the page · click to pin · Esc to exit' : 'Press T, then hover text on the page.');
}

async function toggleInspect(force?: boolean) {
  if (windowId === undefined) return;
  const on = force ?? !inspecting;
  const res = await browser.runtime
    .sendMessage((on ? { type: 'inspect:start', windowId, mode: 'type' } : { type: 'inspect:stop', windowId }) satisfies Msg)
    .catch(() => null);
  if (on && !res?.ok) return setInspecting(false, `Can't inspect this tab. Open a web page, then ${hint}.`);
  setInspecting(on);
}

function copyable(value: string) {
  const b = el('button', { type: 'button', title: 'Copy', textContent: value });
  b.addEventListener('click', () => {
    void navigator.clipboard.writeText(value).then(() => {
      b.textContent = 'Copied';
      setTimeout(() => (b.textContent = value), 900);
    });
  });
  return b;
}

function renderType(t: TypeInfo) {
  const sample = el('p', { className: 'sample', textContent: t.text || `<${t.tag}>` });
  sample.style.cssText = `font-family:${t.stack};font-weight:${t.weight.split(' ')[0]};font-style:${t.style};color:${t.colorHex}`;
  const swatch = el('span', { className: 'swatch' });
  swatch.style.background = t.colorHex;
  const rows: [string, (Node | string)[]][] = [
    ['Font', [copyable(t.family), ' ', el('span', { className: 'src', textContent: `(${t.source})` })]],
    ['Weight', [copyable(t.weight)]],
    ['Size', [copyable(t.size)]],
    ['Line height', [copyable(t.lineHeight)]],
    ['Letter spacing', [copyable(t.letterSpacing)]],
    ['Colour', [swatch, copyable(t.colorHex)]],
    ['', [copyable(t.colorOklch)]],
    ['Style', [t.style]],
    ['Transform', [t.transform]],
    ['Stack', [copyable(t.stack)]],
    ['Element', [`<${t.tag}>`]],
  ];
  const table = el('table', { className: 'props' },
    ...rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row', textContent: k }), el('td', {}, ...v))));
  typeResults.replaceChildren(sample, table);
}

// ---------- Init ----------
async function init() {
  const shortcut = await getShortcut();
  $('#shortcut').textContent = shortcut || 'No shortcut';
  if (shortcut) hint = `press ${shortcut} or click the toolbar icon`;

  windowId = (await browser.windows.getCurrent()).id;
  browser.runtime.connect({ name: `panel:${windowId}` }); // lets the background clean up when the panel closes

  browser.runtime.onMessage.addListener((msg: Msg) => {
    // Chromium has no native toggle: the shortcut re-sends "open", so an already-open panel closes itself.
    if (msg.type === 'panel:toggle' && msg.windowId === windowId && performance.now() - openedAt > 500) {
      void toggleInspect(false).finally(() => window.close());
    } else if (msg.type === 'inspect:picked') {
      renderType(msg.info);
    } else if (msg.type === 'inspect:stopped') {
      setInspecting(false);
    }
  });

  // Follow the user: on tab switch or page load, stop inspecting & rescan if the Stack tab was used.
  browser.tabs.onActivated.addListener((info) => {
    if (info.windowId !== windowId) return;
    setInspecting(false);
    if (scanned) void scan();
  });
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.status !== 'complete' || !tab.active || tab.windowId !== windowId) return;
    setInspecting(false);
    if (scanned) void scan();
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>('.tab')) b.addEventListener('click', () => showTab(b.dataset.tab as Tab));
  rescanBtn.addEventListener('click', () => void scan());
  typeToggle.addEventListener('click', () => void toggleInspect());

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 't') { showTab('type'); void toggleInspect(); }
    else if (k === 's') showTab('stack');
    else if (k === 'r' && !$('#tab-stack').hidden) void scan();
    else if (e.key === 'Escape' && inspecting) void toggleInspect(false);
  });

  showTab('type');
}

void init();
