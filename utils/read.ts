// Browser-side readers: turn an element's computed style into plain data for core/. Never modify the page.
import type { RawBox, Sides } from '@/core/box';
import type { RawColor } from '@/core/contrast';

const sides = (cs: CSSStyleDeclaration, prop: 'margin' | 'padding' | 'border'): Sides => {
  const get = (side: string) => parseFloat(cs.getPropertyValue(prop === 'border' ? `border-${side}-width` : `${prop}-${side}`)) || 0;
  return { top: get('top'), right: get('right'), bottom: get('bottom'), left: get('left') };
};

export function readBox(el: Element): RawBox {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return {
    rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    margin: sides(cs, 'margin'),
    border: sides(cs, 'border'),
    padding: sides(cs, 'padding'),
    boxSizing: cs.boxSizing,
    display: cs.display,
    tag: el.tagName.toLowerCase(),
    id: el.id,
    classes: [...el.classList],
  };
}

export function readColor(el: Element): RawColor {
  const cs = getComputedStyle(el);
  const backgrounds: string[] = [];
  let hasImageBg = false;
  for (let n: Element | null = el; n; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.backgroundImage !== 'none') hasImageBg = true;
    backgrounds.push(s.backgroundColor);
    const alpha = /rgba?\(.*[,/]\s*([\d.]+)\s*\)$/.exec(s.backgroundColor);
    if (s.backgroundColor !== 'transparent' && (!alpha || parseFloat(alpha[1]!) >= 1)) break; // opaque: stop
  }
  return {
    color: cs.color,
    backgrounds,
    hasImageBg,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    tag: el.tagName.toLowerCase(),
    text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
  };
}
