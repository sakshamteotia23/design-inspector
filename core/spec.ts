// Pure: a picked component as a one-page Markdown spec (size, spacing, type, colour, tokens, states, instances).
import { formatOklch, parseColor, rgbToOklch, toHex } from './color';
import type { DesignSystem } from './design-system';

export interface SpecDecl { prop: string; value: string; resolved: string }
export interface RawSpec {
  url: string;
  title: string;
  /** Human name: aria-label, text or element label. */
  name: string;
  selector: string;
  tag: string;
  role: string | null;
  text: string;
  width: number;
  height: number;
  rootFontSize: number;
  /** Computed values (see SPEC_PROPS). */
  style: Record<string, string>;
  /** Authored declarations from matching rules that use var(): the component's tokens. */
  vars: SpecDecl[];
  /** Interaction & state rules that match this element with the state removed (e.g. .btn:hover). */
  states: { state: string; decls: SpecDecl[] }[];
  /** Elements on the page with the same tag & base class. */
  instances: { count: number; sizes: [string, number][]; variants: [string, number][] };
  children: { count: number; icon: boolean; text: boolean };
  capturedAt: string;
  /** States the element was in when captured (:hover while pinned with the pointer); default values are used where known. */
  capturedIn?: string[];
}

export const SPEC_PROPS = [
  'display', 'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'border-top-width', 'border-top-style', 'border-top-color', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
  'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-transform', 'text-align', 'text-decoration-line',
  'color', 'background-color', 'background-image', 'opacity', 'box-shadow',
  'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'row-gap', 'column-gap', 'grid-template-columns',
  'cursor', 'transition-property', 'transition-duration', 'transition-timing-function', 'outline-style',
] as const;

/** States worth speccing, in the order designers list them. */
export const STATES = [':hover', ':focus', ':focus-visible', ':focus-within', ':active', ':disabled', '[disabled]', ':checked', '[aria-expanded="true"]', '[aria-selected="true"]', '[aria-current]', ':visited'] as const;

const r2 = (n: number) => Math.round(n * 100) / 100;
const px = (v: string) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);

function four(s: Record<string, string>, base: string, suffix = ''): string {
  const v = ['top', 'right', 'bottom', 'left'].map((side) => s[`${base}-${side}${suffix}`] ?? '0px');
  if (v.every((x) => x === v[0])) return v[0]!;
  if (v[0] === v[2] && v[1] === v[3]) return `${v[0]} ${v[1]}`;
  return v.join(' ');
}
function radius(s: Record<string, string>): string {
  const v = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => (s[`border-${c}-radius`] ?? '0px').split(' ')[0]!);
  return v.every((x) => x === v[0]) ? v[0]! : v.join(' ');
}

export interface SpecOptions { system?: DesignSystem | null }

