import { normalizeLang } from '../chatgpt/parse';
import { splitFences } from '../../markdown/fences';
import type { Asset, Block, Conversation, Message, SourceLink } from '../../model/types';

// Loose typings for claude.ai's /api/organizations/{org}/chat_conversations/{id}
// payload (tree=True, rendering_mode=messages). Undocumented; everything optional.
export interface ClaudeConversation {
  uuid?: string;
  name?: string;
  model?: string;
  created_at?: string;
  updated_at?: string;
  current_leaf_message_uuid?: string;
  chat_messages?: ClaudeMessage[];
}

interface ClaudeMessage {
  uuid: string;
  parent_message_uuid?: string;
  sender?: 'human' | 'assistant' | string;
  index?: number;
  created_at?: string;
  text?: string;
  content?: ClaudeBlock[];
  attachments?: Array<{ file_name?: string; file_size?: number; file_type?: string }>;
  files?: ClaudeFile[];
  files_v2?: ClaudeFile[];
}

interface ClaudeFile {
  file_kind?: string;
  file_uuid?: string;
  file_name?: string;
  preview_url?: string;
  thumbnail_url?: string;
  preview_asset?: { url?: string };
}

type ClaudeBlock = { type?: string; [k: string]: any };

const ROOT = '00000000-0000-4000-8000-000000000000';

/** The branch the user is viewing: walk up from the current leaf. */
export function activeMessages(conv: ClaudeConversation): ClaudeMessage[] {
  const all = conv.chat_messages ?? [];
  // The official data export is a flat list: no links between messages, and no pointer.
  if (!all.some((m) => m.parent_message_uuid)) return all;
  const byId = new Map(all.map((m) => [m.uuid, m]));
  let leaf = conv.current_leaf_message_uuid && byId.get(conv.current_leaf_message_uuid);
  if (!leaf) {
    // Without a pointer, take the newest leaf by index.
    const parents = new Set(all.map((m) => m.parent_message_uuid));
    leaf = all
      .filter((m) => !parents.has(m.uuid))
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0) || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
      .at(-1);
  }
  const path: ClaudeMessage[] = [];
  const seen = new Set<string>();
  for (let m = leaf; m && !seen.has(m.uuid); m = m.parent_message_uuid && m.parent_message_uuid !== ROOT ? byId.get(m.parent_message_uuid) : undefined) {
    seen.add(m.uuid);
    path.push(m);
  }
  return path.reverse();
}

interface ArtifactState {
  title: string;
  type: string;
  language?: string;
  content: string;
  /** Blocks that mention this artifact; only the last shows the final content. */
  blocks: Block[];
}

