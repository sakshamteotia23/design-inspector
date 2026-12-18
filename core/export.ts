// Pure exporters: TokenSet -> W3C Design Tokens JSON, CSS variables, Tailwind v4 (@theme) & v3 (config).
import type { TokenSet } from './tokens';
import { toFigmaVariables } from './figma';

export type ExportFormat = 'w3c' | 'css' | 'tailwind4' | 'tailwind3' | 'figma';

export const FORMATS: Record<ExportFormat, { label: string; file: string; mime: string }> = {
  w3c: { label: 'Design Tokens JSON (W3C)', file: 'tokens.json', mime: 'application/json' },
  css: { label: 'CSS variables', file: 'tokens.css', mime: 'text/css' },
  tailwind4: { label: 'Tailwind v4 (@theme)', file: 'theme.css', mime: 'text/css' },
  tailwind3: { label: 'Tailwind v3 (config)', file: 'tailwind.config.js', mime: 'text/javascript' },
  figma: { label: 'Figma variables (plugin)', file: 'figma-variables.json', mime: 'application/json' },
};

/** Strips a group prefix from a token name: ("space-4", "space") -> "4". */
const key = (name: string, prefix: string) => name.replace(new RegExp(`^${prefix}-`), '') || name;
const header = (t: TokenSet) => `Extracted by Design Inspector from ${t.source}`;

/** Splits a CSS list on top-level commas (ignores commas inside rgba(...)). */
function splitTop(v: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of v) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** box-shadow string -> DTCG shadow value (object, or array for several layers). */
function shadowValue(v: string) {
  const layers = splitTop(v).map((layer) => {
    const color = /(rgba?\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]{3,8})/i.exec(layer)?.[1] ?? '#000000';
    const [offsetX = '0px', offsetY = '0px', blur = '0px', spread = '0px'] = layer.replace(color, '').match(/-?[\d.]+px/g) ?? [];
    return { color, offsetX, offsetY, blur, spread, ...(/\binset\b/.test(layer) ? { inset: true } : {}) };
  });
  return layers.length === 1 ? layers[0] : layers;
}

export function toW3C(t: TokenSet): string {
  const group = <T extends { name: string }>(items: T[], prefix: string, type: string, value: (x: T) => unknown, extra?: (x: T) => object) =>
    Object.fromEntries(items.map((x) => [key(x.name, prefix), { $type: type, $value: value(x), ...(extra?.(x) ?? {}) }]));
  const doc = {
    $description: header(t),
    color: group(t.colors, 'color', 'color', (c) => c.value, (c) => ({ $description: `${c.oklch} · used ${c.count}× · ${c.roles.join(', ')}` })),
    space: group(t.spacing.tokens, 'space', 'dimension', (s) => s.value),
    font: group(t.fonts, 'font', 'fontFamily', (f) => f.value),
    text: group(t.text, 'text', 'typography', (x) => ({
      fontFamily: x.family, fontSize: x.size, fontWeight: Number(x.weight) || x.weight,
      // DTCG lineHeight is a unitless multiplier of fontSize.
      lineHeight: x.lineHeight === 'normal' ? 1.2 : Math.round((parseFloat(x.lineHeight) / parseFloat(x.size)) * 1000) / 1000, letterSpacing: x.letterSpacing === 'normal' ? '0px' : x.letterSpacing,
    })),
    radius: group(t.radius, 'radius', 'dimension', (r) => r.value),
    shadow: group(t.shadows, 'shadow', 'shadow', (s) => shadowValue(s.value)),
    breakpoint: group(t.breakpoints, 'screen', 'dimension', (b) => b.value),
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

function cssLines(t: TokenSet, colorPrefix = '', spacePrefix = 'space') {
  const v = (name: string, value: string) => `  --${name}: ${value};`;
  return [
    '  /* Colour */', ...t.colors.map((c) => v(colorPrefix + key(c.name, 'color'), c.value)),
    `  /* Spacing (base ${t.spacing.base}px) */`, ...t.spacing.tokens.map((s) => v(`${spacePrefix}-${key(s.name, 'space')}`, s.value)),
    '  /* Typography */', ...t.fonts.map((f) => v(f.name, f.value)),
    ...t.text.flatMap((x) => [v(x.name, x.size), v(`${x.name}--line-height`, x.lineHeight), v(`${x.name}--font-weight`, x.weight)]),
    '  /* Radius */', ...t.radius.map((r) => v(r.name, r.value)),
    '  /* Shadow */', ...t.shadows.map((s) => v(s.name, s.value)),
  ];
}

export function toCSS(t: TokenSet): string {
  const bps = t.breakpoints.map((b) => `/* ${b.name}: ${b.value} (media queries can't use variables) */`);
  return `/* ${header(t)} */\n:root {\n${cssLines(t).join('\n')}\n}\n${bps.length ? '\n' + bps.join('\n') + '\n' : ''}`;
}

export function toTailwind4(t: TokenSet): string {
  // Tailwind v4 namespaces: --color-*, --spacing (base), --font-*, --text-*, --radius-*, --shadow-*, --breakpoint-*.
  const v = (name: string, value: string) => `  --${name}: ${value};`;
  const lines = [
    ...t.colors.map((c) => v(`color-${key(c.name, 'color')}`, c.value)),
    v('spacing', `${t.spacing.base / 16}rem`),
    ...t.fonts.map((f) => v(f.name, f.value)),
    ...t.text.flatMap((x) => [v(x.name, x.size), ...(x.lineHeight !== 'normal' ? [v(`${x.name}--line-height`, x.lineHeight)] : [])]),
    ...t.radius.map((r) => v(r.name, r.value)),
    ...t.shadows.map((s) => v(s.name, s.value)),
    ...t.breakpoints.map((b) => v(`breakpoint-${key(b.name, 'screen')}`, b.value)),
  ];
  return `/* ${header(t)} */\n@import "tailwindcss";\n\n@theme {\n${lines.join('\n')}\n}\n`;
}

export function toTailwind3(t: TokenSet): string {
  const obj = (entries: [string, unknown][]) => Object.fromEntries(entries);
  const theme = {
    extend: {
      colors: obj(t.colors.map((c) => [key(c.name, 'color'), c.value])),
      spacing: obj(t.spacing.tokens.map((s) => [key(s.name, 'space'), s.value])),
      fontFamily: obj(t.fonts.map((f) => [key(f.name, 'font'), f.value.split(',').map((x) => x.trim().replace(/^"|"$/g, ''))])),
      fontSize: obj(t.text.map((x) => [key(x.name, 'text'), x.lineHeight === 'normal' ? x.size : [x.size, { lineHeight: x.lineHeight }]])),
      borderRadius: obj(t.radius.map((r) => [key(r.name, 'radius'), r.value])),
      boxShadow: obj(t.shadows.map((s) => [key(s.name, 'shadow'), s.value])),
      screens: obj(t.breakpoints.map((b) => [key(b.name, 'screen'), b.value])),
    },
  };
  return `// ${header(t)}\n/** @type {import('tailwindcss').Config} */\nexport default {\n  theme: ${JSON.stringify(theme, null, 2).replace(/\n/g, '\n  ')},\n};\n`;
}

export function exportTokens(t: TokenSet, format: ExportFormat): string {
  switch (format) {
    case 'w3c': return toW3C(t);
    case 'css': return toCSS(t);
    case 'tailwind4': return toTailwind4(t);
    case 'tailwind3': return toTailwind3(t);
    case 'figma': return JSON.stringify(toFigmaVariables(t), null, 2) + '\n';
  }
}
