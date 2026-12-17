// Pure: box model & distance measurement from plain rects (no DOM).

export interface Rect { left: number; top: number; width: number; height: number }
export interface Sides { top: number; right: number; bottom: number; left: number }

export interface RawBox {
  rect: Rect;             // border box, viewport px
  margin: Sides;
  border: Sides;
  padding: Sides;
  boxSizing: string;
  display: string;
  tag: string;
  id: string;
  classes: string[];
}

export interface BoxInfo extends RawBox {
  content: { width: number; height: number };
  label: string;          // e.g. "div.card#hero"
  short: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function sidesText(s: Sides): string {
  const v = [s.top, s.right, s.bottom, s.left].map(r2);
  if (v.every((x) => x === v[0])) return `${v[0]}`;
  if (v[0] === v[2] && v[1] === v[3]) return `${v[0]} ${v[1]}`;
  return v.join(' ');
}

export function describeBox(raw: RawBox): BoxInfo {
  const content = {
    width: r2(raw.rect.width - raw.border.left - raw.border.right - raw.padding.left - raw.padding.right),
    height: r2(raw.rect.height - raw.border.top - raw.border.bottom - raw.padding.top - raw.padding.bottom),
  };
  const label = raw.tag + (raw.id ? `#${raw.id}` : '') + raw.classes.slice(0, 2).map((c) => `.${c}`).join('');
  return {
    ...raw,
    content,
    label,
    short: `${label} · ${r2(raw.rect.width)}×${r2(raw.rect.height)} · m ${sidesText(raw.margin)} · p ${sidesText(raw.padding)}`,
  };
}

/** A line to draw between two elements, in viewport px. */
export interface Segment { x1: number; y1: number; x2: number; y2: number; value: number }

/**
 * Distances between two border boxes, like Figma's Alt-hover:
 * - one inside the other: the 4 gaps from inner to outer edges;
 * - otherwise: the horizontal and/or vertical gap between them.
 */
export function measure(a: Rect, b: Rect): Segment[] {
  const A = { l: a.left, t: a.top, r: a.left + a.width, b: a.top + a.height };
  const B = { l: b.left, t: b.top, r: b.left + b.width, b: b.top + b.height };
  const inside = (i: typeof A, o: typeof A) => i.l >= o.l && i.r <= o.r && i.t >= o.t && i.b <= o.b;
  const seg = (x1: number, y1: number, x2: number, y2: number): Segment => ({ x1, y1, x2, y2, value: r2(Math.hypot(x2 - x1, y2 - y1)) });

  if (inside(A, B) || inside(B, A)) {
    const [i, o] = inside(A, B) ? [A, B] : [B, A];
    const cx = (i.l + i.r) / 2;
    const cy = (i.t + i.b) / 2;
    return [seg(cx, o.t, cx, i.t), seg(i.r, cy, o.r, cy), seg(cx, i.b, cx, o.b), seg(o.l, cy, i.l, cy)].filter((s) => s.value > 0);
  }

  const out: Segment[] = [];
  // Horizontal gap, drawn at the middle of the vertical overlap (or of the first box).
  const oy = Math.max(A.t, B.t) < Math.min(A.b, B.b) ? (Math.max(A.t, B.t) + Math.min(A.b, B.b)) / 2 : (A.t + A.b) / 2;
  if (B.l >= A.r) out.push(seg(A.r, oy, B.l, oy));
  else if (A.l >= B.r) out.push(seg(B.r, oy, A.l, oy));
  // Vertical gap, drawn at the middle of the horizontal overlap (or of the first box).
  const ox = Math.max(A.l, B.l) < Math.min(A.r, B.r) ? (Math.max(A.l, B.l) + Math.min(A.r, B.r)) / 2 : (A.l + A.r) / 2;
  if (B.t >= A.b) out.push(seg(ox, A.b, ox, B.t));
  else if (A.t >= B.b) out.push(seg(ox, B.b, ox, A.t));
  return out;
}
