// Pure: TokenSet -> Figma variables JSON, read by the bundled Figma plugin (figma-plugin/). No API keys: the plugin
// runs in the user's own Figma file & creates local variables there.
import { parseColor } from './color';
import type { TokenSet } from './tokens';

export type FigmaType = 'COLOR' | 'FLOAT' | 'STRING';
export type FigmaScope = 'ALL_SCOPES' | 'ALL_FILLS' | 'STROKE_COLOR' | 'TEXT_FILL' | 'FRAME_FILL' | 'SHAPE_FILL' | 'GAP' | 'WIDTH_HEIGHT' | 'CORNER_RADIUS' | 'FONT_SIZE' | 'LINE_HEIGHT' | 'LETTER_SPACING' | 'FONT_FAMILY' | 'FONT_WEIGHT';
export interface FigmaColor { r: number; g: number; b: number; a: number }
export interface FigmaVariable {
  name: string;
  type: FigmaType;
  value: FigmaColor | number | string;
  scopes: FigmaScope[];
  description?: string;
}
export interface FigmaVariablesFile {
  format: 'design-inspector/figma-variables';
  version: 1;
  source: string;
  collection: string;
  mode: string;
  variables: FigmaVariable[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const strip = (name: string, prefix: string) => name.replace(new RegExp(`^${prefix}-`), '') || name;
/** Figma groups variables by "/" in the name. */
const path = (group: string, name: string) => `${group}/${name.replace(/\//g, '-')}`;

function figmaColor(v: string): FigmaColor | null {
  const c = parseColor(v);
  return c ? { r: r3(c.r / 255), g: r3(c.g / 255), b: r3(c.b / 255), a: r3(c.a) } : null;
}

export function toFigmaVariables(t: TokenSet): FigmaVariablesFile {
  let host = t.source;
  try { host = new URL(t.source).host; } catch { /* keep */ }
  const vars: FigmaVariable[] = [];
  for (const c of t.colors) {
    const value = figmaColor(c.value);
    if (value) vars.push({ name: path('color', strip(c.name, 'color')), type: 'COLOR', value, scopes: ['ALL_SCOPES'], description: `${c.value} · ${c.oklch} · used ${c.count}×${c.cssVar ? ` · var(${c.cssVar})` : ''}` });
  }
  for (const s of t.spacing.tokens) vars.push({ name: path('spacing', strip(s.name, 'space')), type: 'FLOAT', value: s.px, scopes: ['GAP', 'WIDTH_HEIGHT'], description: s.value });
  for (const r of t.radius) {
    const px = r.name === 'radius-full' ? 9999 : parseFloat(r.value);
    if (Number.isFinite(px)) vars.push({ name: path('radius', strip(r.name, 'radius')), type: 'FLOAT', value: px, scopes: ['CORNER_RADIUS'], description: r.value });
  }
  for (const f of t.fonts) {
    const family = (f.value.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
    if (family) vars.push({ name: path('font', strip(f.name, 'font')), type: 'STRING', value: family, scopes: ['FONT_FAMILY'], description: f.value });
  }
  for (const x of t.text) {
    const name = strip(x.name, 'text');
    const size = parseFloat(x.size);
    if (Number.isFinite(size)) vars.push({ name: `text/${name}/size`, type: 'FLOAT', value: size, scopes: ['FONT_SIZE'] });
    const weight = Number(x.weight);
    if (Number.isFinite(weight)) vars.push({ name: `text/${name}/weight`, type: 'FLOAT', value: weight, scopes: ['FONT_WEIGHT'] });
    const lh = parseFloat(x.lineHeight);
    if (Number.isFinite(lh)) vars.push({ name: `text/${name}/line-height`, type: 'FLOAT', value: lh, scopes: ['LINE_HEIGHT'] });
  }
  for (const b of t.breakpoints) {
    const px = parseFloat(b.value);
    if (Number.isFinite(px)) vars.push({ name: path('breakpoint', strip(b.name, 'screen')), type: 'FLOAT', value: px, scopes: ['WIDTH_HEIGHT'], description: b.value });
  }
  return { format: 'design-inspector/figma-variables', version: 1, source: t.source, collection: `${host} tokens`, mode: 'Default', variables: vars };
}
