// Pure matcher: no browser APIs, so it can move to a shared package for v2.

export type Signal =
  | { type: "meta"; name: string; pattern: string; weight: number }
  | { type: "selector"; value: string; weight: number }
  | { type: "resource"; pattern: string; weight: number }
  | { type: "sameOriginFont"; weight: number }
  | { type: "classPrefix"; prefix: string; min: number; weight: number }
  | { type: "classPattern"; pattern: string; min: number; weight: number }
  | { type: "cssVar"; name: string; weight: number }
  | { type: "global"; path: string; weight: number };

export interface Rule {
  id: string;
  name: string;
  category: string;
  why: string;
  signals: Signal[];
  implies?: string[];
  requires?: string[];
}

/** Everything the collector gathers from the page. */
export interface PageSnapshot {
  origin: string;
  metas: Record<string, string[]>;      // meta name -> contents
  resources: string[];                   // absolute URLs
  matchedSelectors: string[];            // selectors that matched (collector tests each rule selector)
  classTokens: string[];                 // unique class tokens (capped)
  cssVars: Record<string, string>;       // requested custom properties -> value
  globals: string[];                     // dotted paths that exist in MAIN world
}

export interface Detection {
  id: string;
  name: string;
  category: string;
  why: string;
  confidence: number;                    // 0-1
  evidence: string[];
}

const FONT_EXT = /\.(woff2?|ttf|otf)(\?|#|$)/i;
const THRESHOLD = 0.6;

function matchSignal(s: Signal, p: PageSnapshot): string | null {
  switch (s.type) {
    case "meta": {
      const re = new RegExp(s.pattern, "i");
      const hit = (p.metas[s.name] ?? []).find((c) => re.test(c));
      return hit ? `meta ${s.name}="${hit}"` : null;
    }
    case "selector":
      return p.matchedSelectors.includes(s.value) ? `element ${s.value}` : null;
    case "resource": {
      const re = new RegExp(s.pattern, "i");
      const hit = p.resources.find((u) => re.test(u));
      return hit ? `loads ${hit}` : null;
    }
    case "sameOriginFont": {
      const hit = p.resources.find((u) => FONT_EXT.test(u) && u.startsWith(p.origin));
      return hit ? `font file ${hit}` : null;
    }
    case "classPrefix": {
      const n = p.classTokens.filter((t) => t.startsWith(s.prefix)).length;
      return n >= s.min ? `${n} classes start with "${s.prefix}"` : null;
    }
    case "classPattern": {
      const re = new RegExp(s.pattern);
      const n = p.classTokens.filter((t) => re.test(t)).length;
      return n >= s.min ? `${n} classes match /${s.pattern}/` : null;
    }
    case "cssVar": {
      const v = p.cssVars[s.name];
      return v && v.trim() !== "" ? `CSS variable ${s.name}` : null;
    }
    case "global":
      return p.globals.includes(s.path) ? `window.${s.path}` : null;
  }
}

export function detect(rules: Rule[], page: PageSnapshot): Detection[] {
  const found = new Map<string, Detection>();

  for (const rule of rules) {
    let miss = 1;
    const evidence: string[] = [];
    for (const s of rule.signals) {
      const e = matchSignal(s, page);
      if (e) {
        miss *= 1 - s.weight;
        evidence.push(e);
      }
    }
    const confidence = 1 - miss;
    if (confidence >= THRESHOLD) {
      found.set(rule.id, { id: rule.id, name: rule.name, category: rule.category, why: rule.why, confidence, evidence });
    }
  }

  // Drop rules whose prerequisites were not detected.
  for (const rule of rules) {
    if (rule.requires && found.has(rule.id) && !rule.requires.every((r) => found.has(r))) {
      found.delete(rule.id);
    }
  }

  // Add implied technologies (e.g. Elementor -> WordPress).
  for (const d of [...found.values()]) {
    const rule = rules.find((r) => r.id === d.id);
    for (const imp of rule?.implies ?? []) {
      if (!found.has(imp)) {
        const r = rules.find((x) => x.id === imp);
        if (r) found.set(imp, { id: r.id, name: r.name, category: r.category, why: r.why, confidence: d.confidence * 0.9, evidence: [`implied by ${d.name}`] });
      }
    }
  }

  return [...found.values()].sort((a, b) => a.category.localeCompare(b.category) || b.confidence - a.confidence);
}

/** Lists what the collector must look up, derived from the rules. */
export function requirements(rules: Rule[]) {
  const sigs = rules.flatMap((r) => r.signals);
  return {
    metaNames: [...new Set(sigs.flatMap((s) => (s.type === "meta" ? [s.name] : [])))],
    selectors: [...new Set(sigs.flatMap((s) => (s.type === "selector" ? [s.value] : [])))],
    cssVars: [...new Set(sigs.flatMap((s) => (s.type === "cssVar" ? [s.name] : [])))],
    globals: [...new Set(sigs.flatMap((s) => (s.type === "global" ? [s.path] : [])))],
  };
}
