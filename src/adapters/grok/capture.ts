import type { Asset, Block, Conversation, Message, SourceLink } from '../../model/types';
import { CaptureError, downloadAssets, pageFetch, type SiteAdapter } from '../types';

// grok.com serves a conversation as a tree of "responses" from its own
// /rest/app-chat API, authenticated by the session cookie. The API is
// undocumented, so the parser accepts every shape seen so far; hence
// "experimental". Requests are same-origin; nothing is sent anywhere else.

const ASSET_HOST = 'https://assets.grok.com/';

export function grokConversationId(path: string): string | null {
  return /^\/(?:c|chat)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(path)?.[1] ?? null;
}

export interface GrokResponse {
  responseId: string;
  parentResponseId?: string | null;
  sender?: string;
  message?: string;
  createTime?: string;
  model?: string;
  requestMetadata?: { model?: string };
  isControl?: boolean;
  thinkingTrace?: string;
  webSearchResults?: Array<{ url?: string; title?: string; preview?: string }>;
  cardAttachmentsJson?: string[];
  generatedImageUrls?: string[];
  imageAttachments?: string[];
  fileAttachments?: string[];
  fileAttachmentsMetadata?: Array<{ fileMetadataId?: string; fileName?: string; fileMimeType?: string; fileUri?: string; fileSize?: number }>;
}

/**
 * The branch the user is looking at: of all leaf-to-root paths, the one with
 * the most responses on screen, then the most recent leaf.
 */
export function activeBranch(responses: GrokResponse[], mounted: Set<string> = new Set()): GrokResponse[] {
  const byId = new Map(responses.map((r) => [r.responseId, r]));
  const parents = new Set(responses.map((r) => r.parentResponseId).filter(Boolean));
  const leaves = responses.filter((r) => !parents.has(r.responseId));
  const pathTo = (leaf: GrokResponse) => {
    const path: GrokResponse[] = [];
    const seen = new Set<string>();
    for (let r: GrokResponse | undefined = leaf; r && !seen.has(r.responseId); r = r.parentResponseId ? byId.get(r.parentResponseId) : undefined) {
      seen.add(r.responseId);
      path.push(r);
    }
    return path.reverse();
  };
  const time = (r: GrokResponse) => Date.parse(r.createTime ?? '') || 0;
  let best: GrokResponse[] = [];
  let bestScore: [number, number, number] = [-1, -1, -1];
  (leaves.length ? leaves : responses).forEach((leaf, i) => {
    const path = pathTo(leaf);
    const score: [number, number, number] = [path.filter((r) => mounted.has(r.responseId)).length, time(leaf), i];
    if (score[0] > bestScore[0] || (score[0] === bestScore[0] && (score[1] > bestScore[1] || (score[1] === bestScore[1] && score[2] > bestScore[2])))) {
      best = path;
      bestScore = score;
    }
  });
  return best;
}

