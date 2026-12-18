// Visual edit mode: live tweaks to text, colour & spacing on the page, tracked so they can be diffed & reset.
// This is the one tool that changes the page, and only when the user edits a value. Reset restores everything.
import { EDIT_PROPS, foldSides, tidyValue, type EditProp, type EditRecord } from '@/core/edit';
import { cssSelector, elLabel } from '@/utils/read';
import { defaultStateValues } from '@/utils/spec';

/** What the panel needs to show the edit form for the selected element. */
export interface EditFields {
  label: string;
  selector: string;
  /** Editable text, or null when the element has child elements (text would wipe them). */
  text: string | null;
  values: Record<EditProp, string>;
}
export interface EditState { fields: EditFields | null; records: EditRecord[]; count: number }

interface Tracked {
  el: HTMLElement | SVGElement;
  selector: string;
  label: string;
  /** Original inline value & priority per edited property, for reset. */
  inline: Map<string, [string, string]>;
  /** The style attribute before any edit (null: there was none), so reset leaves no empty style="". */
  styleAttr: string | null;
  /** Computed value before the first edit (the "-" side of the diff). */
  before: Map<string, string>;
  after: Map<string, string>;
  text?: { before: string; after: string };
}

const editable = (el: Element): el is HTMLElement | SVGElement => el instanceof HTMLElement || el instanceof SVGElement;
const plainText = (el: Element) => [...el.childNodes].every((n) => n.nodeType === Node.TEXT_NODE);

export function createEditor() {
  const tracked = new Map<Element, Tracked>();
  let current: Element | null = null;

  const computed = (el: Element, prop: string) => tidyValue(prop, getComputedStyle(el).getPropertyValue(prop));

  function track(el: HTMLElement | SVGElement): Tracked {
    let t = tracked.get(el);
    if (!t) tracked.set(el, (t = { el, selector: cssSelector(el), label: elLabel(el), inline: new Map(), styleAttr: el.getAttribute('style'), before: new Map(), after: new Map() }));
    return t;
  }

  function fields(): EditFields | null {
    if (!current) return null;
    const values = {} as Record<EditProp, string>;
    for (const p of EDIT_PROPS) values[p] = computed(current, p);
    return {
      label: elLabel(current),
      selector: tracked.get(current)?.selector ?? cssSelector(current),
      text: plainText(current) ? current.textContent ?? '' : null,
      values,
    };
  }

  function records(): EditRecord[] {
    return [...tracked.values()].filter((t) => t.el.isConnected).map((t) => {
      const props = [...t.after.entries()].map(([prop, after]) => ({ prop, before: t.before.get(prop)!, after }));
      return { selector: t.selector, label: t.label, props: foldSides(props, (p) => computed(t.el, p)), text: t.text };
    });
  }

  const state = (): EditState => {
    const recs = records();
    return { fields: fields(), records: recs, count: recs.filter((r) => r.props.some((p) => p.before !== p.after) || (r.text && r.text.before !== r.text.after)).length };
  };

  return {
    select(el: Element) { current = el; return state(); },
    get current() { return current; },
    /** Sets one property on the selected element (inline, !important so page rules can't override it). */
    set(prop: EditProp, value: string): EditState {
      if (!current || !editable(current) || !(EDIT_PROPS as readonly string[]).includes(prop)) return state();
      const t = track(current);
      if (!t.inline.has(prop)) t.inline.set(prop, [current.style.getPropertyValue(prop), current.style.getPropertyPriority(prop)]);
      // The pointer is usually on the element (it was just clicked), so it renders in :hover: prefer its default-state value.
      if (!t.before.has(prop)) t.before.set(prop, tidyValue(prop, defaultStateValues(current)[prop] ?? computed(current, prop)));
      if (value.trim()) current.style.setProperty(prop, value.trim(), 'important');
      else { const [v, pr] = t.inline.get(prop)!; current.style.setProperty(prop, v, pr); }
      // Record what was typed, not the computed value: page transitions (e.g. background-color .15s) would still
      // report the old value at this instant.
      const typed = value.trim() ? tidyValue(prop, value) : t.before.get(prop)!;
      if (typed === t.before.get(prop)) t.after.delete(prop);
      else t.after.set(prop, typed);
      return state();
    },
    setText(text: string): EditState {
      if (!current || !plainText(current) || !editable(current)) return state();
      const t = track(current);
      t.text ??= { before: current.textContent ?? '', after: current.textContent ?? '' };
      current.textContent = text;
      t.text.after = text;
      return state();
    },
    /** Undo every edit on the selected element (or all elements). */
    reset(all = false): EditState {
      for (const t of [...tracked.values()]) {
        if (!all && t.el !== current) continue;
        for (const [prop, [v, pr]] of t.inline) t.el.style.setProperty(prop, v, pr);
        if (t.styleAttr === null && t.el.style.length === 0) {
          // Blink writes inline-style changes to the attribute lazily: read it first so removing it sticks.
          void t.el.getAttribute('style');
          t.el.removeAttribute('style');
        } else if (t.styleAttr !== null && t.el.style.cssText === normalised(t.styleAttr)) {
          // Same declarations as before the edit: put the attribute back byte for byte (keeps the page's spacing).
          t.el.setAttribute('style', t.styleAttr);
        }
        if (t.text) t.el.textContent = t.text.before;
        tracked.delete(t.el);
      }
      return state();
    },
    state,
  };
}

/** How the browser serialises a style attribute, to compare against the element's current inline style. */
function normalised(attr: string): string {
  const probe = document.createElement('div');
  probe.setAttribute('style', attr);
  return probe.style.cssText;
}
