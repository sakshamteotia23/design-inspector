// Pure: compares the same page rendered at several widths & lists the design values that change per breakpoint.

/** One element as rendered at one width (sampled in the browser). */
export interface ElSample {
  /** Structural path (tag & index among same-tag siblings, from <body>): the same element at every width. */
  sig: string;
  label: string;
  visible: boolean;
  text: boolean;
  fontSize: string;
  lineHeight: string;
  padding: string;
  /** Top & bottom only. */
  margin: string;
  gap: string;
  display: string;
  direction: string;
  columns: number;
}
export interface BpSample { width: number; els: (ElSample | null)[] }

export type BpKind = 'Font size' | 'Line height' | 'Padding' | 'Vertical margin' | 'Gap' | 'Grid columns' | 'Flex direction' | 'Display' | 'Visibility';
export interface BpChange { kind: BpKind; values: string[]; count: number; examples: string[] }
export interface BpScale { width: number; fontSizes: [string, number][]; spacing: [string, number][] }
export interface BpReport { widths: number[]; compared: number; changes: BpChange[]; scales: BpScale[] }

const KIND_ORDER: BpKind[] = ['Font size', 'Line height', 'Padding', 'Vertical margin', 'Gap', 'Grid columns', 'Flex direction', 'Display', 'Visibility'];
const MAX_CHANGES = 80;

const num = (v: string) => parseFloat(v) || 0;
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const sortPx = (m: Map<string, number>, min = 1): [string, number][] =>
  [...m.entries()].filter(([, n]) => n >= min).sort((a, b) => num(a[0]) - num(b[0]));

function props(e: ElSample): [BpKind, string][] {
  const out: [BpKind, string][] = [];
  if (e.text) out.push(['Font size', e.fontSize], ['Line height', e.lineHeight]);
  out.push(['Padding', e.padding], ['Vertical margin', e.margin]);
  if (/flex|grid/.test(e.display)) out.push(['Gap', e.gap]);
  if (/grid/.test(e.display)) out.push(['Grid columns', String(e.columns)]);
  if (/flex/.test(e.display)) out.push(['Flex direction', e.direction]);
  out.push(['Display', e.display]);
  return out;
}

export function diffBreakpoints(samples: BpSample[]): BpReport {
  const widths = samples.map((s) => s.width);
  // Match by structural path, not position: a single element that only exists at one width (a mobile menu,
  // a client-rendered banner) would otherwise misalign every element after it.
  const byPath = samples.map((s) => new Map(s.els.filter((e): e is ElSample => !!e).map((e) => [e.sig, e])));
  const groups = new Map<string, BpChange>();
  let compared = 0;
  const add = (kind: BpKind, values: string[], label: string) => {
    const key = `${kind}|${values.join('|')}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { kind, values, count: 0, examples: [] }));
    g.count++;
    if (g.examples.length < 3 && !g.examples.includes(label)) g.examples.push(label);
  };

  for (const path of byPath[0]!.keys()) {
    const row = byPath.map((m) => m.get(path));
    if (row.some((e) => !e)) continue;
    const els = row as ElSample[];
    compared++;
    const vis = els.map((e) => e.visible);
    if (vis.some((v) => v !== vis[0])) { add('Visibility', vis.map((v) => (v ? 'shown' : 'hidden')), els[0]!.label); continue; }
    if (!vis[0]) continue;
    const per = els.map(props);
    for (const [k, kind] of per[0]!.entries()) {
      const values = per.map((p) => p.find((x) => x[0] === kind[0])?.[1] ?? '');
      if (values.some((v) => v !== values[0])) add(kind[0], values, els[0]!.label);
    }
  }

  const scales: BpScale[] = samples.map((s) => {
    const sizes = new Map<string, number>();
    const spacing = new Map<string, number>();
    for (const e of s.els) {
      if (!e?.visible) continue;
      if (e.text) bump(sizes, e.fontSize);
      for (const v of [...e.padding.split(' '), ...e.margin.split(' '), ...(/flex|grid/.test(e.display) ? e.gap.split(' ') : [])]) {
        if (/^[\d.]+px$/.test(v) && num(v) > 0) bump(spacing, `${Math.round(num(v) * 100) / 100}px`);
      }
    }
    return { width: s.width, fontSizes: sortPx(sizes), spacing: sortPx(spacing, 2) };
  });

  const changes = [...groups.values()]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.count - a.count)
    .slice(0, MAX_CHANGES);
  return { widths, compared, changes, scales };
}

/** Token values used at one width but not another, e.g. font sizes only on desktop. */
export function scaleDiff(report: BpReport, key: 'fontSizes' | 'spacing'): { width: number; only: string[] }[] {
  const sets = report.scales.map((s) => new Set(s[key].map(([v]) => v)));
  return report.scales.map((s, i) => ({
    width: s.width,
    only: [...sets[i]!].filter((v) => sets.some((o, j) => j !== i && !o.has(v))).sort((a, b) => num(a) - num(b)),
  }));
}

/** Markdown summary of the report (for copying into a ticket). */
export function breakpointsMarkdown(r: BpReport, url: string): string {
  const lines = [`# Breakpoint changes`, '', `${url} at ${r.widths.map((w) => `${w}px`).join(', ')} · ${r.compared} elements compared`, ''];
  lines.push('## Type & spacing scale per width', '', `| | ${r.widths.map((w) => `${w}px`).join(' | ')} |`, `| --- |${r.widths.map(() => ' --- |').join('')}`);
  lines.push(`| Font sizes | ${r.scales.map((s) => s.fontSizes.map(([v]) => v).join(', ')).join(' | ')} |`);
  lines.push(`| Spacing | ${r.scales.map((s) => s.spacing.map(([v]) => v).join(', ')).join(' | ')} |`, '');
  lines.push('## What changes', '', `| Property | ${r.widths.map((w) => `${w}px`).join(' | ')} | Elements | Examples |`, `| --- |${r.widths.map(() => ' --- |').join('')} --- | --- |`);
  for (const c of r.changes) lines.push(`| ${c.kind} | ${c.values.join(' | ')} | ${c.count} | ${c.examples.map((e) => `\`${e}\``).join(', ')} |`);
  return lines.join('\n') + '\n';
}
