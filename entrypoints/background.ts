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

  browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
    if (msg.type === 'stack:scan') {
      browser.tabs
        .query({ active: true, windowId: msg.windowId })
        .then(([tab]) => (tab?.id !== undefined ? scan(tab.id, msg.req) : fail('No active tab')))
        .then(sendResponse);
      return true; // async response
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
