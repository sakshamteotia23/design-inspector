// Runs in the content script (isolated world), except checkGlobals,
// which must be injected into the page's MAIN world, e.g.
// browser.scripting.executeScript({ target, world: "MAIN", func: checkGlobals, args: [paths] })

import type { PageSnapshot } from "../core/detect";

const MAX_ELEMENTS = 3000;

export function collect(req: {
  metaNames: string[];
  selectors: string[];
  cssVars: string[];
}, globals: string[]): PageSnapshot {
  const metas: Record<string, string[]> = {};
  for (const name of req.metaNames) {
    metas[name] = [...document.querySelectorAll(`meta[name="${name}" i]`)]
      .map((m) => m.getAttribute("content") ?? "");
  }

  // Resource URLs: performance entries catch fonts & CSS-loaded files; DOM catches the rest.
  const resources = new Set<string>();
  for (const e of performance.getEntriesByType("resource")) resources.add(e.name);
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => resources.add(s.src));
  document.querySelectorAll<HTMLLinkElement>("link[href]").forEach((l) => resources.add(l.href));

  const matchedSelectors = req.selectors.filter((sel) => {
    try { return document.querySelector(sel) !== null; } catch { return false; }
  });

  const classTokens = new Set<string>();
  const els = document.querySelectorAll("[class]");
  for (let i = 0; i < Math.min(els.length, MAX_ELEMENTS); i++) {
    els[i]!.classList.forEach((c) => classTokens.add(c));
  }

  const cssVars: Record<string, string> = {};
  const rootStyle = getComputedStyle(document.documentElement);
  const bodyStyle = document.body ? getComputedStyle(document.body) : rootStyle;
  for (const v of req.cssVars) {
    cssVars[v] = rootStyle.getPropertyValue(v) || bodyStyle.getPropertyValue(v);
  }

  return {
    origin: location.origin,
    metas,
    resources: [...resources],
    matchedSelectors,
    classTokens: [...classTokens],
    cssVars,
    globals,
  };
}

/** Inject into MAIN world. Returns the dotted paths that exist on window. */
export function checkGlobals(paths: string[]): string[] {
  return paths.filter((p) => {
    let o: any = window;
    for (const k of p.split(".")) {
      if (o == null || !(k in o)) return false;
      o = o[k];
    }
    return o !== undefined;
  });
}
