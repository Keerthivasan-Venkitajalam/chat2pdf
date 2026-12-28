import { strToU8, zipSync } from 'fflate';
import { type Translator, translator } from '../i18n';
import { fenceFor } from '../markdown/fences';
import { formatBytes, formatTime } from '../model/filter';
import { SOURCES, type Block, type Conversation, type ExportOptions } from '../model/types';
import { sniffImage } from '../engine/images';

export interface MarkdownResult {
  /** 'md' when the chat has no images, otherwise a 'zip' with an assets/ folder. */
  ext: 'md' | 'zip';
  mimeType: string;
  bytes: Uint8Array;
}

export async function renderMarkdown(conv: Conversation, opts: ExportOptions): Promise<MarkdownResult> {
  const tr = translator(opts.locale);
  const assetPaths = await bundleAssets(conv);
  const out: string[] = [];
  const yaml = (s: string) => JSON.stringify(s);
  out.push('---', `title: ${yaml(conv.title)}`, `source: ${SOURCES[conv.source].name}`);
  if (conv.url) out.push(`url: ${yaml(conv.url)}`);
  if (conv.model) out.push(`model: ${yaml(conv.model)}`);
  if (conv.createdAt) out.push(`created: ${conv.createdAt}`);
  // Tags make exported chats easy to find in Obsidian and similar note apps.
  out.push(`tags: [ai-chat, ${conv.source}]`, `exported: ${new Date().toISOString()}`, '---', '', `# ${conv.title}`, '');

  for (const m of conv.messages) {
    const who = m.role === 'user' ? tr.t('You') : SOURCES[conv.source].assistant;
    const time = opts.includeTimestamps ? formatTime(m.createdAt, tr.locale) : undefined;
    out.push(`## ${who}${time ? ` · ${time}` : ''}`, '');
    for (const b of m.blocks) out.push(block(b, assetPaths.paths, tr), '');
  }

  const md = `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
  if (!Object.keys(assetPaths.files).length) {
    return { ext: 'md', mimeType: 'text/markdown', bytes: strToU8(md) };
  }
  const zip = zipSync({ 'conversation.md': strToU8(md), ...assetPaths.files }, { level: 6 });
  return { ext: 'zip', mimeType: 'application/zip', bytes: zip };
}

function block(b: Block, paths: Record<string, string>, { t, tm }: Translator): string {
  switch (b.type) {
    case 'markdown':
      return b.text.trim();
    case 'text':
      // User text is verbatim; keep line breaks with Markdown hard breaks.
      return b.text
        .trim()
        .split('\n')
        .map((l) => l.replace(/\s+$/, ''))
        .join('  \n');
    case 'code': {
      const f = fenceFor(b.code);
      return `${b.title ? `*${tm(b.title)}*\n\n` : ''}${f}${b.language}\n${b.code.replace(/\n$/, '')}\n${f}`;
    }
    case 'output': {
      const f = fenceFor(b.text);
      return `${b.title ? `*${tm(b.title)}*\n\n` : ''}${f}text\n${b.text.replace(/\n$/, '')}\n${f}`;
    }
    case 'image': {
      const path = paths[b.assetId];
      const alt = (b.alt || t('Image')).replace(/[[\]\n]/g, ' ').trim();
      return path ? `![${alt}](${path})${b.caption ? `\n\n*${b.caption}*` : ''}` : `*[${t('Image not available: {name}', { name: alt })}]*`;
    }
    case 'attachment':
      return `📎 **${b.name}**${b.size ? ` (${formatBytes(b.size)})` : ''}`;
    case 'reasoning':
      return `<details>\n<summary>${escapeHtml(b.title ? tm(b.title) : t('Reasoning'))}</summary>\n\n${b.text.trim()}\n\n</details>`;
    case 'document': {
      if (!b.language) return `### ${b.title}\n\n${b.content.trim()}`;
      const f = fenceFor(b.content);
      return `### ${b.title}\n\n${f}${b.language}\n${b.content.replace(/\n$/, '')}\n${f}`;
    }
    case 'sources':
      return [`**${t('Sources')}**`, '', ...b.items.map((s, i) => `${i + 1}. [${s.title.replace(/[[\]]/g, '')}](${s.url})`)].join('\n');
    case 'notice':
      return `> *${tm(b.text)}*`;
  }
}

/** Writes each distinct image once (deduplicated by SHA-256) under assets/. */
async function bundleAssets(conv: Conversation): Promise<{ paths: Record<string, string>; files: Record<string, Uint8Array> }> {
  const paths: Record<string, string> = {};
  const files: Record<string, Uint8Array> = {};
  const byHash = new Map<string, string>();
  let n = 0;
  for (const asset of Object.values(conv.assets)) {
    if (!asset.data?.length) continue;
    const hash = await sha256(asset.data);
    let path = byHash.get(hash);
    if (!path) {
      const info = sniffImage(asset.data);
      const ext = info.format !== 'unknown' ? info.format : (asset.mimeType.split('/')[1] ?? 'bin').replace('jpeg', 'jpg');
      path = `assets/image-${String(++n).padStart(2, '0')}.${ext}`;
      byHash.set(hash, path);
      files[path] = asset.data;
    }
    paths[asset.id] = path;
  }
  return { paths, files };
}

async function sha256(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
