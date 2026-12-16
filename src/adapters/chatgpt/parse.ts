import type { Asset, Block, Conversation, Message, SourceLink } from '../../model/types';
import { splitFences } from '../../markdown/fences';
import { cite, genUiToMarkdown, type RefResolver, refIndex, stampComponents, type WebImage } from './genui';

// Loose typings for the parts of chatgpt.com's /backend-api/conversation/{id}
// payload we read. Everything is optional: the schema is undocumented and
// changes without notice, so the parser must degrade rather than throw.
export interface ApiConversation {
  title?: string;
  create_time?: number;
  update_time?: number;
  mapping?: Record<string, ApiNode>;
  current_node?: string;
  conversation_id?: string;
  id?: string;
  default_model_slug?: string;
}

interface ApiNode {
  id: string;
  message?: ApiMessage | null;
  parent?: string | null;
  children?: string[];
}

interface ApiMessage {
  id: string;
  author?: { role?: string; name?: string | null };
  create_time?: number | null;
  content?: ApiContent;
  recipient?: string;
  metadata?: Record<string, any>;
}

type ApiContent = { content_type?: string; [key: string]: any };

type RawRole = 'user' | 'assistant' | 'tool' | 'system';

interface Draft {
  role: 'user' | 'assistant';
  id: string;
  model?: string;
  createdAt?: string;
  blocks: Block[];
}

const iso = (t?: number | null) => (typeof t === 'number' && t > 0 ? new Date(t * 1000).toISOString() : undefined);

/** Follows parent links from the selected leaf, so only the branch the user is viewing is exported. */
export function activePath(conv: ApiConversation): ApiNode[] {
  const mapping = conv.mapping ?? {};
  let id = conv.current_node && mapping[conv.current_node] ? conv.current_node : undefined;
  if (!id) {
    // No pointer: take the newest leaf.
    const leaves = Object.values(mapping).filter((n) => !n.children?.length);
    leaves.sort((a, b) => (a.message?.create_time ?? 0) - (b.message?.create_time ?? 0));
    id = leaves.at(-1)?.id;
  }
  const path: ApiNode[] = [];
  const seen = new Set<string>();
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    path.push(mapping[id]);
    id = mapping[id].parent ?? undefined;
  }
  return path.reverse();
}

