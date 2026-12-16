// Injected on demand by the background (activeTab), never declared for all pages.
// Phase 1: answers pings & collects stack signals. Later: overlay (shadow root) + raw style collection.
import type { Msg } from '@/utils/messages';
import { collect } from '@/utils/collect';

declare global {
  interface Window { __designInspector?: boolean }
}

export default defineContentScript({
  registration: 'runtime',
  matches: [], // runtime-only; no host permissions requested
  main() {
    if (window.__designInspector) return; // already injected
    window.__designInspector = true;

    browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
      if (msg.type === 'content:ping') {
        sendResponse({ type: 'content:status', ok: true, url: location.href, title: document.title } satisfies Msg);
      } else if (msg.type === 'content:collect') {
        sendResponse(collect(msg.req, msg.globals));
      }
    });
  },
});
