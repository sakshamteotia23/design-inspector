// Pure: where each font on a page comes from & its licence, when that can be known. Never guesses:
// a licence is only given for a known host (Google Fonts & its mirrors, Adobe Fonts…) or a known family (icon fonts).
import data from './font-licences.json';
import { firstFamily } from './design-system';

/** What the page reveals about one family (gathered in the browser). */
export interface RawFont {
  family: string;
  /** Text elements using it as their rendered font. 0 = loaded but not seen in text (e.g. icon fonts in ::before). */
  uses: number;
  rendered: 'web font' | 'installed' | 'system' | 'unknown';
  /** Font file URLs from readable @font-face rules for this family. */
  files: string[];
}
export interface FontEnv {
  pageUrl: string;
  /** Every stylesheet URL on the page (link, @import, resource timing). */
  sheets: string[];
  /** Font file URLs the page downloaded (resource timing). */
  fontFiles: string[];
}

export type FontSource =
  | 'Google Fonts' | 'Bunny Fonts' | 'Fontsource' | 'Adobe Fonts' | 'Font Awesome' | 'Monotype Fonts' | 'Hoefler&Co'
  | 'Self-hosted' | 'Other host' | 'System' | 'Installed' | 'Unknown';

export interface FontLicence {
  family: string;
  uses: number;
  source: FontSource;
  host?: string;
  /** Licence name, or "Unknown" when it can't be known from the page. */
  licence: string;
  licenceUrl?: string;
  evidence: string[];
  note?: string;
}

const LICENCES = {
  ofl: { name: 'SIL Open Font License 1.1', url: 'https://openfontlicense.org' },
  apache: { name: 'Apache License 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' },
  ufl: { name: 'Ubuntu Font Licence 1.0', url: 'https://ubuntu.com/legal/font-licence' },
} as const;
type LicenceId = keyof typeof LICENCES;

const index = new Map<string, LicenceId>();
for (const id of ['ofl', 'apache', 'ufl'] as const) for (const f of data[id]) index.set(f, id);

/** "Open Sans" / "open_sans" / "Inter Variable" -> "open-sans" / "inter" (Google Fonts ids). */
export const fontId = (family: string) => firstFamily(family).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Licence of a Google Fonts family, from the bundled list (npm google-font-metadata). */
export function googleLicence(family: string): LicenceId | null {
  return index.get(fontId(family)) ?? null;
}

/**
 * A Google Fonts family that a self-hosted name probably refers to: exact id, camelCase split ("GeistSans" ->
 * "geist-sans" -> "geist"), or a vendor prefix ("plexMono" -> "ibm-plex-mono"). Only used for a hint, never a licence.
 */
