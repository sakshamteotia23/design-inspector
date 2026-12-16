import type { Msg } from '@/utils/messages';

const status = document.querySelector<HTMLParagraphElement>('#status')!;
const shortcutEl = document.querySelector<HTMLElement>('#shortcut')!;
const openedAt = performance.now();
const isMac = /Mac/i.test(navigator.userAgent);

/** The user's actual shortcut (they can change it), in Mac symbols on macOS. */
async function getShortcut(): Promise<string> {
  const cmd = (await browser.commands.getAll()).find((c) => c.name === 'toggle-panel');
  const raw = cmd?.shortcut ?? '';
  if (!isMac || raw === '') return raw;
  const symbols: Record<string, string> = { Alt: '⌥', Option: '⌥', Shift: '⇧', Ctrl: '⌃', MacCtrl: '⌃', Command: '⌘' };
  return raw.includes('+') ? raw.split('+').map((k) => symbols[k] ?? k).join('') : raw; // Chrome already uses symbols
}

async function connect() {
  const shortcut = await getShortcut();
  shortcutEl.textContent = shortcut || 'No shortcut';
  const hint = shortcut ? `press ${shortcut}` : 'click the toolbar icon';

  const win = await browser.windows.getCurrent();
  if (win.id === undefined) return;

  // Chromium has no native toggle: the shortcut re-sends "open", so an already-open panel closes itself.
  browser.runtime.onMessage.addListener((msg: Msg) => {
    if (msg.type === 'panel:toggle' && msg.windowId === win.id && performance.now() - openedAt > 500) {
      window.close();
    }
  });

  const res = await browser.runtime.sendMessage({ type: 'panel:activate', windowId: win.id } satisfies Msg);
  if (res?.ok) {
    status.textContent = `Connected to ${new URL(res.url).host}`;
    status.dataset.state = 'ok';
  } else {
    status.textContent = `Open a web page, then ${hint} to inspect it. Browser pages (chrome://, about:) can't be inspected.`;
    status.dataset.state = 'error';
  }
}

void connect();
