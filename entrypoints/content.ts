// Injected on demand by the background (activeTab), never declared for all pages.
// Answers pings, collects stack signals & runs the inspector overlay, grid & command palette (shadow roots).
import type { Msg } from '@/utils/messages';
import { collect } from '@/utils/collect';
import { createOverlay } from '@/utils/overlay';
import { collectStyles } from '@/utils/styles';
import { highlight } from '@/utils/highlight';
import { createGrid } from '@/utils/grid';
import { createPalette } from '@/utils/palette';
import type { Command } from '@/core/palette';
import { createEditor } from '@/utils/edit';
import { readSpec } from '@/utils/spec';
import { collectAssets, fetchFromPage } from '@/utils/assets';
import { collectFonts } from '@/utils/font-sources';
import { createBreakpointPreview, DEFAULT_WIDTHS } from '@/utils/breakpoints';
import { createShooter } from '@/utils/shot';
import { boardInfo } from '@/utils/board';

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
    // Commands come from the panel; copying CSS runs here, where the page has focus & clipboard access.
    const LOCAL: Command[] = [{ id: 'page:copy-css', label: 'Copy CSS of pinned or hovered element', group: 'Copy', keys: '⇧C' }];
    const palette = createPalette({
      list: async () => [...LOCAL, ...((await browser.runtime.sendMessage({ type: 'palette:list' } satisfies Msg).catch(() => null)) as Command[] | null ?? [])],
      run: (id) => (id === 'page:copy-css' ? void overlay.copyCss() : send({ type: 'palette:run', id })),
    });
    const grid = createGrid({
      onChange: (g) => send({ type: 'grid:changed', grid: g }),
      busy: () => overlay.mode !== null || palette.isOpen,
    });
    const editor = createEditor();
    const shooter = createShooter();
    let lastPicked: Element | null = null; // the spec sheet's subject when nothing is pinned
    // A click usually lands on a span or icon inside a button or link: spec the control itself, not its label.
    const component = (el: Element | null) => el?.closest('a, button, [role="button"], [role="link"], [role="tab"], [role="menuitem"], summary, label') ?? el;
    const specTarget = () => component(overlay.current ?? (lastPicked?.isConnected ? lastPicked : null));
    const preview = createBreakpointPreview({
      onReport: (report, error) => send({ type: 'breakpoints:report', report, error }),
      onClose: () => send({ type: 'breakpoints:closed' }),
    });
    const overlay = createOverlay({
      onPick: (pick, el) => { lastPicked = el; send({ type: 'inspect:picked', pick }); },
      pickEdit: (el) => ({ kind: 'edit', info: editor.select(el) }),
      onMode: (mode) => send({ type: 'inspect:mode', mode }),
      owns: palette.owns,
      onKey: (e) => {
        if (palette.isOpen) return true; // the palette handles its own keys
        const k = e.key.toLowerCase();
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && k === 'k') { block(e); void palette.open(); return true; }
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === 'g') { block(e); grid.cycle(); return true; }
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === 'x') {
          // X: spec sheet of the pinned (else hovered) element, shown in the panel.
          block(e);
          const el = specTarget();
          if (el) send({ type: 'spec:ready', spec: readSpec(el) });
          return true;
        }
        // P: add the pinned element to the moodboard; Shift+P: screenshot it. The panel captures (it owns the tab capture).
        if (!e.metaKey && !e.ctrlKey && !e.altKey && k === 'p') { block(e); send({ type: e.shiftKey ? 'page:shot' : 'page:board-add' }); return true; }
        if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && k === 'b') { block(e); overlay.stop(); preview.open(DEFAULT_WIDTHS); return true; }
        return false;
      },
    });
    const block = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };

    browser.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
      if (msg.type === 'content:ping') {
        sendResponse({ type: 'content:status', ok: true, url: location.href, title: document.title } satisfies Msg);
      } else if (msg.type === 'content:collect') {
        sendResponse(collect(msg.req, msg.globals));
      } else if (msg.type === 'content:highlight') {
        sendResponse({ ok: true, count: highlight(msg.query) });
      } else if (msg.type === 'content:styles') {
        sendResponse({ ok: true, raw: collectStyles() });
      } else if (msg.type === 'content:grid') {
        grid.set(msg.grid);
        sendResponse({ ok: true });
      } else if (msg.type === 'content:spec') {
        const el = specTarget();
        sendResponse(el ? readSpec(el) : null);
      } else if (msg.type === 'content:edit') {
        const st = msg.op === 'set' ? editor.set(msg.prop, msg.value)
          : msg.op === 'text' ? editor.setText(msg.text)
          : msg.op === 'reset' ? editor.reset(false)
          : msg.op === 'reset-all' ? editor.reset(true)
          : editor.state();
        overlay.redraw();
        sendResponse(st);
      } else if (msg.type === 'content:assets') {
        sendResponse(collectAssets());
      } else if (msg.type === 'content:fetch') {
        void fetchFromPage(msg.url).then(sendResponse);
        return true; // async
      } else if (msg.type === 'content:fonts') {
        sendResponse(collectFonts());
      } else if (msg.type === 'content:breakpoints') {
        if (msg.widths) { overlay.stop(); preview.open(msg.widths); } else preview.close();
        sendResponse({ ok: true });
      } else if (msg.type === 'content:shot') {
        if (msg.op === 'begin') {
          sendResponse(shooter.begin(specTarget(), msg.kind));
        } else if (msg.op === 'scroll') {
          void shooter.scroll(msg.y, msg.index, msg.kind).then(sendResponse);
          return true;
        } else if (msg.op === 'matte') {
          void shooter.setMatte(msg.color).then(() => sendResponse({ ok: true }));
          return true;
        } else {
          shooter.end();
          sendResponse({ ok: true });
        }
      } else if (msg.type === 'content:board-info') {
        const el = specTarget();
        sendResponse(el ? boardInfo(el) : null);
      } else if (msg.type === 'content:inspect') {
        if (msg.mode) overlay.start(msg.mode);
        else overlay.stop();
        sendResponse({ ok: true });
      }
    });
  },
});
