// Browser-side: reads a picked component for the spec sheet. Read-only.
import { SPEC_PROPS, STATES, type RawSpec, type SpecDecl } from '@/core/spec';
import { cssSelector, elLabel, textOf, walkRules } from '@/utils/read';
import { parseColor } from '@/core/color';

const MAX_INSTANCES = 2000;

/** State patterns as authored in selectors, by the label used in STATES. */
const STATE_RE: [string, RegExp][] = STATES.map((st) => {
  if (st.startsWith('[')) {
    const m = /^\[([\w-]+)(?:="(\w+)")?\]$/.exec(st)!;
    return [st, new RegExp(`\\[${m[1]}${m[2] ? `\\s*=\\s*["']?${m[2]}["']?` : '(?:[~|^$*]?=[^\\]]*)?'}\\]`, 'g')];
  }
  return [st, new RegExp(`${st.replace(/[-]/g, '\\-')}(?![\\w-])`, 'g')];
});

/** Selector without its state part, so `.btn:hover` can be tested against the element with el.matches(). */
function stripState(sel: string): { base: string; state: string } | null {
  // States inside :not(…) describe the default state, not another one: protect them.
  const nots: string[] = [];
  const outer = sel.replace(/:not\([^()]*\)/g, (m) => `\u0000${nots.push(m) - 1}\u0000`);
  for (const [state, re] of STATE_RE) {
    re.lastIndex = 0;
    if (!re.test(outer)) continue;
    const base = outer.replace(re, '').replace(/\u0000(\d+)\u0000/g, (_, i: string) => nots[+i]!).trim();
    if (/:(hover|focus|active)/.test(base)) return null; // compound states (:hover:focus): skip
    return { base: base && !/[\s>+~]$/.test(base) ? base : `${base}*`, state };
  }
  return null;
}

function matches(el: Element, sel: string): boolean {
  try { return el.matches(sel); } catch { return false; }
}

/** Resolves var(--x) in a declared value against the element's computed custom properties. */
function resolve(el: Element, value: string, prop: string): string {
  if (!value.includes('var(')) return value;
  const cs = getComputedStyle(el);
  let out = value;
  for (let i = 0; i < 5 && out.includes('var('); i++) {
    out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\))?[^()]*))?\)/g, (_, name: string, fallback?: string) => cs.getPropertyValue(name).trim() || fallback?.trim() || '');
  }
  return out.trim() || cs.getPropertyValue(prop);
}

/**
 * Declarations as authored. Reads cssText rather than the expanded longhands: a shorthand set with var()
 * (border-color: var(--x)) expands to empty longhands, while cssText keeps it whole.
 */
function declsOf(rule: CSSStyleRule, el: Element): SpecDecl[] {
  const out: SpecDecl[] = [];
  const body = /\{([\s\S]*)\}\s*$/.exec(rule.cssText)?.[1] ?? rule.style.cssText;
  for (const part of splitDecls(body)) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const prop = part.slice(0, i).trim();
    const value = part.slice(i + 1).replace(/\s*!important\s*$/, '').trim();
    if (!prop || prop.startsWith('--') || !value) continue;
    out.push({ prop, value, resolved: resolve(el, value, prop) });
  }
  return out;
}

/** Splits "a: b; c: url(x;y)" on top-level semicolons. */
function splitDecls(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quote) { if (c === quote && body[i - 1] !== '\\') quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ';' && depth === 0) { out.push(body.slice(start, i)); start = i + 1; }
  }
  out.push(body.slice(start));
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Properties that :hover, :focus & :active usually change: read from the default rules when the element is in one of those states. */
const STATEFUL = ['color', 'background-color', 'border-top-color', 'box-shadow', 'opacity', 'transform', 'outline-style'];