export function parseConversation(conv: ApiConversation, url?: string): Conversation {
  const assets: Record<string, Asset> = {};
  const drafts: Draft[] = [];
  let reasoningTitle: string | undefined;
  const path = activePath(conv);
  // Citations in layout markup (<Cite refs={["turn0search3"]}/>) point at search results
  // recorded anywhere in the chat, usually on the tool messages before the answer.
  const resolve = refIndex(path.map((n) => n.message?.metadata));
  const assistantText = (text: string, meta: Record<string, any>) => answerBlocks(text, meta, resolve, assets);

  for (const node of path) {
    const msg = node.message;
    if (!msg?.content) continue;
    const meta = msg.metadata ?? {};
    if (meta.is_visually_hidden_from_conversation || meta.is_redacted) continue;
    const rawRole = (msg.author?.role ?? 'assistant') as RawRole;
    if (rawRole === 'system') continue;

    const role: Draft['role'] = rawRole === 'user' ? 'user' : 'assistant';
    const blocks: Block[] = [];
    const content = msg.content;
    const type = content.content_type ?? 'text';
    const toolCall = rawRole === 'assistant' && msg.recipient && msg.recipient !== 'all';

    switch (type) {
      case 'text': {
        const text = joinParts(content.parts);
        if (!text.trim()) break;
        if (role === 'user') blocks.push(...userText(text));
        else if (toolCall) blocks.push(...toolCallBlocks(msg.recipient!, text));
        else if (rawRole === 'tool') blocks.push(...toolResult(msg, text));
        else blocks.push(...assistantText(text, meta));
        break;
      }
      case 'multimodal_text': {
        for (const part of content.parts ?? []) {
          if (typeof part === 'string') {
            if (part.trim()) blocks.push(...(role === 'user' ? userText(part) : assistantText(part, meta)));
          } else if (part?.content_type === 'image_asset_pointer' && part.asset_pointer) {
            // Uploads carry their file name in the message's attachment list.
            const upload = (meta.attachments ?? []).find((a: any) => a.id === pointerId(part.asset_pointer));
            const asset = registerAsset(assets, part.asset_pointer, { ...part, ...upload });
            const prompt = part.metadata?.dalle?.prompt;
            blocks.push({ type: 'image', assetId: asset.id, alt: prompt ?? asset.name });
          } else if (part?.content_type === 'audio_transcription' && part.text) {
            blocks.push(...(role === 'user' ? userText(part.text) : assistantText(part.text, meta)));
          }
        }
        break;
      }
      case 'code': {
        const recipient = msg.recipient ?? '';
        if (recipient && recipient !== 'all' && recipient !== 'python') {
          blocks.push(...toolCallBlocks(recipient, content.text ?? ''));
        } else if (content.text?.trim()) {
          const lang = normalizeLang(content.language) || (recipient === 'python' ? 'python' : '');
          blocks.push({
            type: 'code',
            language: lang,
            code: content.text,
            title: recipient === 'python' ? 'Code interpreter' : toolLabel(recipient),
            tool: true,
          });
        }
        break;
      }
      case 'execution_output': {
        if (content.text?.trim()) blocks.push({ type: 'output', text: content.text, title: 'Output', tool: true });
        for (const m of meta.aggregate_result?.messages ?? []) {
          if (m?.message_type === 'image' && m.image_url) {
            const asset = registerAsset(assets, m.image_url, m);
            blocks.push({ type: 'image', assetId: asset.id, alt: 'Chart' });
          }
        }
        break;
      }
      case 'thoughts': {
        const text = (content.thoughts ?? [])
          .map((t: any) => [t.summary && `**${t.summary}**`, t.content].filter(Boolean).join('\n\n'))
          .filter(Boolean)
          .join('\n\n');
        if (text.trim()) blocks.push({ type: 'reasoning', text });
        break;
      }
      case 'reasoning_recap':
        reasoningTitle = typeof content.content === 'string' ? content.content : undefined;
        break;
      case 'tether_quote':
        if (content.text?.trim()) {
          blocks.push({
            type: 'output',
            title: `Quoted from ${content.title || content.domain || content.url || 'a web page'}`,
            text: content.text,
            tool: true,
          });
        }
        break;
      case 'tether_browsing_display':
      case 'user_editable_context':
      case 'model_editable_context':
        break;
      case 'system_error':
        blocks.push({ type: 'notice', text: `Error: ${content.text ?? content.name ?? 'unknown'}` });
        break;
      default: {
        const text = joinParts(content.parts) || content.text || '';
        if (text.trim()) blocks.push(...(role === 'user' ? userText(text) : assistantText(text, meta)));
        else blocks.push({ type: 'notice', text: `Unsupported content (${type})`, tool: true });
      }
    }

    // Non-image uploads are listed; images already arrived as asset pointers.
    if (rawRole === 'user') {
      const shown = new Set(Object.values(assets).map((a) => a.pointer && pointerId(a.pointer)));
      for (const att of meta.attachments ?? []) {
        if (shown.has(att.id)) continue;
        if (String(att.mime_type ?? '').startsWith('image/')) {
          const asset = registerAsset(assets, `file-service://${att.id}`, att);
          blocks.push({ type: 'image', assetId: asset.id, alt: att.name });
        } else {
          blocks.push({ type: 'attachment', name: att.name ?? 'file', mimeType: att.mime_type, size: att.size });
        }
      }
    }

    if (!blocks.length) continue;

    // Attach the "Thought for 12s" recap to the reasoning that preceded it.
    if (reasoningTitle) {
      const last = drafts.at(-1);
      const r = last?.blocks.findLast((b) => b.type === 'reasoning') as Extract<Block, { type: 'reasoning' }> | undefined;
      if (r && !r.title) r.title = reasoningTitle;
      reasoningTitle = undefined;
    }

    const last = drafts.at(-1);
    // A ChatGPT reply spans several API messages (tool calls, tool results,
    // the answer). Merge consecutive non-user messages into one turn.
    if (last && last.role === role && role === 'assistant') {
      last.blocks.push(...blocks);
      last.model ??= meta.model_slug;
    } else {
      drafts.push({ role, id: msg.id, model: meta.model_slug, createdAt: iso(msg.create_time), blocks });
    }
  }
  if (reasoningTitle) {
    const r = drafts.at(-1)?.blocks.findLast((b) => b.type === 'reasoning') as Extract<Block, { type: 'reasoning' }> | undefined;
    if (r && !r.title) r.title = reasoningTitle;
  }

  const messages: Message[] = drafts.map((d) => ({ ...d, blocks: mergeSources(d.blocks) }));
  const id = conv.conversation_id ?? conv.id ?? '';
  return {
    id,
    title: conv.title?.trim() || 'ChatGPT conversation',
    source: 'chatgpt',
    url: url ?? (id ? `https://chatgpt.com/c/${id}` : undefined),
    model: conv.default_model_slug ?? messages.find((m) => m.model)?.model,
    createdAt: iso(conv.create_time),
    updatedAt: iso(conv.update_time),
    messages,
    assets,
  };
}

