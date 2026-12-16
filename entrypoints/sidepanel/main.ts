import type { Msg } from '@/utils/messages';

const status = document.querySelector<HTMLParagraphElement>('#status')!;
const openedAt = performance.now();

async function connect() {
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
    status.textContent = 'Press Alt+Shift+D on a web page to inspect it.';
    status.dataset.state = 'error';
  }
}

void connect();
