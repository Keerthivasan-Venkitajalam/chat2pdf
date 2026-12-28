import { diagramKind } from '../engine/diagram-kind';
import { type Translator, translator } from '../i18n';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from './types';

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

const ENGLISH = translator();

/** "All 24 messages", "12 of 24 messages", or a plain count with a warning when the start may be missing. */
export function messageCount(conv: Pick<Conversation, 'messages' | 'totalMessages' | 'incomplete'>, { t }: Translator = ENGLISH): string {
  const n = conv.messages.length;
  const count = n === 1 ? t('1 message') : t('{n} messages', { n });
  if (conv.incomplete) return t('{count} (the chat may be longer)', { count });
  if (conv.totalMessages && conv.totalMessages > n) return t('{n} of {total} messages', { n, total: conv.totalMessages });
  return n === 1 ? count : t('All {n} messages', { n });
}

/** The facts under a document's title: where the chat is from, its model, how much of it there is, and when. */
export function coverFacts(conv: Conversation, tr: Translator = ENGLISH, exported = new Date()): string[] {
  return [
    SOURCES[conv.source].name,
    conv.model,
    messageCount(conv, tr),
    conv.createdAt && tr.t('Started {date}', { date: formatDate(new Date(conv.createdAt), tr.locale) }),
    tr.t('Exported {date}', { date: formatDate(exported, tr.locale) }),
  ].filter((fact): fact is string => !!fact);
}

/** Who wrote a message, as the document names them. */
export const speaker = (m: Pick<Message, 'role'>, conv: Pick<Conversation, 'source'>, { t }: Translator = ENGLISH): string =>
  m.role === 'user' ? t('You') : SOURCES[conv.source].assistant;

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

/** English documents write dates as "21 Dec 2026", which no reader mistakes for another order. */
const dateLocale = (locale?: string) => (!locale || locale === 'en' ? 'en-GB' : locale);

export function formatTime(iso?: string, locale?: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleString(dateLocale(locale), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(d: Date, locale?: string): string {
  return d.toLocaleDateString(dateLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' });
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

/** Markdown as plain words: marks and link addresses go, "f(x)" and snake_case stay. */
function withoutMarkup(md: string): string {
  return md
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|>+|[-*+]|\|)\s+/gm, '')
    .replace(/(\*{1,3}|~~|`+)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(?<!\w)(_{1,3})(?=\S)(.+?)(?<=\S)\1(?!\w)/g, '$2')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/\s\|\s/g, ' ');
}

/** A one-line summary of a message, for bookmarks, contents and message pickers. */
export function messagePreview(m: Message, max = 70, { t }: Translator = ENGLISH): string {
  for (const b of m.blocks) {
    const text = b.type === 'markdown' || b.type === 'text' ? b.text : b.type === 'document' ? b.title : '';
    const clean = (b.type === 'markdown' ? withoutMarkup(text) : text).replace(/\s+/g, ' ').trim();
    if (clean) return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  }
  const first = m.blocks[0];
  return first?.type === 'image' ? t('Image') : first?.type === 'attachment' ? first.name : '…';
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

/** A canvas document's text without a leading heading that repeats its title, which most have. */
export function documentText(b: Extract<Block, { type: 'document' }>): string {
  const [first, rest] = b.content.trimStart().split(/\n([\s\S]*)/, 2);
  const heading = /^#{1,3}\s+(.*?)\s*#*\s*$/.exec(first)?.[1];
  return heading?.toLowerCase() === b.title.trim().toLowerCase() ? (rest ?? '') : b.content;
}

/** Languages written from right to left, among those documentLang() can tell. */
export const isRtl = (lang: string): boolean => lang === 'ar' || lang === 'he';

/**
 * Languages set with a ragged edge: without hyphenation, their long words leave wide holes in
 * justified lines.
 */
export const RAGGED_LANGS = new Set(['ar', 'he', 'hi', 'bn', 'pa', 'gu', 'ta', 'te', 'kn', 'ml', 'th', 'ko']);

/** Length as it looks: characters of East Asian scripts are twice as wide. */
export const visualLength = (s: string): number =>
  s.length + (s.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? []).length;

/** A question of a few lines at most, and nothing but words, which a look may set as a heading. */
export function isBrief(m: Message): boolean {
  const texts = m.blocks.flatMap((b) => (b.type === 'text' || b.type === 'markdown' ? [b.text.trim()] : []));
  if (!texts.length || texts.some((t) => t.split('\n').length > 4 || /^\s*(```|\||[-*+] |\d+[.)] |#|>|\$\$)/m.test(t))) return false;
  return texts.reduce((n, t) => n + visualLength(t), 0) <= 200;
}
