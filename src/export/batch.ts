import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { type Translator, translator } from '../i18n';
import { fileNameFor, formatDate, isRtl } from '../model/filter';
import type { ChatSummary } from '../model/types';

/** One finished chat of a batch export. */
export interface BatchItem {
  chat: ChatSummary;
  filename: string;
  bytes: Uint8Array;
  notes: string[];
}

export interface Skipped {
  chat: ChatSummary;
  reason: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const day = (iso?: string) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : '');

/** "2026-12-10 Title.pdf", so files sort by date; repeated names get a number. */
function pathFor(item: BatchItem, taken: Set<string>): string {
  const dot = item.filename.lastIndexOf('.');
  const [base, ext] = [item.filename.slice(0, dot), item.filename.slice(dot)];
  const dated = [day(item.chat.updated), base].filter(Boolean).join(' ');
  let name = dated + ext;
  // Case-insensitive, as Windows and macOS file systems are.
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${dated} (${n})${ext}`;
  taken.add(name.toLowerCase());
  return name;
}

/**
 * A Markdown chat as a note of an Obsidian vault: `Chats/<date title>.md`, its images under
 * `attachments/<date title>/`, and its title as an alias so it can be linked by name.
 */
function addNote(files: Zippable, path: string, item: BatchItem): string {
  const base = path.replace(/\.(md|zip)$/, '');
  let md: string;
  if (item.filename.endsWith('.zip')) {
    const inner = unzipSync(item.bytes);
    const mdName = Object.keys(inner).find((n) => n.endsWith('.md')) ?? '';
    md = strFromU8(inner[mdName] ?? new Uint8Array());
    const folder = `attachments/${base}`;
    for (const [name, data] of Object.entries(inner)) if (name !== mdName) files[`${folder}/${name.replace(/^assets\//, '')}`] = data;
    const href = `../${folder.split('/').map(encodeURIComponent).join('/')}/`;
    md = md.replace(/\]\(assets\//g, `](${href}`);
  } else md = strFromU8(item.bytes);
  md = md.replace(/^---\ntitle: (.*)\n/, (all, title: string) => `${all}aliases: [${title}]\n`);
  const note = `Chats/${base}.md`;
  files[note] = strToU8(md);
  return note;
}

const isNote = (item: BatchItem) =>
  item.filename.endsWith('.md') || (item.filename.endsWith('.zip') && Object.keys(unzipSync(item.bytes)).some((n) => n.endsWith('.md')));

/**
 * One ZIP with every chat and an index page that links to them. Markdown chats are laid out as
 * an Obsidian vault: open the unpacked folder as a vault and every chat is a linked note.
 * The index and the names around the chats are in the language of `tr`.
 */
export function zipBatch(
  items: BatchItem[],
  skipped: Skipped[],
  site: string,
  now = new Date(),
  tr: Translator = translator(),
): { bytes: Uint8Array; filename: string } {
  const files: Zippable = {};
  const taken = new Set(['index.html']);
  const notes: Array<{ note: string; item: BatchItem }> = [];
  const rows = items.map((item) => {
    const path = pathFor(item, taken);
    let href = path;
    if (isNote(item)) {
      href = addNote(files, path, item);
      notes.push({ note: href.replace(/\.md$/, ''), item });
    } else if (item.filename.endsWith('.zip')) {
      // Markdown with images is a ZIP of its own; unpack it into a folder instead of nesting archives.
      const folder = path.slice(0, -4);
      const inner = unzipSync(item.bytes);
      for (const [name, data] of Object.entries(inner)) files[`${folder}/${name}`] = data;
      href = `${folder}/${Object.keys(inner).find((n) => n.endsWith('.md')) ?? ''}`;
    } else {
      // PDF and Word files are compressed already.
      files[path] = /\.(pdf|docx)$/.test(path) ? [item.bytes, { level: 0 }] : item.bytes;
    }
    const link = href.split('/').map(encodeURIComponent).join('/');
    return `<li><a href="${esc(link)}">${esc(item.chat.title)}</a><span>${esc([day(item.chat.updated), ...item.notes.map(tr.tm)].filter(Boolean).join(' · '))}</span></li>`;
  });
  const missed = skipped.map((s) => `<li><a href="${esc(s.chat.url)}">${esc(s.chat.title)}</a><span>${esc(tr.tm(s.reason))}</span></li>`);
  const title = tr.t('{site} chats', { site });
  const count = items.length === 1 ? tr.t('1 chat') : tr.t('{n} chats', { n: items.length });
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const summary = tr.t('{count}, exported {date} with Chat2PDF.', { count, date: formatDate(now, tr.locale) });
  files['index.html'] = strToU8(`<!doctype html>
<html lang="${tr.locale}"${isRtl(tr.locale) ? ' dir="rtl"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark;--fg:#1d1d1f;--muted:#6e6e73;--line:#e3e3e6;--link:#0066cc;--bg:#fff}
@media(prefers-color-scheme:dark){:root{--fg:#f5f5f7;--muted:#98989d;--line:#2c2c2e;--link:#2997ff;--bg:#000}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 -apple-system,BlinkMacSystemFont,Inter,"Segoe UI",system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:64px 24px}h1{font-size:36px;letter-spacing:-.03em;line-height:1.1;margin:0}h2{font-size:20px;margin:44px 0 4px}
p,span{color:var(--muted)}ul{list-style:none;padding:0;margin:24px 0 0}a,span{unicode-bidi:plaintext;text-align:start}li{display:grid;gap:2px;padding:14px 0;border-top:1px solid var(--line)}
a{color:var(--link);text-decoration:none;font-weight:500;overflow-wrap:anywhere}a:hover{text-decoration:underline}span{font-size:14px}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(summary)}</p><ul>${rows.join('')}</ul>
${missed.length ? `<h2>${esc(tr.t('Not exported'))}</h2><p>${esc(tr.t('These links open the originals.'))}</p><ul>${missed.join('')}</ul>` : ''}</main></body></html>
`);
  if (notes.length) {
    // The vault's home note, linking every chat by name.
    const lines = [
      '---',
      `tags: [ai-chat]`,
      `exported: ${date}`,
      '---',
      '',
      `# ${title}`,
      '',
      summary,
      '',
      ...notes.map(
        ({ note, item }) => `- [[${note}|${item.chat.title.replace(/[[\]|]/g, ' ')}]]${day(item.chat.updated) ? ` · ${day(item.chat.updated)}` : ''}`,
      ),
      ...(skipped.length
        ? ['', `## ${tr.t('Not exported')}`, '', ...skipped.map((s) => `- [${s.chat.title.replace(/[[\]]/g, ' ')}](${s.chat.url}): ${tr.tm(s.reason)}`)]
        : []),
      '',
    ];
    files[`${title}.md`] = strToU8(lines.join('\n'));
  }
  return { bytes: zipSync(files), filename: fileNameFor(`${title} ${date} (${count})`, 'zip') };
}
