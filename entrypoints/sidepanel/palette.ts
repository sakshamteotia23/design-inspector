// Side panel command palette (⌘K / Ctrl+K): a modal <dialog> with fuzzy search over every panel action.
import { rankCommands, type Command } from '@/core/palette';

export interface PanelCommand extends Command {
  run(): void | Promise<unknown>;
  /** Needs the panel to have focus (clipboard, file picker, eyedropper): hidden from the on-page palette. */
  panelOnly?: boolean;
  /** Hidden when it can't run right now (e.g. nothing to copy yet). */
  when?(): boolean;
}

export function createPanelPalette(commands: () => PanelCommand[]) {
  const dialog = document.querySelector<HTMLDialogElement>('#palette')!;
  const input = dialog.querySelector<HTMLInputElement>('input')!;
  const list = dialog.querySelector<HTMLUListElement>('ul')!;
  let shown: PanelCommand[] = [];
  let active = 0;

  const available = () => commands().filter((c) => c.when?.() ?? true);

  function render() {
    shown = rankCommands(available(), input.value);
    active = Math.min(active, Math.max(0, shown.length - 1));
    if (!shown.length) {
      list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: 'No matching command' }));
      input.removeAttribute('aria-activedescendant');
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
      li.addEventListener('mousemove', () => { if (active !== i) { active = i; render(); } });
      return li;
    }));
    input.setAttribute('aria-activedescendant', `cmd-${active}`);
    list.children[active]?.scrollIntoView({ block: 'nearest' });
  }

  function choose(i: number) {
    const c = shown[i];
    dialog.close();
    if (c) void c.run();
  }

  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    const n = Math.max(1, shown.length);
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { active = (active + 1) % n; render(); }
    else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) { active = (active - 1 + n) % n; render(); }
    else if (e.key === 'Enter') choose(active);
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') dialog.close();
    else return; // Esc: the dialog's own cancel closes it
    e.preventDefault();
    e.stopPropagation();
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // backdrop

  return {
    open() {
      if (dialog.open) return;
      input.value = '';
      active = 0;
      render();
      dialog.showModal();
      input.focus();
    },
    toggle() { if (dialog.open) dialog.close(); else this.open(); },
    get isOpen() { return dialog.open; },
    /** Commands for the on-page palette (plain data), & running one by id. */
    forPage: (): Command[] => available().filter((c) => !c.panelOnly).map(({ id, label, group, keys }) => ({ id, label, group, keys })),
    run: (id: string) => { const c = available().find((x) => x.id === id); if (c) void c.run(); },
  };
}
