// Pure: flex/grid container description (no DOM).
export interface RawLayout {
  label: string;
  display: string;
  flexDirection: string;
  flexWrap: string;
  justifyContent: string;
  alignItems: string;
  rowGap: string;
  columnGap: string;
  gridTemplateColumns: string;
  gridTemplateRows: string;
  children: number;
}

export interface LayoutInfo extends RawLayout {
  kind: 'flex' | 'grid' | 'flow';
  gap: string;
  short: string;
}

const px = (v: string) => Math.round((parseFloat(v) || 0) * 100) / 100;

export function describeLayout(raw: RawLayout): LayoutInfo {
  const kind = /grid/.test(raw.display) ? 'grid' : /flex/.test(raw.display) ? 'flex' : 'flow';
  const rg = px(raw.rowGap), cg = px(raw.columnGap);
  const gap = !rg && !cg ? '0' : rg === cg ? `${rg}px` : `${rg}px row · ${cg}px column`;
  const parts =
    kind === 'flex' ? [`flex ${raw.flexDirection}`, raw.flexWrap !== 'nowrap' ? raw.flexWrap : '', `justify ${raw.justifyContent}`, `align ${raw.alignItems}`]
    : kind === 'grid' ? [`grid ${raw.gridTemplateColumns.split(' ').length} cols`, `align ${raw.alignItems}`]
    : ['normal flow'];
  return { ...raw, kind, gap, short: [raw.label, ...parts.filter(Boolean), `gap ${gap}`, `${raw.children} items`].join(' · ') };
}
