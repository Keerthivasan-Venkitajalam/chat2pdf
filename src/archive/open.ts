import { type ApiConversation, parseConversation, pointerId } from '../adapters/chatgpt/parse';
import { type ClaudeConversation, parseClaude } from '../adapters/claude/parse';
import { sniffImage } from '../engine/images';
import { conversationText, messagePreview } from '../model/filter';
import type { ChatSummary, Conversation } from '../model/types';
import { jsonItems } from './json-items';
import { type ArchiveFile, readZip } from './zip';

// The official data exports. Neither format is documented, but both have been stable for years:
//   ChatGPT  conversations.json, or conversations-000.json, -001.json …: the same tree of messages
//            the site's own API returns. Images and uploads are files named after their id,
//            anywhere in the ZIP. Some exports are ZIPs inside a ZIP.
//   Claude   conversations.json: a flat list of messages per chat. Uploaded files are only named.

export interface ArchiveChat extends ChatSummary {
  source: 'chatgpt' | 'claude';
  /** Number of messages. */
  messages: number;
  /** Everything said in the chat, for searching. */
  text: string;
}

export interface Archive {
  /** Most recent first. */
  chats: ArchiveChat[];
  /** Chats that could not be read. */
  unreadable: number;
  load(chat: ChatSummary): Promise<Conversation>;
}

const CONVERSATIONS = /(?:^|\/)conversations(?:[-_]\d+)?\.json$/i;
/** file-AbC123-photo.png and file_0000abcd-sanitized.png both start with the id that pointers use. */
const UPLOAD = /(?:^|\/)(file[-_][A-Za-z0-9]+)[^/]*$/;
const UNTITLED = /^(?:new chat|untitled(?: chat)?)?$/i;

/** A chat where it lies: its bytes in the conversations file, and the uploads that came with it. */
interface Place {
  json: Blob;
  start: number;
  end: number;
  uploads: Map<string, ArchiveFile>;
}

const blobOf = async (file: ArchiveFile) => new Response(await file.stream()).blob();

/** Lets the page draw and react. (Timers are slowed to one a second in a background tab; messages are not.) */
export const breathe = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });

function parseChat(text: string): Conversation | undefined {
  const raw = JSON.parse(text) as ApiConversation & ClaudeConversation;
  const conv = raw?.mapping ? parseConversation(raw) : raw?.chat_messages ? parseClaude(raw) : undefined;
  if (!conv) return undefined;
  // Many chats in an export have no title. Name those by their first question.
  if (UNTITLED.test((raw.title ?? raw.name ?? '').trim())) {
    const first = conv.messages.find((m) => m.role === 'user') ?? conv.messages[0];
    if (first) conv.title = messagePreview(first, 60);
  }
  return conv;
}

async function listFiles(input: File): Promise<ArchiveFile[]> {
  const magic = new Uint8Array(await input.slice(0, 4).arrayBuffer());
  if (!(magic[0] === 0x50 && magic[1] === 0x4b))
    return [{ name: input.name, size: input.size, stream: async () => input.stream() as ReadableStream<Uint8Array> }];
  const files = await readZip(input);
  if (files.some((f) => CONVERSATIONS.test(f.name))) return files;
  const inner: ArchiveFile[] = [];
  for (const f of files) if (/\.zip$/i.test(f.name)) inner.push(...(await readZip(await blobOf(f))));
  return [...files, ...inner];
}

