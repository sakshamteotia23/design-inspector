// Shortcuts & message routing only. Holds NO state: MV3 workers get killed.
import type { Msg, ScanResult, CollectRequest } from '@/utils/messages';
import type { PageSnapshot } from '@/core/detect';
import { checkGlobals } from '@/utils/collect';

// Firefox-only API, absent from the Chromium-derived typings.
type SidebarAction = { toggle(): Promise<void> };
const sidebarAction = (browser as unknown as { sidebarAction?: SidebarAction }).sidebarAction;

export default defineBackground(() => {
  // Toolbar button: open the panel & connect to the page (the click grants activeTab).
  browser.action.onClicked.addListener((tab) => {
    if (import.meta.env.FIREFOX) void sidebarAction?.toggle();
    else void browser.sidePanel.open({ windowId: tab.windowId });
    if (tab.id !== undefined) void inject(tab.id).catch(() => {});
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'toggle-panel') return;

    // Open/toggle synchronously: both browsers require it inside the user-gesture handler.
    if (import.meta.env.FIREFOX) {
      void sidebarAction?.toggle();
    } else if (tab?.windowId !== undefined) {
      void browser.sidePanel.open({ windowId: tab.windowId });
      // An already-open panel closes itself on this message (Chromium has no toggle).
      void browser.runtime
        .sendMessage({ type: 'panel:toggle', windowId: tab.windowId } satisfies Msg)
        .catch(() => {}); // no panel listening yet
    }

    if (tab?.id !== undefined) void inject(tab.id).catch(() => {});
  });

  // The panel holds a port open; when it closes, stop any inspector overlay or grid left on the page.
  browser.runtime.onConnect.addListener((port) => {
    const m = /^panel:(\d+)$/.exec(port.name);
    if (!m) return;
    port.onDisconnect.addListener(() => {
      void browser.tabs.query({ active: true, windowId: Number(m[1]) }).then(([tab]) => {
        if (tab?.id === undefined) return;
        void browser.tabs.sendMessage(tab.id, { type: 'content:inspect', mode: null } satisfies Msg).catch(() => {});
        void browser.tabs.sendMessage(tab.id, { type: 'content:grid', grid: null } satisfies Msg).catch(() => {});
        void browser.tabs.sendMessage(tab.id, { type: 'content:breakpoints', widths: null } satisfies Msg).catch(() => {});
      });
    });
  });

  browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
    if (msg.type === 'stack:scan') {
      browser.tabs
        .query({ active: true, windowId: msg.windowId })
        .then(([tab]) => (tab?.id !== undefined ? scan(tab.id, msg.req) : fail('No active tab')))
        .then(sendResponse);
      return true; // async response
    }
    if (msg.type === 'tokens:collect' || msg.type === 'audit:highlight' || msg.type === 'grid:set' || msg.type === 'tab:send') {
      const forward: Msg =
        msg.type === 'tab:send' ? msg.msg
        : msg.type === 'tokens:collect' ? { type: 'content:styles' }
        : msg.type === 'grid:set' ? { type: 'content:grid', grid: msg.grid }
        : { type: 'content:highlight', query: msg.query };
      browser.tabs
        .query({ active: true, windowId: msg.windowId })
        .then(async ([tab]) => {
          if (tab?.id === undefined) return fail('No active tab');
          await inject(tab.id);
          return browser.tabs.sendMessage(tab.id, forward);
        })
        .catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)))
        .then(sendResponse);
      return true;
    }
    if (msg.type === 'inspect:start' || msg.type === 'inspect:stop') {
      const mode = msg.type === 'inspect:start' ? msg.mode : null;
      browser.tabs
        .query({ active: true, windowId: msg.windowId })
        .then(async ([tab]) => {
          if (tab?.id === undefined) return fail('No active tab');
          if (mode) await inject(tab.id);
          return browser.tabs.sendMessage(tab.id, { type: 'content:inspect', mode } satisfies Msg);
        })
        .catch((e: unknown) => fail(e instanceof Error ? e.message : String(e)))
        .then(sendResponse);
      return true;
    }
  });
});

const fail = (error: string): ScanResult => ({ ok: false, error });

/** Injects the content script (idempotent; the script guards against double runs). */
async function inject(tabId: number) {
  await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/content.js'] });
}

/** Collects a stack snapshot: JS globals from the MAIN world, everything else from the content script. */
async function scan(tabId: number, req: CollectRequest): Promise<ScanResult> {
  try {
    await inject(tabId);
    let globals: string[] = [];
    try {
      const [res] = await browser.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: checkGlobals,
        args: [req.globals],
      });
      globals = (res?.result as string[] | undefined) ?? [];
    } catch {
      // Page CSP or browser refused MAIN-world injection: continue without globals.
    }
    const snapshot: PageSnapshot = await browser.tabs.sendMessage(tabId, { type: 'content:collect', req, globals } satisfies Msg);
    return { ok: true, url: snapshot.origin, snapshot };
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}