export function parseClaude(raw: ClaudeConversation, url?: string): Conversation {
  const assets: Record<string, Asset> = {};
  const artifacts = new Map<string, ArtifactState>();
  const messages: Message[] = [];

  for (const [i, m] of activeMessages(raw).entries()) {
    // A "human" turn of nothing but tool results is the tools answering, not the person.
    const user = m.sender === 'human' && !(m.content?.length && m.content.every((b) => b.type === 'tool_result'));
    const blocks: Block[] = [];
    const sources: SourceLink[] = [];
    const content: ClaudeBlock[] = m.content?.length ? m.content : m.text ? [{ type: 'text', text: m.text }] : [];

    const named = new Set<string>();
    for (const f of [...(m.files_v2 ?? []), ...(m.files ?? [])]) {
      const pointer = f.preview_asset?.url ?? f.preview_url ?? f.thumbnail_url;
      if (f.file_kind !== 'image' || !pointer || !f.file_uuid) {
        // Not a picture, or (in a data export) only its name: list it like any other attachment.
        if (f.file_name && !assets[f.file_uuid ?? '']) named.add(f.file_name);
        continue;
      }
      if (assets[f.file_uuid]) continue;
      assets[f.file_uuid] = { id: f.file_uuid, name: f.file_name ?? 'image', mimeType: 'image/png', pointer };
      blocks.push({ type: 'image', assetId: f.file_uuid, alt: f.file_name });
    }

    for (const b of content) {
      switch (b.type) {
        case 'text': {
          const text: string = b.text ?? '';
          for (const c of b.citations ?? []) addSource(sources, c.title ?? c.metadata?.title, c.url ?? c.metadata?.url);
          if (!text.trim()) break;
          if (user) blocks.push(...userText(text));
          else blocks.push(...legacyArtifacts(text, artifacts, assets));
          break;
        }
        case 'thinking': {
          const text: string = b.thinking ?? '';
          if (!text.trim()) break;
          const summary = (b.summaries ?? [])
            .map((s: any) => s?.summary)
            .filter(Boolean)
            .at(-1);
          blocks.push({ type: 'reasoning', title: summary ? `Thought process · ${summary}` : 'Thought process', text });
          break;
        }
        case 'tool_use':
          blocks.push(...toolUse(b, artifacts, assets));
          break;
        case 'tool_result':
          blocks.push(...toolResult(b, sources));
          break;
        default:
          break; // token budgets, flags and other bookkeeping blocks
      }
    }

    for (const a of m.attachments ?? []) {
      blocks.push({ type: 'attachment', name: a.file_name || 'file', mimeType: a.file_type, size: a.file_size });
      named.delete(a.file_name ?? '');
    }
    for (const name of named) blocks.push({ type: 'attachment', name });
    if (sources.length) blocks.push({ type: 'sources', items: dedupe(sources) });
    if (!blocks.length) continue;

    const role = user ? 'user' : 'assistant';
    const last = messages.at(-1);
    if (last && last.role === role && role === 'assistant') last.blocks.push(...blocks);
    else messages.push({ id: m.uuid ?? `message-${i + 1}`, role, createdAt: m.created_at, blocks });
  }

  // Each artifact is shown in full where it was last changed; earlier
  // mentions become short notes, as in Claude's own interface.
  for (const [, art] of artifacts) {
    const final = finalBlock(art, assets);
    art.blocks.forEach((placeholder, i) => {
      const replacement: Block =
        i === art.blocks.length - 1 ? final : { type: 'notice', text: `${i === 0 ? 'Created' : 'Edited'} “${art.title}” (latest version shown below)` };
      for (const k of Object.keys(placeholder)) delete (placeholder as Record<string, unknown>)[k];
      Object.assign(placeholder, replacement);
    });
  }

  const id = raw.uuid ?? '';
  return {
    id,
    title: raw.name?.trim() || 'Claude conversation',
    source: 'claude',
    url: url ?? (id ? `https://claude.ai/chat/${id}` : undefined),
    model: raw.model,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    messages: messages.map((msg) => ({ ...msg, blocks: mergeSources(msg.blocks) })),
    assets,
  };
}

function userText(text: string): Block[] {
  return splitFences(text).map((seg) =>
    seg.kind === 'code' ? { type: 'code', language: normalizeLang(seg.lang), code: seg.text } : { type: 'text', text: seg.text },
  );
}

/** Older conversations embed artifacts as <antArtifact> tags in the text. */
function legacyArtifacts(text: string, artifacts: Map<string, ArtifactState>, assets: Record<string, Asset>): Block[] {
  const out: Block[] = [];
  const re = /<antArtifact\b([^>]*)>([\s\S]*?)<\/antArtifact>/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(last, m.index);
    if (before.trim()) out.push({ type: 'markdown', text: before.trim() });
    const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(m![1])?.[1];
    out.push(
      ...toolUse(
        {
          name: 'artifacts',
          input: {
            id: attr('identifier'),
            command: 'create',
            type: attr('type'),
            title: attr('title'),
            language: attr('language'),
            content: m[2].replace(/^\n|\n$/g, ''),
          },
        },
        artifacts,
        assets,
      ),
    );
    last = m.index + m[0].length;
  }
  const rest = text.slice(last);
  if (rest.trim()) out.push({ type: 'markdown', text: rest.trim() });
  return out;
}

