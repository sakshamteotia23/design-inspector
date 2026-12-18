// Pure: ranks audit & design-system findings so the worst come first, and applies per-site dismissals. No DOM.
import type { AuditItem } from './audit';

export type Severity = 'high' | 'medium' | 'low';
export const SEVERITY_LABEL: Record<Severity, string> = { high: 'Must fix', medium: 'Should fix', low: 'Minor' };
const WEIGHT: Record<Severity, number> = { high: 3, medium: 2, low: 1 };

/**
 * Failing contrast blocks people from reading: high. Colours & fonts outside the system (or near-duplicates)
 * are visible drift: medium. Off-scale spacing, sizes & radii are usually a pixel or two: low.
 */
export function severity(it: AuditItem): Severity {
  if (it.kind === 'contrast') return 'high';
  if (it.query.kind === 'color' || it.query.kind === 'family') return 'medium';
  return 'low';
}

/** Stable id for dismissing an item on a site (survives re-runs; counts are left out). */
export const itemKey = (it: AuditItem) => `${it.kind}|${it.title}`;

export interface Ranked extends AuditItem { severity: Severity; key: string }

/** Severity first, then how often it occurs. */
export function rank(items: AuditItem[], dismissed: ReadonlySet<string> = new Set()): { items: Ranked[]; dismissed: number } {
  const all = items.map((it): Ranked => ({ ...it, severity: severity(it), key: itemKey(it) }));
  const kept = all.filter((it) => !dismissed.has(it.key));
  kept.sort((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity] || b.count - a.count);
  return { items: kept, dismissed: all.length - kept.length };
}

export function bySeverity(items: Ranked[]): [Severity, Ranked[]][] {
  return (['high', 'medium', 'low'] as const).map((s): [Severity, Ranked[]] => [s, items.filter((it) => it.severity === s)]).filter(([, l]) => l.length > 0);
}
