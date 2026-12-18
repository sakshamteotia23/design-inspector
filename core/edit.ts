// Pure: turns visual edits (before/after values per element) into a CSS diff & plain CSS for developers.
import { parseColor, toHex } from './color';

export interface PropEdit { prop: string; before: string; after: string }
export interface EditRecord {
  selector: string;
  label: string;
  props: PropEdit[];
  text?: { before: string; after: string };
}

/** Properties the editor offers, in display order. Sides are longhands; the diff folds them into shorthands. */
export const EDIT_PROPS = [
  'color', 'background-color', 'border-color',
  'font-size', 'font-weight', 'line-height', 'letter-spacing',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'gap', 'border-radius', 'opacity',
] as const;
export type EditProp = (typeof EDIT_PROPS)[number];

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** Computed colours (rgb(), oklab()…) read better as hex; everything else as typed. */
export function tidyValue(prop: string, v: string): string {
  if (/color/.test(prop)) {
    const c = parseColor(v);
    if (c) return toHex(c);
  }
  return v.trim();
}

/** "8px 8px 8px 8px" -> "8px", "4px 8px 4px 8px" -> "4px 8px", like hand-written CSS. */
export function shorthand(t: string, r: string, b: string, l: string): string {
  if (t === r && r === b && b === l) return t;
  if (t === b && r === l) return `${t} ${r}`;
  if (r === l) return `${t} ${r} ${b}`;
  return `${t} ${r} ${b} ${l}`;
}

/** Folds padding & margin side longhands into one shorthand when any side changed (other sides use their before values). */
export function foldSides(props: PropEdit[], sideValues: (prop: string) => string): PropEdit[] {
  const out: PropEdit[] = [];
  const done = new Set<string>();
  for (const p of props) {
    const m = /^(padding|margin)-(top|right|bottom|left)$/.exec(p.prop);
    if (!m) { out.push(p); continue; }
    const base = m[1]!;
    if (done.has(base)) continue;
    done.add(base);
    const side = (s: string, which: 'before' | 'after') => {
      const e = props.find((x) => x.prop === `${base}-${s}`);
      return e ? e[which] : sideValues(`${base}-${s}`);
    };
    out.push({
      prop: base,
      before: shorthand(...(SIDES.map((s) => side(s, 'before')) as [string, string, string, string])),
      after: shorthand(...(SIDES.map((s) => side(s, 'after')) as [string, string, string, string])),
    });
  }
  return out;
}

const changed = (r: EditRecord) => r.props.some((p) => p.before !== p.after) || (r.text && r.text.before !== r.text.after);
const quote = (s: string) => JSON.stringify(s.length > 120 ? `${s.slice(0, 117)}…` : s);

/** Unified-diff style CSS: "-" lines are the page's values, "+" lines the edits. */
export function editDiff(records: EditRecord[]): string {
  const blocks = records.filter(changed).map((r) => {
    const lines = [` ${r.selector} {`];
    for (const p of r.props) {
      if (p.before === p.after) continue;
      lines.push(`-  ${p.prop}: ${p.before};`, `+  ${p.prop}: ${p.after};`);
    }
    lines.push(' }');
    if (r.text && r.text.before !== r.text.after) lines.push(` /* text */`, `- ${quote(r.text.before)}`, `+ ${quote(r.text.after)}`);
    return lines.join('\n');
  });
  return blocks.join('\n\n');
}

/** The edited values only, as a stylesheet to paste. */
export function editCss(records: EditRecord[]): string {
  return records.filter(changed).map((r) => {
    const props = r.props.filter((p) => p.before !== p.after).map((p) => `  ${p.prop}: ${p.after};`);
    const text = r.text && r.text.before !== r.text.after ? [`  /* text: ${quote(r.text.after)} */`] : [];
    return [`${r.selector} {`, ...props, ...text, '}'].join('\n');
  }).join('\n\n');
}

export const editCount = (records: EditRecord[]) => records.filter(changed).length;