function joinParts(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts.filter((p): p is string => typeof p === 'string').join('\n');
}

function userText(text: string): Block[] {
  return splitFences(text).map((seg) =>
    seg.kind === 'code' ? { type: 'code', language: normalizeLang(seg.lang), code: seg.text } : { type: 'text', text: seg.text },
  );
}

// Stands in for a web image inside converted Markdown until the answer is split into blocks.
// biome-ignore lint/suspicious/noControlCharactersInRegex: U+0001 brackets the placeholder; it never occurs in chat text.
const IMAGE_MARK = /\u0001img:(\d+)\u0001/;

function answerBlocks(text: string, meta: Record<string, any>, resolve: RefResolver, assets: Record<string, Asset>): Block[] {
  // Stamp layout tags before anything moves them: ChatGPT's results are keyed by position.
  const stamped = stampComponents(text, meta);
  const { text: referenced, sources } = applyContentReferences(stamped.text, meta, resolve);
  const found: Array<{ asset: Asset; img: WebImage }> = [];
  const image = (img: WebImage) => {
    const asset = registerAsset(assets, img.src, { name: img.title || img.alt || 'Image', mime_type: 'image/jpeg' });
    return `\u0001img:${found.push({ asset, img }) - 1}\u0001`;
  };
  const cleaned = genUiToMarkdown(referenced, resolve, sources, { component: stamped.lookup, results: stamped.results, image });
  const blocks: Block[] = [];
  const parts = cleaned.split(IMAGE_MARK);
  for (const [i, part] of parts.entries()) {
    if (i % 2 === 0) {
      if (part.trim()) blocks.push({ type: 'markdown', text: part });
      continue;
    }
    const { asset, img } = found[Number(part)];
    const from = img.page ? hostname(img.page) : '';
    // Small pictures (logos) keep their size and need no caption; larger ones say where they came from.
    const small = img.width !== undefined && img.width <= 160;
    const caption = small ? undefined : [img.title, from && `Image: ${from}`].filter(Boolean).join(' · ') || undefined;
    blocks.push({ type: 'image', assetId: asset.id, alt: img.alt, caption, ...(img.width ? { width: img.width } : {}) });
  }
  if (sources.length) blocks.push({ type: 'sources', items: sources });
  return blocks;
}

function toolResult(msg: ApiMessage, text: string): Block[] {
  const name = msg.author?.name ?? 'tool';
  // Web search and browsing results are noise in a transcript.
  if (/^(web|browser|bio|file_search|myfiles_browser)/.test(name)) return [];
  if (name.startsWith('canmore')) return [];
  return [{ type: 'output', title: toolLabel(name), text, tool: true }];
}

function toolCallBlocks(recipient: string, text: string): Block[] {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (recipient === 'canmore.create_textdoc' && json?.content) {
    const docType: string = json.type ?? 'document';
    const language = docType.startsWith('code/') ? normalizeLang(docType.slice(5)) : undefined;
    return [{ type: 'document', title: json.name ?? 'Canvas', language, content: json.content }];
  }
  if (recipient.startsWith('canmore.')) {
    return [{ type: 'notice', text: 'Edited the canvas document', tool: true }];
  }
  if (recipient.startsWith('dalle') || recipient.startsWith('t2uay3k') || recipient === 'image_gen') {
    return json?.prompt ? [{ type: 'notice', text: `Generating image: “${json.prompt}”`, tool: true }] : [];
  }
  if (/^(web|browser)/.test(recipient)) {
    const queries: string[] = [];
    for (const q of json?.search_query ?? json?.queries ?? []) queries.push(typeof q === 'string' ? q : q?.q);
    if (json?.query) queries.push(json.query);
    const list = queries.filter(Boolean);
    return [{ type: 'notice', text: list.length ? `Searched the web: ${list.join('; ')}` : 'Searched the web', tool: true }];
  }
  return [{ type: 'code', language: json ? 'json' : '', code: text, title: toolLabel(recipient), tool: true }];
}

function toolLabel(name: string): string {
  if (!name) return 'Tool';
  if (name === 'python') return 'Code interpreter';
  return `Tool: ${name}`;
}

const LANG_ALIASES: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  ts: 'typescript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  'c++': 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  rs: 'rust',
  kt: 'kotlin',
  md: 'markdown',
};