/** Matching rules: var() declarations (tokens), state rules, & default values for stateful props when the element is in a state. */
function readRules(el: Element) {
  const vars = new Map<string, SpecDecl>();
  const states = new Map<string, Map<string, SpecDecl>>();
  walkRules((rule) => {
    if (!(rule instanceof CSSStyleRule)) return;
    for (const sel of splitSelectors(rule.selectorText)) {
      const st = stripState(sel);
      if (st) {
        if (!matches(el, st.base)) continue;
        const m = states.get(st.state) ?? new Map<string, SpecDecl>();
        for (const d of declsOf(rule, el)) m.set(d.prop, d);
        if (m.size) states.set(st.state, m);
      } else if (matches(el, sel)) {
        for (const d of declsOf(rule, el)) if (d.value.includes('var(')) vars.set(d.prop, d);
      }
    }
  });

  // Picking a component means the pointer is on it, so it renders in :hover (or :focus/:active). Report the default
  // state: take stateful values from the component's own var() rules where they exist, & flag the rest.
  const inState = STATES.slice(0, 5).filter((st) => { try { return el.matches(st); } catch { return false; } });
  const defaults: Record<string, string> = {};
  if (inState.length) {
    for (const d of vars.values()) {
      if (!d.resolved) continue;
      if (d.prop === 'border' || d.prop === 'border-color') {
        const c = d.resolved.split(/\s+(?![^()]*\))/).find((t) => parseColor(t));
        if (c) defaults['border-top-color'] = c;
        continue;
      }
      const target = d.prop === 'background' ? 'background-color' : d.prop;
      if (STATEFUL.includes(target)) defaults[target] = d.resolved;
    }
  }

  return { vars, states, inState, defaults };
}

/**
 * Default-state values of colour props for an element currently in :hover/:focus/:active (e.g. pinned under the
 * pointer), from its var() rules. Empty when it isn't in a state or has no such rules.
 */
export function defaultStateValues(el: Element): Record<string, string> {
  const { defaults } = readRules(el);
  if (defaults['border-top-color']) defaults['border-color'] = defaults['border-top-color'];
  return defaults;
}

export function readSpec(el: Element): RawSpec {
  const cs = getComputedStyle(el);
  const style: Record<string, string> = {};
  for (const p of SPEC_PROPS) style[p] = cs.getPropertyValue(p);
  const r = el.getBoundingClientRect();

  const { vars, states, inState, defaults } = readRules(el);
  Object.assign(style, defaults);

  const label = el.getAttribute('aria-label') || textOf(el).slice(0, 48) || elLabel(el);
  return {
    url: location.href,
    title: document.title,
    name: label,
    selector: cssSelector(el),
    tag: el.tagName.toLowerCase(),
    role: el.getAttribute('role'),
    text: textOf(el),
    width: r.width,
    height: r.height,
    rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
    style,
    vars: [...vars.values()],
    states: STATES.filter((s) => states.has(s)).map((s) => ({ state: s, decls: [...states.get(s)!.values()] })),
    instances: instances(el),
    children: {
      count: el.children.length,
      icon: !!el.querySelector('svg, img, i[class*="icon"], span[class*="icon"]'),
      text: [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()) || (el.children.length === 0 && !!textOf(el)),
    },
    capturedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    capturedIn: inState,
  };
}

/** Splits a selector list on top-level commas (not inside :is(), :not()…). */
function splitSelectors(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(text.slice(start, i).trim()); start = i + 1; }
  }
  out.push(text.slice(start).trim());
  return out.filter(Boolean);
}

/** Other elements of the same kind: same tag & first class. Counts their sizes & the classes that vary (variants). */
function instances(el: Element): RawSpec['instances'] {
  const base = el.classList[0];
  const sel = el.tagName.toLowerCase() + (base ? `.${CSS.escape(base)}` : '');
  let list: Element[] = [];
  try { list = [...document.querySelectorAll(sel)].slice(0, MAX_INSTANCES); } catch { /* ignore */ }
  if (!base && list.length > 200) return { count: list.length, sizes: [], variants: [] }; // bare tags: too broad
  const sizes = new Map<string, number>();
  const classes = new Map<string, number>();
  for (const e of list) {
    const r = e.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    const k = `${Math.round(r.width)}×${Math.round(r.height)}`;
    sizes.set(k, (sizes.get(k) ?? 0) + 1);
    for (const c of e.classList) if (c !== base) classes.set(c, (classes.get(c) ?? 0) + 1);
  }
  const visible = [...sizes.values()].reduce((a, b) => a + b, 0);
  const sorted = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  return {
    count: list.length,
    sizes: sorted(sizes),
    variants: sorted(classes).filter(([, n]) => n < visible), // classes on every instance aren't variants
  };
}
