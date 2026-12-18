// Browser-side: lists every image, SVG, icon & favicon on the page. Read-only.
import { cleanSvg } from '@/core/svg';

export type AssetKind = 'image' | 'svg' | 'icon' | 'background';
export interface Asset {
  kind: AssetKind;
  /** Absolute URL (or data: URL). Empty for inline SVG. */
  url: string;
  name: string;
  width?: number;
  height?: number;
  /** Cleaned markup for inline <svg> elements. */
  inline?: string;
}

const MAX = 600;

/** Largest candidate in a srcset ("a.jpg 480w, b.jpg 960w" -> b.jpg). */
function largest(srcset: string): string | null {
  let best: [string, number] | null = null;
  for (const part of srcset.split(/,\s+(?=\S)/)) {
    const [u, d = '1x'] = part.trim().split(/\s+/);
    const n = parseFloat(d) * (d.endsWith('x') ? 1000 : 1);
    if (u && (!best || n > best[1])) best = [u, n];
  }
  return best ? new URL(best[0], document.baseURI).href : null;
}

export function fileName(url: string, fallback: string): string {
  if (url.startsWith('data:')) return fallback;
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    return last.replace(/[^\w.-]+/g, '-').slice(-80) || fallback;
  } catch { return fallback; }
}

/** Inline <svg> as a standalone file: <use> references inlined, currentColor fixed to the rendered colour, size kept. */
function serializeSvg(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  for (const use of copy.querySelectorAll('use')) {
    const ref = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '';
    if (!ref.startsWith('#')) continue;
    const target = svg.ownerDocument.getElementById(ref.slice(1));
    if (!target) continue;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    for (const a of ['transform', 'fill', 'stroke', 'class']) { const v = use.getAttribute(a); if (v) g.setAttribute(a, v); }
    for (const c of target.childNodes) g.append(c.cloneNode(true));
    if (target.tagName.toLowerCase() === 'symbol' && target.getAttribute('viewBox') && !copy.getAttribute('viewBox')) copy.setAttribute('viewBox', target.getAttribute('viewBox')!);
    use.replaceWith(g);
  }
  const r = svg.getBoundingClientRect();
  if (!copy.getAttribute('width') && r.width) copy.setAttribute('width', String(Math.round(r.width)));
  if (!copy.getAttribute('height') && r.height) copy.setAttribute('height', String(Math.round(r.height)));
  const color = getComputedStyle(svg).color;
  return cleanSvg(copy.outerHTML.replace(/currentColor/gi, color));
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function collectAssets(): Asset[] {
  const out: Asset[] = [];
  const seen = new Set<string>();
  const add = (a: Asset) => {
    const key = a.url || a.inline!;
    if (seen.has(key) || out.length >= MAX) return;
    seen.add(key);
    out.push(a);
  };
  const abs = (u: string) => { try { return new URL(u, document.baseURI).href; } catch { return null; } };

  // Favicons & touch icons.
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel="mask-icon"], link[rel="shortcut icon"]')) {
    const u = abs(link.getAttribute('href') ?? '');
    if (u) add({ kind: 'icon', url: u, name: fileName(u, 'favicon') });
  }
  if (!out.some((a) => a.kind === 'icon')) add({ kind: 'icon', url: new URL('/favicon.ico', location.origin).href, name: 'favicon.ico' });

  // Social preview image.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[property="og:image"], meta[name="twitter:image"]')) {
    const u = abs(meta.content);
    if (u) add({ kind: 'image', url: u, name: fileName(u, 'og-image') });
  }

  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (const el of all) {
    if (out.length >= MAX) break;
    if (el instanceof HTMLImageElement) {
      const u = (el.srcset && largest(el.srcset)) || el.currentSrc || el.src;
      if (u) add({ kind: /\.svg(\?|#|$)/i.test(u) || u.startsWith('data:image/svg') ? 'svg' : 'image', url: u, name: fileName(u, 'image'), width: el.naturalWidth || undefined, height: el.naturalHeight || undefined });
      continue;
    }
    if (el instanceof HTMLSourceElement && el.srcset) {
      const u = largest(el.srcset);
      if (u) add({ kind: 'image', url: u, name: fileName(u, 'image') });
      continue;
    }
    if (el instanceof HTMLVideoElement && el.poster) { add({ kind: 'image', url: el.poster, name: fileName(el.poster, 'poster') }); }
    if (el instanceof SVGSVGElement) {
      if (!visible(el) || el.parentElement?.closest('svg')) continue;
      const markup = serializeSvg(el);
      if (markup.length > 40) {
        const label = el.getAttribute('aria-label') ?? el.closest('[aria-label]')?.getAttribute('aria-label') ?? el.querySelector('title')?.textContent ?? [...el.classList].find((c) => /icon|logo/.test(c)) ?? 'icon';
        const r = el.getBoundingClientRect();
        add({ kind: 'svg', url: '', inline: markup, name: `${label.toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'icon'}.svg`, width: Math.round(r.width), height: Math.round(r.height) });
      }
      continue;
    }
    if (el.closest('svg')) continue;
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none' && visible(el)) {
      for (const m of bg.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
        const u = abs(m[1]!);
        if (u) add({ kind: /\.svg(\?|#|$)/i.test(u) || u.startsWith('data:image/svg') ? 'svg' : 'background', url: u, name: fileName(u, 'background') });
      }
    }
  }
  return out;
}

/** Fetches one asset from the page's own context (same-origin cookies & CORS), for when the panel can't. */
export async function fetchFromPage(url: string): Promise<{ ok: true; type: string; b64: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { ok: true, type: res.headers.get('content-type') ?? '', b64: btoa(bin) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