/** Opens one or more export files (ZIPs, or conversations.json files taken out of one). */
export async function openArchive(inputs: File[], onProgress: (found: number, fraction: number) => void = () => {}): Promise<Archive> {
  const places = new Map<string, Place>();
  const chats = new Map<string, ArchiveChat>();
  let unreadable = 0;

  const files = (await Promise.all(inputs.map(listFiles))).flat();
  const uploads = new Map<string, ArchiveFile>();
  for (const f of files) {
    const id = UPLOAD.exec(f.name)?.[1];
    if (id && !uploads.has(id)) uploads.set(id, f);
  }
  // A file dropped on its own may have been renamed.
  const lists = files.filter((f) => CONVERSATIONS.test(f.name) || inputs.some((i) => i.name === f.name && /\.json$/i.test(f.name)));
  if (!lists.length) throw new Error('There are no chats in this file. Choose the ZIP that ChatGPT or Claude emailed you.');

  const total = lists.reduce((n, f) => n + f.size, 0) || 1;
  let before = 0;
  let last = performance.now();
  for (const file of lists) {
    const json = await blobOf(file);
    for await (const { start, end, text } of jsonItems(json.stream() as ReadableStream<Uint8Array>)) {
      let conv: Conversation | undefined;
      try {
        conv = parseChat(text);
      } catch {
        // one damaged chat should not hide the others
      }
      if (!conv?.id) unreadable++;
      else if (conv.messages.length) {
        // Two exports can hold the same chat; keep the newer copy.
        const updated = conv.updatedAt ?? conv.createdAt;
        const old = chats.get(conv.id);
        if (!old || (updated ?? '') >= (old.updated ?? '')) {
          chats.set(conv.id, {
            id: conv.id,
            title: conv.title,
            url: conv.url ?? '',
            updated,
            source: conv.source as ArchiveChat['source'],
            messages: conv.messages.length,
            text: conversationText(conv),
          });
          places.set(conv.id, { json, start, end, uploads });
        }
      }
      if (performance.now() - last > 60) {
        onProgress(chats.size, (before + end) / total);
        await breathe();
        last = performance.now();
      }
    }
    before += file.size;
  }
  if (!chats.size)
    throw new Error(unreadable ? 'The chats in this file are in a format this version cannot read.' : 'This export has no chats with messages in it.');

  return {
    chats: [...chats.values()].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '')),
    unreadable,
    async load(chat) {
      const place = places.get(chat.id);
      if (!place) throw new Error('This chat is not in the export.');
      const conv = parseChat(await place.json.slice(place.start, place.end).text())!;
      for (const asset of Object.values(conv.assets)) {
        if (asset.data || !asset.pointer) continue;
        const file = place.uploads.get(pointerId(asset.pointer).replace(/#.*$/, ''));
        if (!file) {
          asset.error = 'Not in the export';
          continue;
        }
        asset.data = new Uint8Array(await (await blobOf(file)).arrayBuffer());
        const { format } = sniffImage(asset.data);
        if (format !== 'unknown') asset.mimeType = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[format];
      }
      return conv;
    },
  };
}

/** The words of a query, ready to use in a regular expression. */
const searchWords = (query: string) =>
  query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** Cuts a text at every place the query matches: odd parts are the matches. */
export function splitMatches(text: string, query: string): string[] {
  const words = searchWords(query);
  return words.length ? text.split(new RegExp(`(${words.join('|')})`, 'iu')) : [text];
}

/** Chats where every word of the query occurs, in the title or in anything that was said. */
export function searchChats(chats: ArchiveChat[], query: string): Array<{ chat: ArchiveChat; excerpt?: string }> {
  const patterns = searchWords(query).map((w) => new RegExp(w, 'iu'));
  if (!patterns.length) return chats.map((chat) => ({ chat }));
  const hits: Array<{ chat: ArchiveChat; excerpt?: string }> = [];
  for (const chat of chats) {
    if (!patterns.every((p) => p.test(chat.text))) continue;
    // The text begins with the title. Quote the first word that the title does not already show.
    const said = patterns.find((p) => !p.test(chat.title));
    hits.push({ chat, excerpt: said && excerptAt(chat.text, said.exec(chat.text)!.index) });
  }
  return hits;
}

function excerptAt(text: string, at: number): string {
  const from = Math.max(0, at - 40);
  const cut = text.slice(from, at + 110).replace(/\s+/g, ' ');
  return (from ? `…${cut.replace(/^\S*\s/, '')}` : cut).trim();
}
