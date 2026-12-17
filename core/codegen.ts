// Pure: computed styles -> copyable CSS & Tailwind (v4 default theme) for one element (no DOM).
import { parseColor, toHex } from './color';

/** Designer-relevant computed values (camelCase CSS property -> value), plus the tag. */
export interface RawCode {
  tag: string;
  style: Record<string, string>;
}

export const CODE_PROPS = [
  'display', 'flexDirection', 'flexWrap', 'justifyContent', 'alignItems', 'gridTemplateColumns', 'gridTemplateRows', 'rowGap', 'columnGap',
  'width', 'height',
  'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform', 'color',
  'backgroundColor', 'backgroundImage',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopStyle', 'borderTopColor',
  'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius',
  'boxShadow', 'opacity',
] as const;

const INLINE_TAGS = new Set(['a', 'span', 'strong', 'em', 'b', 'i', 'code', 'small', 'label', 'img', 'svg', 'button', 'input', 'select', 'textarea']);
const px = (v: string | undefined) => parseFloat(v ?? '0') || 0;
const r2 = (n: number) => Math.round(n * 100) / 100;
const hex = (v: string) => { const c = parseColor(v); return c ? toHex(c) : v; };
const transparent = (v: string | undefined) => !v || v === 'transparent' || parseColor(v)?.a === 0;

type Four = [number, number, number, number];
const four = (s: Record<string, string>, pre: string, post = ''): Four =>
  ['Top', 'Right', 'Bottom', 'Left'].map((side) => px(s[`${pre}${side}${post}`])) as Four;
const short = ([t, r, b, l]: Four) =>
  t === r && r === b && b === l ? `${r2(t)}px` : t === b && r === l ? `${r2(t)}px ${r2(r)}px` : [t, r, b, l].map((v) => `${r2(v)}px`).join(' ');

const isFlex = (s: Record<string, string>) => /flex/.test(s.display ?? '');
const isGrid = (s: Record<string, string>) => /grid/.test(s.display ?? '');

// ---------- CSS ----------

export function toCssRules(raw: RawCode): string {
  const s = raw.style;
  const out: [string, string][] = [];
  const add = (p: string, v: string) => out.push([p, v]);

  if (s.display && !(s.display === 'block' && !INLINE_TAGS.has(raw.tag)) && !(s.display === 'inline' && INLINE_TAGS.has(raw.tag))) add('display', s.display);
  if (isFlex(s)) {
    if (s.flexDirection && s.flexDirection !== 'row') add('flex-direction', s.flexDirection);
    if (s.flexWrap && s.flexWrap !== 'nowrap') add('flex-wrap', s.flexWrap);
  }
  if (isGrid(s)) {
    if (s.gridTemplateColumns && s.gridTemplateColumns !== 'none') add('grid-template-columns', s.gridTemplateColumns);
    if (s.gridTemplateRows && s.gridTemplateRows !== 'none') add('grid-template-rows', s.gridTemplateRows);
  }
  if (isFlex(s) || isGrid(s)) {
    if (s.justifyContent && s.justifyContent !== 'normal') add('justify-content', s.justifyContent);
    if (s.alignItems && s.alignItems !== 'normal') add('align-items', s.alignItems);
    const rg = px(s.rowGap), cg = px(s.columnGap);
    if (rg || cg) add('gap', rg === cg ? `${r2(rg)}px` : `${r2(rg)}px ${r2(cg)}px`);
  }
  if (s.display !== 'inline') {
    if (s.width && s.width !== 'auto') add('width', `${r2(px(s.width))}px`);
    if (s.height && s.height !== 'auto') add('height', `${r2(px(s.height))}px`);
  }
  const m = four(s, 'margin'), p = four(s, 'padding');
  if (m.some(Boolean)) add('margin', short(m));
  if (p.some(Boolean)) add('padding', short(p));

  add('font-family', s.fontFamily ?? '');
  add('font-size', s.fontSize ?? '');
  if (s.fontWeight && s.fontWeight !== '400') add('font-weight', s.fontWeight);
  if (s.lineHeight && s.lineHeight !== 'normal') add('line-height', s.lineHeight);
  if (s.letterSpacing && s.letterSpacing !== 'normal' && px(s.letterSpacing) !== 0) add('letter-spacing', s.letterSpacing);
  if (s.textAlign && !['start', 'left'].includes(s.textAlign)) add('text-align', s.textAlign);
  if (s.textTransform && s.textTransform !== 'none') add('text-transform', s.textTransform);
  if (s.color) add('color', hex(s.color));

  if (!transparent(s.backgroundColor)) add('background-color', hex(s.backgroundColor!));
  if (s.backgroundImage && s.backgroundImage !== 'none') add('background-image', s.backgroundImage);
  const bw = four(s, 'border', 'Width');
  if (bw.some(Boolean) && s.borderTopStyle !== 'none') {
    const color = hex(s.borderTopColor ?? 'currentColor');
    if (bw.every((v) => v === bw[0])) add('border', `${r2(bw[0])}px ${s.borderTopStyle} ${color}`);
    else { add('border-width', short(bw)); add('border-style', s.borderTopStyle ?? 'solid'); add('border-color', color); }
  }
  const rad: Four = [px(s.borderTopLeftRadius), px(s.borderTopRightRadius), px(s.borderBottomRightRadius), px(s.borderBottomLeftRadius)];
  if (rad.some(Boolean)) add('border-radius', short(rad));
  if (s.boxShadow && s.boxShadow !== 'none') add('box-shadow', s.boxShadow);
  if (s.opacity && s.opacity !== '1') add('opacity', s.opacity);

  return out.filter(([, v]) => v).map(([k, v]) => `${k}: ${v};`).join('\n');
}

