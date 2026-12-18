// Browser-side: which fonts the page uses & where their files come from (for licences). Read-only.
import type { FontEnv, RawFont } from '@/core/font-licence';
import { renderedFamily } from '@/utils/fonts';
import { walkRules } from '@/utils/read';

const MAX_ELEMENTS = 5000;
const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, '');

export function collectFonts(): { fonts: RawFont[]; env: FontEnv } {
  const fonts = new Map<string, RawFont>();
  const get = (family: string, rendered: RawFont['rendered']) => {
    const key = family.toLowerCase();
    let f = fonts.get(key);
    if (!f) fonts.set(key, (f = { family, uses: 0, rendered, files: [] }));
    return f;
  };

  // Rendered family of every visible text element.
  let seen = 0;
  for (const el of document.body ? document.body.querySelectorAll('*') : []) {
    if (seen >= MAX_ELEMENTS) break;
    if (![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    seen++;
    const r = renderedFamily(cs.fontFamily, cs.fontWeight, cs.fontStyle);
    if (!r.renderedFamily) continue;
    const family = r.renderedFamily.replace(/ \(system font\)$/, '');
    const rendered = r.renderedSource === 'web font' ? 'web font' : r.renderedSource === 'installed' ? 'installed' : r.renderedSource === 'system' ? 'system' : 'unknown';
    get(family, rendered).uses++;
  }

  // Loaded web fonts not seen in text (icon fonts in ::before, fonts only used on hover…).
  for (const face of document.fonts) {
    if (face.status === 'loaded') get(unquote(face.family), 'web font');
  }

  // @font-face src URLs from readable stylesheets.
  walkRules((rule, sheet) => {
    if (!(rule instanceof CSSFontFaceRule)) return;
    const family = unquote(rule.style.getPropertyValue('font-family'));
    const f = fonts.get(family.toLowerCase());
    if (!f) return;
    const base = sheet.href ?? document.baseURI;
    for (const m of rule.style.getPropertyValue('src').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
      try {
        const u = new URL(m[1]!, base).href;
        if (!f.files.includes(u) && f.files.length < 4) f.files.push(u);
      } catch { /* bad URL */ }
    }
  });

  const sheets = new Set<string>();
  for (const s of document.styleSheets) if (s.href) sheets.add(s.href);
  for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"], link[rel="preload"][as="style"]')) if (l.href) sheets.add(l.href);
  const fontFiles = new Set<string>();
  for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    if (/\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(e.name) || /fonts\.gstatic\.com|use\.typekit\.net\/af\//.test(e.name)) fontFiles.add(e.name);
    else if (/\.css(\?|$)|fonts\.googleapis\.com\/css|fonts\.bunny\.net\/css|use\.typekit\.net\/\w+\.css/.test(e.name)) sheets.add(e.name);
  }
  // Typekit also loads via a script (use.typekit.net/abc.js).
  for (const s of document.querySelectorAll<HTMLScriptElement>('script[src*="typekit"]')) sheets.add(s.src);

  return {
    fonts: [...fonts.values()].sort((a, b) => b.uses - a.uses),
    env: { pageUrl: location.href, sheets: [...sheets], fontFiles: [...fontFiles] },
  };
}
