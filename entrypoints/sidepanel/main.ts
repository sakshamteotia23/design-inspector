import type { Msg, ScanResult } from '@/utils/messages';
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

async function init() {
  const shortcut = await getShortcut();
  $('#shortcut').textContent = shortcut || 'No shortcut';
  if (shortcut) hint = `press ${shortcut} or click the toolbar icon`;

  windowId = (await browser.windows.getCurrent()).id;

  browser.runtime.onMessage.addListener((msg: Msg) => {
    // Chromium has no native toggle: the shortcut re-sends "open", so an already-open panel closes itself.
    if (msg.type === 'panel:toggle' && msg.windowId === windowId && performance.now() - openedAt > 500) {
      window.close();
    }
  });

  // Follow the user: rescan when they switch tabs or a page finishes loading.
  browser.tabs.onActivated.addListener((info) => {
    if (info.windowId === windowId) void scan();
  });
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.status === 'complete' && tab.active && tab.windowId === windowId) void scan();
  });

  rescanBtn.addEventListener('click', () => void scan());
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) void scan();
  });

  void scan();
}

void init();
