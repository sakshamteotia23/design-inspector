// Injected on demand by the background (activeTab), never declared for all pages.
// Answers pings, collects stack signals & runs the inspector overlay (shadow root).
import type { Msg } from '@/utils/messages';
import { collect } from '@/utils/collect';
import { createOverlay } from '@/utils/overlay';
import { collectStyles } from '@/utils/styles';
import { highlight } from '@/utils/highlight';

declare global {
  interface Window { __designInspector?: boolean }
}

export default defineContentScript({
  registration: 'runtime',
  matches: [], // runtime-only; no host permissions requested
  main() {
    if (window.__designInspector) return; // already injected
    window.__designInspector = true;

    const send = (msg: Msg) => void browser.runtime.sendMessage(msg).catch(() => {}); // panel may be closed
    const overlay = createOverlay({
      onPick: (pick) => send({ type: 'inspect:picked', pick }),
      onMode: (mode) => send({ type: 'inspect:mode', mode }),
    });

    browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
      if (msg.type === 'content:ping') {
        sendResponse({ type: 'content:status', ok: true, url: location.href, title: document.title } satisfies Msg);
      } else if (msg.type === 'content:collect') {
        sendResponse(collect(msg.req, msg.globals));
      } else if (msg.type === 'content:highlight') {
        sendResponse({ ok: true, count: highlight(msg.query) });
      } else if (msg.type === 'content:styles') {
        sendResponse({ ok: true, raw: collectStyles() });
      } else if (msg.type === 'content:inspect') {
        if (msg.mode) overlay.start(msg.mode);
        else overlay.stop();
        sendResponse({ ok: true });
      }
    });
  },
});
