// Pure: command palette search. No DOM.

/** An action the palette can run. `keys` is the direct shortcut, shown beside it. */
export interface Command { id: string; label: string; group: string; keys?: string }

/**
 * Fuzzy match: every query character must appear in order in "group label".
 * Scores word starts & runs of consecutive characters higher; null when it doesn't match.
 */
export function score(text: string, query: string): number | null {
  const t = text.toLowerCase();
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return 0;
  let s = 0;
  let from = 0;
  let prev = -2;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    const wordStart = i === 0 || /[\s:·/-]/.test(t[i - 1]!);
    s += 1 + (i === prev + 1 ? 3 : 0) + (wordStart ? 4 : 0) - Math.min(i - from, 10) * 0.1;
    prev = i;
    from = i + 1;
  }
  return s;
}

/** Commands matching the query, best first; keeps the given order for an empty query. */
export function rankCommands<T extends Command>(commands: T[], query: string): T[] {
  if (!query.trim()) return commands;
  return commands
    .map((c, i) => {
      // The label alone scores higher than a match that needs the group name.
      const own = score(c.label, query);
      const withGroup = score(`${c.group} ${c.label}`, query);
      const s = own !== null ? own + 2 : withGroup;
      return { c, i, s };
    })
    .filter((x): x is { c: T; i: number; s: number } => x.s !== null)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.c);
}