export function similarGoogleFamily(family: string): { id: LicenceId; name: string } | null {
  const raw = family.replace(/^["']|["']$/g, '').replace(/^__/, '').replace(/_[0-9a-f]{5,8}$/, '');
  const split = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  const ids = new Set<string>();
  for (const name of [raw, split]) {
    const id = fontId(name);
    if (!id) continue;
    ids.add(id);
    ids.add(id.replace(/-(variable|var|vf|web|regular)$/, ''));
    ids.add(id.replace(/-sans$/, '')); // Geist Sans is "geist" on Google Fonts
    ids.add(`ibm-${id}`);
  }
  for (const id of ids) {
    const lic = index.get(id);
    if (lic) return { id: lic, name: id.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ') };
  }
  return null;
}

type HostKind = Exclude<FontSource, 'System' | 'Installed' | 'Unknown'>;

export function classifyHost(url: string, pageUrl: string): { kind: HostKind; host: string } | null {
  let u: URL;
  try { u = new URL(url, pageUrl); } catch { return null; }
  if (u.protocol === 'data:') return { kind: 'Self-hosted', host: 'inline data: URL' };
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname;
  if (h === 'fonts.googleapis.com' || h === 'fonts.gstatic.com') return { kind: 'Google Fonts', host: h };
  if (h === 'fonts.bunny.net') return { kind: 'Bunny Fonts', host: h };
  if (/(^|\.)fontsource\.org$/.test(h) || (h === 'cdn.jsdelivr.net' && /\/(npm\/@fontsource|fontsource)\//.test(u.pathname))) return { kind: 'Fontsource', host: h };
  if (/(^|\.)typekit\.(net|com)$/.test(h)) return { kind: 'Adobe Fonts', host: h };
  if (/(^|\.)fontawesome\.com$/.test(h)) return { kind: 'Font Awesome', host: h };
  if (h === 'fast.fonts.net' || /(^|\.)fonts\.com$/.test(h)) return { kind: 'Monotype Fonts', host: h };
  if (/(^|\.)typography\.com$/.test(h)) return { kind: 'Hoefler&Co', host: h };
  let page: URL | null = null;
  try { page = new URL(pageUrl); } catch { /* ignore */ }
  const base = (x: string) => x.split('.').slice(-2).join('.');
  if (page && (h === page.hostname || base(h) === base(page.hostname))) return { kind: 'Self-hosted', host: h };
  return { kind: 'Other host', host: h };
}

/** Families named in a Google/Bunny Fonts CSS URL: css2?family=Inter:wght@400&family=Roboto+Mono, css?family=Lato|Open+Sans:400,700. */
export function familiesInCssUrl(url: string): string[] {
  let u: URL;
  try { u = new URL(url); } catch { return []; }
  return u.searchParams.getAll('family').flatMap((v) => v.split('|')).map((f) => f.split(':')[0]!.replace(/\+/g, ' ').trim()).filter(Boolean);
}

/** gstatic file path "/s/opensans/v40/…" -> "opensans" (Google strips spaces from the folder name). */
const gstaticSlug = (url: string) => /fonts\.gstatic\.com\/s\/([^/]+)\//.exec(url)?.[1] ?? null;
const squash = (family: string) => fontId(family).replace(/-/g, '');

/** Known families whose licence doesn't depend on the host. */
function knownFamily(family: string): { licence: string; url?: string; note: string } | null {
  const f = firstFamily(family);
  if (/^font ?awesome.*\bfree\b|^fontawesome$/.test(f) || /^font awesome \d+ brands$/.test(f)) return { licence: LICENCES.ofl.name, url: LICENCES.ofl.url, note: 'Font Awesome Free: fonts under OFL 1.1, icons CC BY 4.0.' };
  if (/^font ?awesome.*\bpro\b/.test(f)) return { licence: 'Font Awesome Pro (commercial)', note: 'Needs a Font Awesome Pro licence.' };
  if (/^material (icons|symbols)/.test(f)) return { licence: LICENCES.apache.name, url: LICENCES.apache.url, note: 'Google Material icons are Apache 2.0.' };
  return null;
}

const GOOGLE_LIKE = new Set<FontSource>(['Google Fonts', 'Bunny Fonts', 'Fontsource']);

export function fontLicences(fonts: RawFont[], env: FontEnv): FontLicence[] {
  // Which Google-style stylesheets name which families.
  const named = new Map<string, { kind: HostKind; host: string; url: string }>();
  let adobeKit: { host: string; url: string } | null = null;
  for (const sheet of env.sheets) {
    const c = classifyHost(sheet, env.pageUrl);
    if (!c) continue;
    if (c.kind === 'Google Fonts' || c.kind === 'Bunny Fonts') for (const f of familiesInCssUrl(sheet)) named.set(fontId(f), { ...c, url: sheet });
    if (c.kind === 'Adobe Fonts') adobeKit = { host: c.host, url: sheet };
  }
  const slugs = new Map<string, string>();
  for (const file of env.fontFiles) { const s = gstaticSlug(file); if (s) slugs.set(s, file); }

  return fonts.map((f): FontLicence => {
    const out: FontLicence = { family: f.family, uses: f.uses, source: 'Unknown', licence: 'Unknown', evidence: [] };
    const known = knownFamily(f.family);

    // 1. Where the font file comes from.
    let src: { kind: HostKind; host: string } | null = null;
    for (const file of f.files) {
      const c = classifyHost(file, env.pageUrl);
      if (c) { src = c; out.evidence.push(`@font-face src ${short(file)}`); break; }
    }
    if (!src) {
      const n = named.get(fontId(f.family));
      if (n) { src = n; out.evidence.push(`Stylesheet ${short(n.url)}`); }
    }
    if (!src) {
      const file = slugs.get(squash(f.family));
      if (file) { src = { kind: 'Google Fonts', host: 'fonts.gstatic.com' }; out.evidence.push(`Font file ${short(file)}`); }
    }
    if (!src && adobeKit && f.rendered === 'web font') {
      src = { kind: 'Adobe Fonts', host: adobeKit.host };
      out.evidence.push(`Adobe Fonts kit ${short(adobeKit.url)} is on the page & no other source serves this family`);
    }

    if (src) {
      out.source = src.kind;
      out.host = src.host;
    } else if (f.rendered === 'system') {
      out.source = 'System';
      out.evidence.push('Generic family: the OS picks the font');
    } else if (f.rendered === 'installed') {
      out.source = 'Installed';
      out.evidence.push('Not downloaded by the page: installed on this computer');
    } else if (f.rendered === 'web font') {
      out.evidence.push('Loaded web font, but its stylesheet is cross-origin & unreadable');
    }

    // 2. Licence.
    if (known) {
      out.licence = known.licence;
      out.licenceUrl = known.url;
      out.note = known.note;
    } else if (GOOGLE_LIKE.has(out.source)) {
      const id = googleLicence(f.family);
      if (id) {
        out.licence = LICENCES[id].name;
        out.licenceUrl = LICENCES[id].url;
        if (out.source !== 'Google Fonts') out.note = `${out.source} serves Google Fonts' open-source families.`;
      } else {
        out.note = 'Not in the bundled Google Fonts licence list.';
      }
    } else if (out.source === 'Adobe Fonts') {
      out.licence = 'Adobe Fonts subscription';
      out.licenceUrl = 'https://helpx.adobe.com/fonts/using/font-licensing.html';
      out.note = 'Licensed to the site through its Adobe account: not for reuse without your own subscription.';
    } else if (out.source === 'Monotype Fonts' || out.source === 'Hoefler&Co') {
      out.licence = `${out.source} (commercial)`;
      out.note = 'Web licence held by the site: not for reuse.';
    } else if (out.source === 'System') {
      out.licence = 'Comes with the OS';
    } else {
      const match = similarGoogleFamily(f.family);
      if (match) out.note = `Looks like Google Fonts' ${match.name} (${LICENCES[match.id].name}). If it's that font, that licence applies: check the files.`;
    }
    return out;
  });
}

function short(url: string): string {
  try {
    const u = new URL(url);
    const p = u.pathname.length > 40 ? `…${u.pathname.slice(-38)}` : u.pathname;
    return `${u.hostname}${p}`;
  } catch {
    return url.slice(0, 60);
  }
}
