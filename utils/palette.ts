// On-page command palette (⌘K / Ctrl+K while inspecting), in its own closed shadow root.
// The panel owns the commands: the page asks it for the list & asks it to run the chosen one.
import { rankCommands, type Command } from '@/core/palette';

const CSS = `
:host { all: initial; }
.backdrop { position: fixed; inset: 0; background: oklch(0 0 0 / 0.18); pointer-events: auto; }
.box { position: fixed; top: 12vh; left: 50%; transform: translateX(-50%); width: min(520px, calc(100vw - 32px)); max-height: 60vh;
  display: flex; flex-direction: column; overflow: hidden; border-radius: 10px; pointer-events: auto;
  font: 13px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; color: oklch(0.93 0.005 260);
  background: oklch(0.22 0.01 260 / 0.98); box-shadow: 0 12px 40px oklch(0 0 0 / 0.35), 0 0 0 1px oklch(1 0 0 / 0.08); }
input { all: unset; box-sizing: border-box; width: 100%; padding: 12px 16px; font-size: 15px; border-bottom: 1px solid oklch(1 0 0 / 0.1); }
input::placeholder { color: oklch(0.7 0.01 260); }
ul { list-style: none; margin: 0; padding: 4px; overflow: auto; }
li { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 6px; cursor: pointer; }
li[aria-selected='true'] { background: oklch(0.55 0.17 255); color: #fff; }
.group { color: oklch(0.7 0.01 260); font-size: 12px; min-width: 72px; }
li[aria-selected='true'] .group { color: oklch(1 0 0 / 0.8); }
.label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
kbd { font: 500 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 5px; border-radius: 4px; background: oklch(1 0 0 / 0.1); }
.empty { padding: 12px 16px; color: oklch(0.7 0.01 260); }
`;

export function createPalette(cb: { list(): Promise<Command[]>; run(id: string): void }) {
  const host = document.createElement('design-inspector-palette');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const backdrop = Object.assign(document.createElement('div'), { className: 'backdrop' });
  const box = Object.assign(document.createElement('div'), { className: 'box' });
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Design Inspector commands');
  const input = Object.assign(document.createElement('input'), { placeholder: 'Type a command…', spellcheck: false });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'cmds');
  const list = Object.assign(document.createElement('ul'), { id: 'cmds' });
  list.setAttribute('role', 'listbox');
  box.append(input, list);
  root.append(style, backdrop, box);

  let all: Command[] = [];
  let shown: Command[] = [];
  let active = 0;
  let restore: Element | null = null;

  function render() {
    shown = rankCommands(all, input.value);
    active = Math.min(active, Math.max(0, shown.length - 1));
    if (!shown.length) {
      list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No matching command' }));
      return;
    }
    list.replaceChildren(...shown.map((c, i) => {
      const li = document.createElement('li');
      li.id = `cmd-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(i === active));
      li.append(
        Object.assign(document.createElement('span'), { className: 'group', textContent: c.group }),
        Object.assign(document.createElement('span'), { className: 'label', textContent: c.label }),
        ...(c.keys ? [Object.assign(document.createElement('kbd'), { textContent: c.keys })] : []),
      );
      li.addEventListener('click', () => choose(i));
      return li;
    }));
    input.setAttribute('aria-activedescendant', `cmd-${active}`);
    list.children[active]?.scrollIntoView({ block: 'nearest' });
  }

  function choose(i: number) {
    const c = shown[i];
    close();
    if (c) cb.run(c.id);
  }

  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { active = (active + 1) % Math.max(1, shown.length); render(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { active = (active - 1 + shown.length) % Math.max(1, shown.length); render(); }
    else if (e.key === 'Enter') choose(active);
    else if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) close();
    else return;
    e.preventDefault();
  });
  backdrop.addEventListener('click', () => close());
  // Typing here must not reach the page's own shortcuts (bubbling stops at our host).
  for (const t of ['keydown', 'keyup', 'keypress', 'input'] as const) root.addEventListener(t, (e) => e.stopPropagation());

  async function open() {
    if (host.isConnected) return;
    restore = document.activeElement;
    all = await cb.list().catch(() => []);
    document.documentElement.append(host);
    input.value = '';
    active = 0;
    render();
    input.focus();
  }

  function close() {
    if (!host.isConnected) return;
    host.remove();
    if (restore instanceof HTMLElement) restore.focus({ preventScroll: true });
    restore = null;
  }

  return {
    open, close,
    get isOpen() { return host.isConnected; },
    /** True for events that come from inside the palette, which the inspector must let through. */
    owns: (e: Event) => e.composedPath().includes(host),
  };
}