export function parseGrok(meta: any, responses: GrokResponse[], url: string, mounted?: Set<string>): Conversation {
  const branch = activeBranch(
    responses.filter((r) => r?.responseId && !r.isControl),
    mounted,
  );
  if (!branch.length) throw new CaptureError('Grok returned no messages for this conversation.');
  const conversation = meta?.conversation ?? meta ?? {};
  const assets: Record<string, Asset> = {};
  const messages: Message[] = [];
  let model: string | undefined;

  for (const r of branch) {
    const role = /human|user/i.test(r.sender ?? '') ? 'user' : /assistant|model|grok/i.test(r.sender ?? '') ? 'assistant' : null;
    if (!role) continue;
    const blocks: Block[] = [];
    const sources = webSources(r);
    const text = typeof r.message === 'string' ? r.message : '';

    if (role === 'assistant' && r.thinkingTrace?.trim()) blocks.push({ type: 'reasoning', title: 'Thinking', text: r.thinkingTrace });
    for (const f of r.fileAttachmentsMetadata ?? []) {
      if (f.fileUri && /^image\//.test(f.fileMimeType ?? '')) {
        const id = `grok-file-${f.fileMetadataId ?? Object.keys(assets).length}`;
        assets[id] = { id, name: f.fileName ?? 'image', mimeType: f.fileMimeType!, pointer: ASSET_HOST + f.fileUri.replace(/^\//, '') };
        blocks.push({ type: 'image', assetId: id, alt: f.fileName });
      } else if (f.fileName) {
        blocks.push({ type: 'attachment', name: f.fileName, mimeType: f.fileMimeType, size: f.fileSize });
      }
    }
    if (text.trim()) blocks.push(role === 'user' ? { type: 'text', text } : { type: 'markdown', text: inlineCitations(text, r, sources) });
    for (const path of r.generatedImageUrls ?? []) {
      const id = `grok-gen-${Object.keys(assets).length}`;
      assets[id] = {
        id,
        name: path.split('/').pop() || 'image',
        mimeType: 'image/jpeg',
        pointer: /^https?:/.test(path) ? path : ASSET_HOST + path.replace(/^\//, ''),
      };
      blocks.push({ type: 'image', assetId: id, alt: 'Generated image' });
    }
    if (role === 'assistant' && sources.length) blocks.push({ type: 'sources', items: sources });
    const m = r.model ?? r.requestMetadata?.model;
    if (role === 'assistant') model ??= m;
    if (blocks.length) messages.push({ id: r.responseId, role, model: role === 'assistant' ? m : undefined, createdAt: r.createTime, blocks });
  }

  return {
    id: conversation.conversationId ?? grokConversationId(new URL(url).pathname) ?? '',
    title: String(
      conversation.title ||
        messages
          .find((m) => m.role === 'user')
          ?.blocks.find((b) => b.type === 'text')
          ?.text?.slice(0, 80) ||
        'Grok conversation',
    ),
    source: 'grok',
    url,
    model,
    createdAt: conversation.createTime,
    updatedAt: conversation.modifyTime,
    messages,
    assets,
  };
}

function webSources(r: GrokResponse): SourceLink[] {
  const out: SourceLink[] = [];
  for (const s of r.webSearchResults ?? []) {
    if (s?.url && /^https?:\/\//.test(s.url) && !out.some((o) => o.url === s.url)) out.push({ title: s.title || new URL(s.url).hostname, url: s.url });
  }
  return out;
}

/** Cards attached to a response, by id (citations point at them). */
function cards(r: GrokResponse): Map<string, { url?: string; title?: string }> {
  const map = new Map<string, { url?: string; title?: string }>();
  for (const json of r.cardAttachmentsJson ?? []) {
    try {
      const c = JSON.parse(json);
      if (c?.id) map.set(String(c.id), { url: c.url, title: c.title });
    } catch {
      // ignore malformed cards
    }
  }
  return map;
}

/**
 * Grok marks citations with <grok:render> tags. Replace each with a small
 * numbered link to its source, or drop it when the source is unknown.
 */
export function inlineCitations(text: string, r: GrokResponse, sources: SourceLink[]): string {
  const byCard = cards(r);
  return text.replace(/[ \t]*<grok:render\b([^>]*)>([\s\S]*?)<\/grok:render>/g, (_m, attrs: string, inner: string) => {
    const cardId = /card_id="([^"]+)"/.exec(attrs)?.[1];
    const citation = /<argument name="citation_id">\s*(\d+)\s*<\/argument>/.exec(inner)?.[1];
    const url = (cardId && byCard.get(cardId)?.url) || (citation !== undefined ? sources[Number(citation)]?.url : undefined);
    if (!url || !/^https?:\/\//.test(url)) return '';
    let n = sources.findIndex((s) => s.url === url);
    if (n < 0) {
      sources.push({ title: (cardId && byCard.get(cardId)?.title) || new URL(url).hostname, url });
      n = sources.length - 1;
    }
    return ` [[${n + 1}]](${url})`;
  });
}

async function getJson(path: string, init?: RequestInit): Promise<any> {
  const res = await pageFetch(path, { credentials: 'include', ...init, headers: { accept: 'application/json', ...(init?.headers ?? {}) } });
  if (res.status === 401 || res.status === 403) throw new CaptureError('Grok refused the request. Are you signed in to grok.com in this tab?');
  if (res.status === 404) throw new CaptureError('This Grok conversation was not found.');
  if (res.status === 429) throw new CaptureError('Grok is rate-limiting requests. Wait a minute and try again.');
  if (!res.ok) throw new CaptureError(`grok.com returned HTTP ${res.status}.`);
  return res.json();
}

async function loadResponses(id: string): Promise<GrokResponse[]> {
  const base = `/rest/app-chat/conversations/${encodeURIComponent(id)}`;
  try {
    const all = await getJson(`${base}/responses?includeThreads=true`);
    if (Array.isArray(all?.responses) && all.responses.length) return all.responses;
  } catch (e) {
    if (e instanceof CaptureError && /refused|not found/.test(e.message)) throw e;
  }
  // Older shape: the tree first, then the bodies.
  const nodes = await getJson(`${base}/response-node?includeThreads=true`);
  const ids: string[] = (nodes?.responseNodes ?? []).map((n: any) => n.responseId).filter(Boolean);
  if (!ids.length) return [];
  const bodies = await getJson(`${base}/load-responses`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ responseIds: ids }),
  });
  return bodies?.responses ?? [];
}

export const grok: SiteAdapter = {
  source: 'grok',
  hosts: ['grok.com'],
  experimental: true,
  conversationId: (url) => grokConversationId(url.pathname),
  async capture(url, onProgress, viaExtension) {
    const id = grokConversationId(url.pathname);
    if (!id) throw new CaptureError('Open a Grok conversation first (the address should contain /c/…).');
    onProgress('Reading conversation…', 0.05);
    const meta = await getJson(`/rest/app-chat/conversations_v2/${encodeURIComponent(id)}?includeWorkspaces=true&includeTaskResult=true`).catch(() => ({}));
    const responses = await loadResponses(id);
    const mounted = new Set([...document.querySelectorAll('[id^="response-"]')].map((e) => e.id.slice('response-'.length)));
    const conv = parseGrok(meta, responses, `https://grok.com/c/${id}`, mounted);
    await downloadAssets(conv, onProgress, async (pointer) => {
      try {
        const res = await pageFetch(pointer, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '' };
      } catch {
        return viaExtension(pointer);
      }
    });
    return conv;
  },
};