export function toCss(raw: RawCode): string {
  return `.${raw.tag}-copy {\n${toCssRules(raw).split('\n').map((l) => `  ${l}`).join('\n')}\n}`;
}

// ---------- Tailwind (v4 defaults: spacing 0.25rem = 4px at 16px root) ----------

const arb = (v: string) => v.trim().replace(/\s+/g, '_');
const space = (n: number) => { const q = n / 4; return Number.isInteger(q * 2) ? `${q}` : `[${r2(n)}px]`; };
const neg = (prefix: string, n: number) => `${n < 0 ? '-' : ''}${prefix}-${space(Math.abs(n))}`;

function sides(prefix: 'p' | 'm', [t, r, b, l]: Four): string[] {
  const c = (side: string, n: number) => (n ? [neg(`${prefix}${side}`, n)] : []);
  if (t === r && r === b && b === l) return c('', t);
  if (t === b && r === l) return [...c('y', t), ...c('x', r)];
  return [...c('t', t), ...c('r', r), ...c('b', b), ...c('l', l)];
}

const TEXT: Record<number, string> = { 12: 'xs', 14: 'sm', 16: 'base', 18: 'lg', 20: 'xl', 24: '2xl', 30: '3xl', 36: '4xl', 48: '5xl', 60: '6xl', 72: '7xl', 96: '8xl', 128: '9xl' };
const WEIGHT: Record<string, string> = { 100: 'thin', 200: 'extralight', 300: 'light', 400: 'normal', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'extrabold', 900: 'black' };
const RADIUS: Record<number, string> = { 2: 'xs', 4: 'sm', 6: 'md', 8: 'lg', 12: 'xl', 16: '2xl', 24: '3xl', 32: '4xl' };
const JUSTIFY: Record<string, string> = { 'flex-start': 'start', start: 'start', center: 'center', 'flex-end': 'end', end: 'end', 'space-between': 'between', 'space-around': 'around', 'space-evenly': 'evenly', stretch: 'stretch' };
const ALIGN: Record<string, string> = { 'flex-start': 'start', start: 'start', center: 'center', 'flex-end': 'end', end: 'end', baseline: 'baseline', stretch: 'stretch' };

