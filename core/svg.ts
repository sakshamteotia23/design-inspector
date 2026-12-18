// Pure: tidies SVG markup for reuse (string-based, no DOM). Keeps the drawing intact; drops editor cruft.

const EDITOR_NS = /\s+xmlns:(?:sodipodi|inkscape|sketch|serif|figma|dc|cc|rdf|xlink-unused)="[^"]*"/g;
const EDITOR_ATTR = /\s+(?:sodipodi|inkscape|sketch|serif|figma):[\w-]+="[^"]*"/g;

/**
 * Removes comments, XML prolog, doctype, <metadata>, editor namespaces & attributes, data-* attributes,
 * empty class/style attributes & whitespace between tags. Adds xmlns when missing so the file opens anywhere.
 */
export function cleanSvg(svg: string): string {
  let s = svg
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, '')
    .replace(/<(sodipodi|inkscape):[\w-]+[^>]*\/>/g, '')
    .replace(/<(sodipodi|inkscape):([\w-]+)[^>]*>[\s\S]*?<\/\1:\2>/g, '')
    .replace(EDITOR_NS, '')
    .replace(EDITOR_ATTR, '')
    .replace(/\s+data-[\w-]+="[^"]*"/g, '')
    .replace(/\s+(?:class|style)=""/g, '')
    .replace(/\s+xml:space="[^"]*"/g, '')
    .replace(/>\s+</g, '><')
    .trim();
  const open = /^<svg\b[^>]*>/.exec(s);
  if (open && !/\sxmlns="/.test(open[0])) s = s.replace(/^<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (open && /\sxlink:href=/.test(s) && !/\sxmlns:xlink="/.test(open[0])) s = s.replace(/^<svg\b/, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  return s;
}