function toolUse(b: ClaudeBlock, artifacts: Map<string, ArtifactState>, _assets: Record<string, Asset>): Block[] {
  const input = b.input ?? {};
  const name: string = b.name ?? 'tool';
  switch (name) {
    case 'artifacts': {
      const id: string = input.id ?? `artifact-${artifacts.size + 1}`;
      let art = artifacts.get(id);
      const cmd: string = input.command ?? 'create';
      if (!art || cmd === 'create' || cmd === 'rewrite') {
        art = {
          title: input.title ?? art?.title ?? id,
          type: input.type ?? art?.type ?? 'text/markdown',
          language: input.language ?? art?.language,
          content: input.content ?? '',
          blocks: art?.blocks ?? [],
        };
        artifacts.set(id, art);
      } else if (cmd === 'update' && typeof input.old_str === 'string') {
        art.content = art.content.includes(input.old_str) ? art.content.replace(input.old_str, input.new_str ?? '') : art.content;
      }
      const placeholder: Block = { type: 'notice', text: '' };
      art.blocks.push(placeholder);
      return [placeholder];
    }
    case 'web_search':
      return [{ type: 'notice', text: input.query ? `Searched the web: ${input.query}` : 'Searched the web', tool: true }];
    case 'web_fetch':
      return [{ type: 'notice', text: input.url ? `Read ${input.url}` : 'Read a web page', tool: true }];
    case 'repl':
      return input.code ? [{ type: 'code', language: 'javascript', code: input.code, title: 'Analysis tool', tool: true }] : [];
    case 'create_file':
      return input.file_text !== undefined
        ? [{ type: 'document', title: input.path ?? 'File', language: languageFromPath(input.path) || undefined, content: input.file_text }]
        : [];
    case 'str_replace':
    case 'view':
      return [{ type: 'notice', text: `${name === 'view' ? 'Viewed' : 'Edited'} ${input.path ?? 'a file'}`, tool: true }];
    case 'bash_tool':
    case 'bash':
      return input.command ? [{ type: 'code', language: 'bash', code: input.command, title: 'Ran a command', tool: true }] : [];
    default:
      return [{ type: 'code', language: 'json', code: JSON.stringify(input, null, 2), title: `Tool: ${name}`, tool: true }];
  }
}

function toolResult(b: ClaudeBlock, sources: SourceLink[]): Block[] {
  const parts: any[] = Array.isArray(b.content) ? b.content : [];
  for (const p of parts) if (p?.type === 'knowledge') addSource(sources, p.title, p.url);
  if (['artifacts', 'web_search', 'web_fetch', 'str_replace', 'view', 'create_file'].includes(b.name)) return [];
  const text = parts
    .filter((p) => p?.type === 'text' && typeof p.text === 'string')
    .map((p) => readableResult(p.text))
    .join('\n')
    .trim();
  if (!text) return [];
  return [{ type: 'output', title: b.is_error ? 'Error' : 'Result', text, tool: true }];
}

/** The analysis tool returns {"status","logs":[…]}; show the logs. */
function readableResult(text: string): string {
  try {
    const j = JSON.parse(text);
    if (Array.isArray(j?.logs)) return j.logs.join('\n') || String(j.status ?? '');
  } catch {
    // plain text
  }
  return text;
}

function finalBlock(art: ArtifactState, assets: Record<string, Asset>): Block {
  switch (art.type) {
    case 'image/svg+xml': {
      const id = `artifact-svg-${Object.keys(assets).length + 1}`;
      assets[id] = { id, name: `${art.title}.svg`, mimeType: 'image/svg+xml', data: new TextEncoder().encode(art.content) };
      return { type: 'image', assetId: id, alt: art.title, caption: art.title };
    }
    case 'text/markdown':
      return { type: 'document', title: art.title, content: art.content };
    case 'text/html':
      return { type: 'document', title: art.title, language: 'html', content: art.content };
    case 'application/vnd.ant.react':
      return { type: 'document', title: art.title, language: 'jsx', content: art.content };
    case 'application/vnd.ant.mermaid':
      return { type: 'document', title: art.title, language: 'mermaid', content: art.content };
    default:
      return { type: 'document', title: art.title, language: normalizeLang(art.language) || languageFromPath(art.title) || 'text', content: art.content };
  }
}

function languageFromPath(path?: string): string {
  const ext = path?.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'tsx',
    js: 'javascript',
    jsx: 'jsx',
    py: 'python',
    rs: 'rust',
    go: 'go',
    java: 'java',
    md: '',
    html: 'html',
    css: 'css',
    json: 'json',
    sh: 'bash',
    yaml: 'yaml',
    yml: 'yaml',
    sql: 'sql',
    c: 'c',
    cpp: 'cpp',
  };
  return map[ext] ?? '';
}

function addSource(list: SourceLink[], title: unknown, url: unknown) {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) return;
  list.push({ title: typeof title === 'string' && title.trim() ? title.trim() : new URL(url).hostname, url });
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
