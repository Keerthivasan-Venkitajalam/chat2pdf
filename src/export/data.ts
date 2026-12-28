import { type Translator, translator } from '../i18n';
import { formatBytes, formatTime, hostname } from '../model/filter';
import { SOURCES, type Block, type Conversation, type ExportOptions } from '../model/types';

// Machine-readable and plain-text exports.

export const JSON_SCHEMA = 'https://chat2pdf.dev/schema/conversation-v1.json';

/**
 * The site-neutral conversation as JSON, the same shape for every site.
 * Images are embedded as base64 so the file stands alone.
 */
export function renderJson(conv: Conversation): Uint8Array {
  const assets = Object.fromEntries(
    Object.values(conv.assets).map((a) => [
      a.id,
      { id: a.id, name: a.name, mimeType: a.mimeType, width: a.width, height: a.height, base64: a.data?.length ? toBase64(a.data) : undefined, error: a.error },
    ]),
  );
  const out = {
    $schema: JSON_SCHEMA,
    exportedAt: new Date().toISOString(),
    exporter: 'Chat2PDF',
    id: conv.id,
    title: conv.title,
    source: conv.source,
    url: conv.url,
    model: conv.model,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    messages: conv.messages,
    assets,
  };
  return new TextEncoder().encode(`${JSON.stringify(out, null, 2)}\n`);
}

/** A plain-text transcript: easy to paste, search or feed to other tools. */
export function renderText(conv: Conversation, opts: ExportOptions): Uint8Array {
  const tr = translator(opts.locale);
  const lines: string[] = [conv.title, '='.repeat(Math.min(80, Math.max(3, conv.title.length))), ''];
  const meta = [SOURCES[conv.source].name, conv.model, conv.url].filter(Boolean).join(' · ');
  if (meta) lines.push(meta, '');
  for (const m of conv.messages) {
    const who = m.role === 'user' ? tr.t('You') : SOURCES[conv.source].assistant;
    const time = opts.includeTimestamps ? formatTime(m.createdAt, tr.locale) : undefined;
    lines.push(`${who}${time ? ` (${time})` : ''}:`, '');
    for (const b of m.blocks) lines.push(textBlock(b, conv, tr), '');
    lines.push('');
  }
  return new TextEncoder().encode(
    `${lines
      .join('\n')
      .replace(/\n{4,}/g, '\n\n\n')
      .trimEnd()}\n`,
  );
}

function textBlock(b: Block, conv: Conversation, { t, tm }: Translator): string {
  switch (b.type) {
    case 'markdown':
    case 'text':
      return b.text.trim();
    case 'code':
      return `${b.title ? `[${tm(b.title)}]\n` : ''}\`\`\`${b.language}\n${b.code.replace(/\n$/, '')}\n\`\`\``;
    case 'output':
      return `[${b.title ? tm(b.title) : t('Output')}]\n${b.text.replace(/\n$/, '')}`;
    case 'image': {
      const name = b.alt || conv.assets[b.assetId]?.name;
      return `[${name ? t('Image: {name}', { name }) : t('Image')}]${b.caption ? ` ${b.caption}` : ''}`;
    }
    case 'attachment':
      return `[${t('Attachment: {name}', { name: b.name })}${b.size ? `, ${formatBytes(b.size)}` : ''}]`;
    case 'reasoning':
      return `[${b.title ? tm(b.title) : t('Reasoning')}]\n${b.text.trim()}`;
    case 'document':
      return `[${b.title}]\n${b.content.trim()}`;
    case 'sources':
      return [`${t('Sources')}:`, ...b.items.map((s, i) => `  ${i + 1}. ${s.title} (${hostname(s.url)}) ${s.url}`)].join('\n');
    case 'notice':
      return `[${tm(b.text)}]`;
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
