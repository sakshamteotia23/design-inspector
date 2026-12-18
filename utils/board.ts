// Browser-side: what the moodboard keeps about an element (besides its picture). Read-only.
import type { BoardInfo } from '@/utils/messages';
import { codeFor } from '@/utils/overlay';
import { cssSelector, elLabel, textOf } from '@/utils/read';
import { parseColor, toHex } from '@/core/color';
import { renderedFamily } from '@/utils/fonts';

export function boardInfo(el: Element): BoardInfo {
  const r = el.getBoundingClientRect();
  const colors = new Set<string>();
  // Colours used in the element & its first descendants (text, background, border), most visible first.
  const nodes = [el, ...[...el.querySelectorAll('*')].slice(0, 200)];
  for (const n of nodes) {
    const cs = getComputedStyle(n);
    for (const v of [cs.backgroundColor, cs.color, parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopColor : '']) {
      const c = v ? parseColor(v) : null;
      if (c && c.a > 0.05) colors.add(toHex({ ...c, a: 1 }));
      if (colors.size >= 8) break;
    }
    if (colors.size >= 8) break;
  }
  const cs = getComputedStyle(el);
  const fam = renderedFamily(cs.fontFamily, cs.fontWeight, cs.fontStyle).renderedFamily ?? cs.fontFamily.split(',')[0]!;
  return {
    url: location.href,
    title: document.title,
    label: el.getAttribute('aria-label') || textOf(el).slice(0, 40) || elLabel(el),
    selector: cssSelector(el),
    width: Math.round(r.width),
    height: Math.round(r.height),
    colors: [...colors],
    font: `${fam.replace(/["']/g, '')} ${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight}`,
    css: codeFor(el).css,
  };
}