export function normalizeLang(lang?: string | null): string {
  const l = (lang ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (!l || l === 'unknown' || l === 'text' || l === 'plaintext') return '';
  return LANG_ALIASES[l] ?? l;
}

/** Asset pointers look like file-service://file-abc or sediment://file_abc. */
export function pointerId(pointer: string): string {
  return pointer.replace(/^[a-z-]+:\/\//, '');
}

function registerAsset(assets: Record<string, Asset>, pointer: string, info: any): Asset {
  // Web images are keyed by a hash of their address: ids end up in file names.
  const key = /^https?:/.test(pointer) ? `web-${hash(pointer)}` : pointerId(pointer);
  const existing = assets[key];
  if (existing) return existing;
  const asset: Asset = {
    id: key,
    name: info?.name ?? key,
    mimeType: info?.mime_type ?? 'image/png',
    pointer,
    width: info?.width ?? undefined,
    height: info?.height ?? undefined,
  };
  assets[key] = asset;
  return asset;
}

// Citation markers ChatGPT leaves in the raw text: private-use delimited
// tokens (citeturn0search3) and the older 【3†source】.
const PUA_MARKER = /[^]*/g;
const OLD_MARKER = /【\d+(?::\d+)?†[^】]*】/g;

export function applyContentReferences(
  text: string,
  meta: Record<string, any>,
  resolve: RefResolver = () => undefined,
): { text: string; sources: SourceLink[] } {
  const sources: SourceLink[] = [];
  const add = (title: unknown, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return;
    sources.push({ title: typeof title === 'string' && title.trim() ? title.trim() : hostname(url), url });
  };
  let out = text;
  const refs: any[] = Array.isArray(meta.content_references) ? meta.content_references : [];
  // Longest first so a marker that contains another isn't half-replaced.
  for (const ref of [...refs].sort((a, b) => (b.matched_text?.length ?? 0) - (a.matched_text?.length ?? 0))) {
    for (const item of ref.items ?? []) {
      add(item.title, item.url);
      for (const s of item.supporting_websites ?? []) add(s.title, s.url);
    }
    for (const s of ref.sources ?? []) add(s.title, s.url);
    if (ref.url) add(ref.title, ref.url);
    const matched: string | undefined = ref.matched_text;
    if (!matched || matched.trim() === '') continue;
    // Only citation markers are rewritten. Other references (client_defined_widget for a
    // Mermaid block, entities, products) point at text the answer still needs.
    const marker = /[\ue200-\ue2ff]|【/.test(matched);
    if (!marker && typeof ref.alt !== 'string' && !ref.items?.length) continue;
    let replacement = '';
    if (ref.type !== 'sources_footnote') {
      if (typeof ref.alt === 'string') replacement = ref.alt;
      else if (ref.items?.length && ref.items[0].url) {
        const first = ref.items[0];
        replacement = ` ([${(first.attribution || first.title || hostname(first.url)).replace(/[[\]]/g, '')}](${first.url}))`;
      }
    }
    out = out.split(matched).join(replacement);
  }
  for (const c of meta.citations ?? []) add(c?.metadata?.title, c?.metadata?.url);
  out = out
    .replace(PUA_MARKER, (marker) => puaMarker(marker, resolve, sources))
    .replace(OLD_MARKER, '')
    .replace(/[\ue200-\ue2ff]/g, '');
  return { text: out, sources: dedupe(sources) };
}

/**
 * A marker ChatGPT left unexplained in content_references: \\ue200kind\\ue202payload…\\ue201.
 * Entities (people, places, companies) keep their name, links their text, and citations
 * become links when the search results are on record; anything else is dropped.
 */
function puaMarker(marker: string, resolve: RefResolver, sources: SourceLink[]): string {
  const [kind = '', ...args] = marker.slice(1, -1).split('\ue202');
  if (kind === 'entity') {
    try {
      const value = JSON.parse(args.join('\ue202'));
      if (Array.isArray(value)) return String(value[1] ?? value[0] ?? '');
    } catch {
      return '';
    }
  }
  if (kind === 'url' && /^https?:\/\//.test(args[0] ?? '')) {
    const label = (args[1] || hostname(args[0])).replace(/[[\]]/g, '');
    return `[${label}](${args[0]})`;
  }
  if (kind === 'cite' || kind === 'filecite') return cite(args, { resolve, sources });
  return '';
}

function dedupe(items: SourceLink[]): SourceLink[] {
  const seen = new Set<string>();
  return items.filter((s) => {
    if (seen.has(s.url)) return false;
    seen.add(s.url);
    return true;
  });
}

function mergeSources(blocks: Block[]): Block[] {
  const items: SourceLink[] = [];
  const rest = blocks.filter((b) => {
    if (b.type !== 'sources') return true;
    items.push(...b.items);
    return false;
  });
  return items.length ? [...rest, { type: 'sources', items: dedupe(items) }] : rest;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
