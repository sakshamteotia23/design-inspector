// Shortcuts & message routing only. Holds NO state: MV3 workers get killed.
import type { Msg } from '@/utils/messages';

// Firefox-only API, absent from the Chromium-derived typings.
type SidebarAction = { toggle(): Promise<void> };
const sidebarAction = (browser as unknown as { sidebarAction?: SidebarAction }).sidebarAction;

export default defineBackground(() => {
  // Chromium: toolbar button opens the side panel.
  if (!import.meta.env.FIREFOX) {
    void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } else {
    // Firefox: toolbar button toggles the sidebar.
    browser.action.onClicked.addListener((tab) => {
      void sidebarAction?.toggle();
      if (tab.id !== undefined) void activate(tab.id);
    });
  }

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

    if (tab?.id !== undefined) void activate(tab.id);
  });

  browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
    if (msg.type === 'panel:activate') {
      // Panel asks to inject into the active tab of its window (activeTab grant permitting).
      browser.tabs
        .query({ active: true, windowId: msg.windowId })
        .then(async ([tab]) => sendResponse(tab?.id !== undefined ? await activate(tab.id) : { ok: false, error: 'No active tab' }));
      return true; // async response
    }
  });
});

/** Injects the content script into a tab (idempotent; the script guards against double runs). */
async function activate(tabId: number): Promise<Msg & { type: 'content:status' } | { ok: false; error: string }> {
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/content.js'] });
    return await browser.tabs.sendMessage(tabId, { type: 'content:ping' } satisfies Msg);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
