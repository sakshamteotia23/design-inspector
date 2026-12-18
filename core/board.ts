// Pure: moodboard items & their export (Markdown index + a self-contained HTML board).

export interface BoardItem {
  id: string;
  url: string;
  title: string;
  label: string;
  selector: string;
  width: number;
  height: number;
  colors: string[];
  font: string;
  css: string;
  note: string;
  addedAt: string;
  /** Small preview as a data: URL (WebP or PNG). */
  image: string;
  /** File name inside the export zip. */
  file: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');
const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };

export function boardMarkdown(items: BoardItem[]): string {
  const out = [`# Moodboard`, '', `${items.length} item${items.length === 1 ? '' : 's'} from ${new Set(items.map((i) => host(i.url))).size} site(s)`, ''];
  for (const i of items) {
    out.push(`## ${i.label}`, '', `![${i.label}](images/${i.file})`, '',
      `- Source: [${host(i.url)}](${i.url}) · \`${i.selector}\` · ${i.width} × ${i.height} px`,
      `- Font: ${i.font}`,
      `- Colours: ${i.colors.map((c) => `\`${c}\``).join(' ')}`);
    if (i.note) out.push(`- Note: ${i.note}`);
    out.push('', '```css', i.css.trim(), '```', '');
  }
  return out.join('\n');
}

/** A single HTML file that opens anywhere: images inline, no scripts. */
export function boardHtml(items: BoardItem[]): string {
  const cards = items.map((i) => `<figure>
  <img src="${esc(i.image)}" alt="${esc(i.label)}">
  <figcaption>
    <strong>${esc(i.label)}</strong>
    <a href="${esc(safeUrl(i.url))}">${esc(host(i.url))}</a> · <code>${esc(i.selector)}</code> · ${i.width} × ${i.height}
    <span class="sw">${i.colors.map((c) => `<i style="background:${esc(c)}" title="${esc(c)}"></i>`).join('')}</span>
    <small>${esc(i.font)}</small>${i.note ? `\n    <p>${esc(i.note)}</p>` : ''}
  </figcaption>
</figure>`).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Moodboard</title>
<style>
body { margin: 0; padding: 32px; font: 14px/1.45 system-ui, -apple-system, sans-serif; color: #1d1f24; background: #f4f5f7; }
h1 { font-size: 20px; margin: 0 0 24px; }
main { columns: 280px; column-gap: 16px; }
figure { break-inside: avoid; margin: 0 0 16px; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgb(0 0 0 / .08); }
img { display: block; width: 100%; background: repeating-conic-gradient(#eee 0 25%, #fff 0 50%) 50% / 16px 16px; }
figcaption { padding: 10px 12px; display: grid; gap: 4px; font-size: 12px; color: #555; }
figcaption strong { font-size: 13px; color: #1d1f24; }
a { color: #2f6fd6; }
code { font: 11px ui-monospace, Menlo, monospace; overflow-wrap: anywhere; }
.sw { display: flex; gap: 4px; }
.sw i { width: 18px; height: 18px; border-radius: 4px; box-shadow: inset 0 0 0 1px rgb(0 0 0 / .1); }
p { margin: 4px 0 0; color: #1d1f24; }
</style></head>
<body><h1>Moodboard · ${items.length} items</h1>
<main>
${cards}
</main></body></html>
`;
}