/** Value with its rem equivalent & matching design-system token, e.g. "16px (1rem) · space-4". */
function length(v: string, root: number, kind: 'spacing' | 'fontSizes' | 'radius', ds?: DesignSystem | null): string {
  const parts = v.split(' ').map((p) => {
    const n = px(p);
    if (n === null || n === 0) return p;
    const rem = r2(n / root);
    const tok = ds?.[kind].find((t) => Math.abs(t.px - n) < 0.01)?.name;
    return `${p}${rem !== n ? ` (${rem}rem)` : ''}${tok ? ` \`${tok}\`` : ''}`;
  });
  return parts.join(' · ');
}

function color(v: string, ds?: DesignSystem | null): string {
  const c = parseColor(v);
  if (!c) return v;
  if (c.a === 0) return 'transparent';
  const hex = toHex(c);
  const tok = ds?.colors.find((t) => t.hex.toLowerCase() === hex.toLowerCase())?.name;
  return `${hex} · ${formatOklch(rgbToOklch(c))}${tok ? ` · \`${tok}\`` : ''}`;
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head: [string, string], rows: [string, string][]) =>
  rows.length ? [`| ${head[0]} | ${head[1]} |`, '| --- | --- |', ...rows.map(([a, b]) => `| ${cell(a)} | ${cell(b)} |`)].join('\n') : '';

/** Authored properties that can set each computed property, most specific first. */
const SOURCES: Record<string, string[]> = {
  padding: ['padding', 'padding-block', 'padding-inline'],
  margin: ['margin', 'margin-block', 'margin-inline'],
  'border-color': ['border-color', 'border'],
  'border-radius': ['border-radius'],
  'background-color': ['background-color', 'background'],
  gap: ['gap', 'row-gap', 'column-gap'],
};

/** The token (CSS variable) behind a property, if the component's rules set it with var(). */
function tokenFor(spec: RawSpec, prop: string): string | null {
  for (const p of SOURCES[prop] ?? [prop]) {
    const d = spec.vars.find((x) => x.prop === p);
    const m = d ? /var\((--[\w-]+)/.exec(d.value) : null;
    if (m) return m[1]!;
  }
  return null;
}

function withToken(spec: RawSpec, prop: string, text: string): string {
  const t = tokenFor(spec, prop);
  return t ? `${text} · \`var(${t})\`` : text;
}

export function specMarkdown(spec: RawSpec, opts: SpecOptions = {}): string {
  const s = spec.style;
  const ds = opts.system;
  const root = spec.rootFontSize || 16;
  const out: string[] = [];
  let host = spec.url;
  try { const u = new URL(spec.url); host = `${u.host}${u.pathname}`; } catch { /* keep */ }

  out.push(`# ${spec.name}`, '', `\`${spec.selector}\` · \`<${spec.tag}>\`${spec.role ? ` · role ${spec.role}` : ''}`, '',
    `Source: ${host} · captured ${spec.capturedAt}${ds ? ` · tokens matched against ${ds.name}` : ''}`, '');
  if (spec.capturedIn?.length) out.push(`> Captured in ${spec.capturedIn.join(' & ')}: colours come from the component's default tokens where it has them; other values may show that state.`, '');

  // Size & spacing
  const sizeRows: [string, string][] = [
    ['Size', `${r2(spec.width)} × ${r2(spec.height)} px`],
    ['Padding', withToken(spec, 'padding', length(four(s, 'padding'), root, 'spacing', ds))],
  ];
  const margin = four(s, 'margin');
  if (margin !== '0px') sizeRows.push(['Margin', withToken(spec, 'margin', length(margin, root, 'spacing', ds))]);
  const border = four(s, 'border', '-width');
  if (border !== '0px' && s['border-top-style'] !== 'none') sizeRows.push(['Border', withToken(spec, 'border-color', `${border} ${s['border-top-style']} ${color(s['border-top-color'] ?? '', ds)}`)]);
  const rad = radius(s);
  if (rad !== '0px') sizeRows.push(['Radius', withToken(spec, 'border-radius', length(rad, root, 'radius', ds))]);
  for (const p of ['min-width', 'min-height', 'max-width'] as const) {
    const v = s[p];
    if (v && v !== 'auto' && v !== 'none' && v !== '0px') sizeRows.push([p, v]);
  }
  sizeRows.push(['Display', `${s.display ?? ''} · ${s['box-sizing'] ?? ''}`]);
  out.push('## Size & spacing', '', table(['Property', 'Value'], sizeRows), '');

  // Layout
  if (/flex|grid/.test(s.display ?? '')) {
    const rows: [string, string][] = [];
    if (/flex/.test(s.display!)) rows.push(['Direction', `${s['flex-direction']} · ${s['flex-wrap']}`]);
    if (/grid/.test(s.display!)) rows.push(['Columns', s['grid-template-columns'] ?? '']);
    rows.push(['Justify', s['justify-content'] ?? ''], ['Align', s['align-items'] ?? '']);
    const gap = s['row-gap'] === s['column-gap'] ? s['row-gap'] ?? 'normal' : `${s['row-gap']} ${s['column-gap']}`;
    if (gap !== 'normal' && gap !== '0px') rows.push(['Gap', withToken(spec, 'gap', length(gap, root, 'spacing', ds))]);
    rows.push(['Children', `${spec.children.count}${spec.children.icon ? ' · has icon' : ''}`]);
    out.push('## Layout', '', table(['Property', 'Value'], rows), '');
  }

  // Typography
  if (spec.children.text || spec.text) {
    const family = (s['font-family'] ?? '').split(',')[0]!.replace(/["']/g, '').trim();
    const rows: [string, string][] = [
      ['Font', withToken(spec, 'font-family', `${family}${ds?.fonts.find((f) => f.family.toLowerCase().includes(family.toLowerCase())) ? ' (in system)' : ''}`)],
      ['Size', withToken(spec, 'font-size', length(s['font-size'] ?? '', root, 'fontSizes', ds))],
      ['Weight', withToken(spec, 'font-weight', s['font-weight'] ?? '')],
      ['Line height', withToken(spec, 'line-height', s['line-height'] ?? '')],
    ];
    if (s['letter-spacing'] && s['letter-spacing'] !== 'normal') rows.push(['Letter spacing', s['letter-spacing']]);
    if (s['text-transform'] && s['text-transform'] !== 'none') rows.push(['Transform', s['text-transform']]);
    if (s['text-decoration-line'] && s['text-decoration-line'] !== 'none') rows.push(['Decoration', s['text-decoration-line']]);
    out.push('## Typography', '', table(['Property', 'Value'], rows), '');
  }

  // Colour & effects
  const colorRows: [string, string][] = [];
  if (spec.children.text || spec.text) colorRows.push(['Text', withToken(spec, 'color', color(s.color ?? '', ds))]);
  colorRows.push(['Background', withToken(spec, 'background-color', color(s['background-color'] ?? '', ds))]);
  if (s['background-image'] && s['background-image'] !== 'none') colorRows.push(['Background image', s['background-image'].slice(0, 160)]);
  if (s['box-shadow'] && s['box-shadow'] !== 'none') colorRows.push(['Shadow', withToken(spec, 'box-shadow', s['box-shadow'])]);
  if (s.opacity && s.opacity !== '1') colorRows.push(['Opacity', s.opacity]);
  out.push('## Colour & effects', '', table(['Property', 'Value'], colorRows), '');

  // Tokens
  if (spec.vars.length) {
    out.push('## Tokens', '', 'CSS variables the component\'s rules use, resolved on this element.', '',
      table(['Property', 'Token → value'], spec.vars.map((d) => [d.prop, `\`${d.value}\` → ${displayResolved(d)}`])), '');
  }

  // States
  out.push('## States', '');
  if (spec.states.length) {
    for (const st of spec.states) {
      out.push(`### ${st.state}`, '', table(['Property', 'Value'], st.decls.map((d) => [d.prop, d.value.includes('var(') ? `\`${d.value}\` → ${displayResolved(d)}` : displayResolved(d)])), '');
    }
  } else {
    out.push('No :hover, :focus, :active or :disabled rules found in readable stylesheets (cross-origin sheets can\'t be read).', '');
  }
  const motion = s['transition-duration'] && !/^0s(, 0s)*$/.test(s['transition-duration']);
  if (motion || s.cursor === 'pointer') {
    out.push(`Interaction: ${[s.cursor === 'pointer' ? 'pointer cursor' : '', motion ? `transition ${s['transition-property']} · ${same(s['transition-duration']!)} · ${same(s['transition-timing-function']!)}` : ''].filter(Boolean).join(' · ')}`, '');
  }

  // Instances
  const inst = spec.instances;
  if (inst.count > 1) {
    out.push('## On this page', '', `${inst.count} instances.`, '');
    if (inst.sizes.length) out.push(`Sizes: ${inst.sizes.slice(0, 8).map(([sz, n]) => `${sz} (${n})`).join(' · ')}`, '');
    if (inst.variants.length) out.push(`Variant classes: ${inst.variants.slice(0, 10).map(([v, n]) => `\`${v}\` (${n})`).join(' · ')}`, '');
  }
  if (spec.text) out.push('## Content', '', `> ${spec.text}`, '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** "0.15s, 0.15s, 0.15s" -> "0.15s" (one value per transitioned property, usually all the same). */
function same(list: string): string {
  const parts = list.split(/,\s*(?![^()]*\))/);
  return parts.every((p) => p === parts[0]) ? parts[0]! : list;
}

function displayResolved(d: SpecDecl): string {
  const c = parseColor(d.resolved);
  if (c && /color|background|fill|stroke|border/.test(d.prop)) return c.a === 0 ? 'transparent' : toHex(c);
  return d.resolved || '(unset)';
}

/** File name for the spec, from the component name. */
export const specFileName = (spec: RawSpec) =>
  `spec-${(spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || spec.tag).slice(0, 40)}.md`;
