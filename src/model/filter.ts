import { diagramKind } from '../engine/diagram-kind';
import type { Block, Conversation, ExportOptions, Message } from './types';

/** Applies the user's message choice and include/exclude options. Turns left empty are dropped. */
export function filterConversation(conv: Conversation, opts: ExportOptions): Conversation {
  const keep = (b: Block) => {
    if (b.type === 'reasoning') return opts.includeReasoning;
    if ('tool' in b && b.tool) return opts.includeToolCalls;
    return true;
  };
  const chosen = opts.messageIds?.length ? new Set(opts.messageIds) : undefined;
  const messages = conv.messages
    .filter((m) => !chosen || chosen.has(m.id))
    .filter((m) => opts.includeQuestions !== false || m.role !== 'user')
    .map((m) => ({ ...m, blocks: m.blocks.filter(keep) }))
    .filter((m) => m.blocks.length > 0);
  return { ...conv, messages, totalMessages: conv.totalMessages ?? conv.messages.length };
}

/** "All 24 messages", "12 of 24 messages", or a plain count with a warning when the start may be missing. */
export function messageCount(conv: Pick<Conversation, 'messages' | 'totalMessages' | 'incomplete'>): string {
  const n = conv.messages.length;
  const plural = (k: number) => `${k} message${k === 1 ? '' : 's'}`;
  if (conv.incomplete) return `${plural(n)} (the chat may be longer)`;
  if (conv.totalMessages && conv.totalMessages > n) return `${n} of ${plural(conv.totalMessages)}`;
  return n === 1 ? '1 message' : `All ${n} messages`;
}

/** All human-readable text in a conversation, for script detection. */
export function conversationText(conv: Conversation): string {
  const parts: string[] = [conv.title];
  for (const m of conv.messages) {
    for (const b of m.blocks) {
      if ('text' in b && typeof b.text === 'string') parts.push(b.text);
      if (b.type === 'code') parts.push(b.code);
      if (b.type === 'document') parts.push(b.title, b.content);
      if (b.type === 'sources') parts.push(...b.items.map((i) => i.title));
    }
  }
  return parts.join('\n');
}

export function formatBytes(n?: number): string {
  if (!n || n < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function formatTime(iso?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Safe file name from a chat title. */
export function fileNameFor(title: string, ext: string): string {
  const base = title
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are not allowed in file names.
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 100)
    .trim();
  return `${base || 'chat'}.${ext}`;
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** A one-line summary of a message, for bookmarks, contents and message pickers. */
export function messagePreview(m: Message, max = 70): string {
  for (const b of m.blocks) {
    const text = b.type === 'markdown' || b.type === 'text' ? b.text : b.type === 'document' ? b.title : '';
    const clean = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*_`>|~[\]()$\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean) return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  }
  const first = m.blocks[0];
  return first?.type === 'image' ? 'Image' : first?.type === 'attachment' ? first.name : '…';
}

/** The picture drawn for a Mermaid or SVG code block, if any. */
export function diagramAsset(conv: Conversation, lang: string | null | undefined, code: string) {
  if (!conv.diagrams || !diagramKind(lang, code)) return undefined;
  const id = conv.diagrams[code.trim()];
  const asset = id ? conv.assets[id] : undefined;
  return asset?.data?.length ? asset : undefined;
}

/** The main language of a conversation, by script (for screen readers and hyphenation). */
export function documentLang(conv: Conversation): string {
  const sample = conv.messages
    .flatMap((m) => m.blocks)
    .map((b) => (b.type === 'markdown' || b.type === 'text' ? b.text : ''))
    .join(' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .slice(0, 20000);
  const counts: Array<[string, RegExp]> = [
    ['ta', /\p{Script=Tamil}/gu],
    ['hi', /\p{Script=Devanagari}/gu],
    ['bn', /\p{Script=Bengali}/gu],
    ['te', /\p{Script=Telugu}/gu],
    ['kn', /\p{Script=Kannada}/gu],
    ['ml', /\p{Script=Malayalam}/gu],
    ['gu', /\p{Script=Gujarati}/gu],
    ['pa', /\p{Script=Gurmukhi}/gu],
    ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
    ['zh', /\p{Script=Han}/gu],
    ['ko', /\p{Script=Hangul}/gu],
    ['ar', /\p{Script=Arabic}/gu],
    ['he', /\p{Script=Hebrew}/gu],
    ['th', /\p{Script=Thai}/gu],
    ['ru', /\p{Script=Cyrillic}/gu],
    ['el', /\p{Script=Greek}/gu],
  ];
  const latin = (sample.match(/\p{Script=Latin}/gu) ?? []).length;
  let best = 'en';
  let bestN = latin;
  for (const [lang, re] of counts) {
    let n = (sample.match(re) ?? []).length;
    // Han characters are dense: a few hundred carry as much text as thousands of letters.
    if (lang === 'zh' || lang === 'ja') n *= 3;
    if (lang === 'ja' && n > 0) n += (sample.match(/\p{Script=Han}/gu) ?? []).length * 3;
    if (n > bestN) {
      best = lang;
      bestN = n;
    }
  }
  return best;
}