export function toTailwind(raw: RawCode): string {
  const s = raw.style;
  const c: string[] = [];
  const d = s.display ?? '';
  if (d === 'flex' || d === 'inline-flex' || d === 'grid' || d === 'inline-grid' || d === 'inline-block') c.push(d);
  else if (d === 'none') c.push('hidden');
  else if (d === 'block' && INLINE_TAGS.has(raw.tag)) c.push('block');

  if (isFlex(s)) {
    const dir = { column: 'flex-col', 'row-reverse': 'flex-row-reverse', 'column-reverse': 'flex-col-reverse' }[s.flexDirection ?? ''];
    if (dir) c.push(dir);
    if (s.flexWrap === 'wrap') c.push('flex-wrap');
  }
  if (isGrid(s) && s.gridTemplateColumns && s.gridTemplateColumns !== 'none') {
    const cols = s.gridTemplateColumns.split(' ');
    c.push(cols.every((x) => x === cols[0]) ? `grid-cols-${cols.length}` : `grid-cols-[${arb(s.gridTemplateColumns)}]`);
  }
  if (isFlex(s) || isGrid(s)) {
    const j = JUSTIFY[s.justifyContent ?? ''];
    if (j) c.push(`justify-${j}`);
    const a = ALIGN[s.alignItems ?? ''];
    if (a) c.push(`items-${a}`);
    const rg = px(s.rowGap), cg = px(s.columnGap);
    if (rg && rg === cg) c.push(`gap-${space(rg)}`);
    else { if (cg) c.push(`gap-x-${space(cg)}`); if (rg) c.push(`gap-y-${space(rg)}`); }
  }
  if (d !== 'inline') {
    if (s.width && s.width !== 'auto') c.push(`w-[${r2(px(s.width))}px]`);
    if (s.height && s.height !== 'auto') c.push(`h-[${r2(px(s.height))}px]`);
  }
  c.push(...sides('m', four(s, 'margin')), ...sides('p', four(s, 'padding')));

  const family = (s.fontFamily ?? '').split(',')[0]?.trim().replace(/^["']|["']$/g, '');
  if (family) c.push(`font-['${arb(family)}']`);
  const size = r2(px(s.fontSize));
  if (size) c.push(TEXT[size] ? `text-${TEXT[size]}` : `text-[${size}px]`);
  if (s.fontWeight && s.fontWeight !== '400') c.push(WEIGHT[s.fontWeight] ? `font-${WEIGHT[s.fontWeight]}` : `font-[${s.fontWeight}]`);
  if (s.lineHeight && s.lineHeight !== 'normal') c.push(`leading-[${r2(px(s.lineHeight))}px]`);
  if (s.letterSpacing && s.letterSpacing !== 'normal' && px(s.letterSpacing)) c.push(`tracking-[${r2(px(s.letterSpacing))}px]`);
  const ta = s.textAlign ?? '';
  if (['center', 'right', 'end', 'justify'].includes(ta)) c.push(`text-${ta}`);
  if (s.textTransform && s.textTransform !== 'none') c.push({ uppercase: 'uppercase', lowercase: 'lowercase', capitalize: 'capitalize' }[s.textTransform] ?? '');
  if (s.color) c.push(`text-[${hex(s.color)}]`);

  if (!transparent(s.backgroundColor)) c.push(`bg-[${hex(s.backgroundColor!)}]`);
  if (s.backgroundImage && s.backgroundImage !== 'none') c.push(`bg-[${arb(s.backgroundImage)}]`);
  const bw = four(s, 'border', 'Width');
  if (bw.some(Boolean) && s.borderTopStyle !== 'none') {
    const w = (side: string, n: number) => (n === 1 ? `border${side}` : `border${side}-[${r2(n)}px]`);
    if (bw.every((v) => v === bw[0])) c.push(w('', bw[0]));
    else (['-t', '-r', '-b', '-l'] as const).forEach((side, i) => bw[i] && c.push(w(side, bw[i]!)));
    if (s.borderTopStyle && s.borderTopStyle !== 'solid') c.push(`border-${s.borderTopStyle}`);
    c.push(`border-[${hex(s.borderTopColor ?? 'currentColor')}]`);
  }
  const rad = [px(s.borderTopLeftRadius), px(s.borderTopRightRadius), px(s.borderBottomRightRadius), px(s.borderBottomLeftRadius)];
  if (rad.some(Boolean)) {
    const v = rad[0]!;
    if (rad.every((x) => x === v)) c.push(v >= 500 ? 'rounded-full' : RADIUS[v] ? `rounded-${RADIUS[v]}` : `rounded-[${r2(v)}px]`);
    else c.push(`rounded-[${rad.map((x) => `${r2(x)}px`).join('_')}]`);
  }
  if (s.boxShadow && s.boxShadow !== 'none') c.push(`shadow-[${arb(s.boxShadow)}]`);
  if (s.opacity && s.opacity !== '1') { const o = Math.round(parseFloat(s.opacity) * 100); c.push(o % 5 === 0 ? `opacity-${o}` : `opacity-[${s.opacity}]`); }
  return c.filter(Boolean).join(' ');
}

