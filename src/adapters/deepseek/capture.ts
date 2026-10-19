import type { Block, Conversation, Message, SourceLink } from '../../model/types';
import { CaptureError, pageFetch, type SiteAdapter } from '../types';

// chat.deepseek.com serves a chat's full history at
// /api/v0/chat/history_messages, authorised by the bearer token the page keeps
// in localStorage. Messages form a tree (edits and regenerations); we follow
// the branch ending at the session's current message. The API is
// undocumented, so the parser accepts the older flat message shape
// (content / thinking_content / search_results) and the newer one built from
// typed fragments; hence "experimental".

export function deepseekSessionId(path: string): string | null {
  return /\/a\/chat\/s\/([^/?#]+)/i.exec(path)?.[1] ?? null;
}

interface Fragment {
  type?: string;
  content?: string;
  results?: SearchResult[];
}

interface SearchResult {
  url?: string;
  title?: string;
  cite_index?: number | null;
}

export interface DeepSeekMessage {
  message_id: number | string;
  parent_id?: number | string | null;
  role?: string;
  model?: string;
  inserted_at?: number;
  content?: string;
  thinking_content?: string | null;
  search_results?: SearchResult[] | null;
  files?: Array<{ file_name?: string; file_size?: number }>;
  fragments?: Fragment[];
}

export function parseDeepSeek(raw: any, url: string): Conversation {
  if (raw?.code !== undefined && raw.code !== 0) throw new CaptureError(`DeepSeek returned an error: ${raw.msg || raw.code}`);
  const data = raw?.data ?? raw;
  if (data?.biz_code !== undefined && data.biz_code !== 0) throw new CaptureError(`DeepSeek returned an error: ${data.biz_msg || data.biz_code}`);
  const biz = data?.biz_data ?? data;
  const session = biz?.chat_session ?? {};
  const all: DeepSeekMessage[] = Array.isArray(biz?.chat_messages) ? biz.chat_messages : [];
  if (!all.length) throw new CaptureError('DeepSeek returned no messages for this chat.');

  const branch = activePath(all, session.current_message_id);
  const messages: Message[] = [];
  let model: string | undefined;
  for (const m of branch) {
    const role = /user/i.test(m.role ?? '') ? 'user' : /assistant/i.test(m.role ?? '') ? 'assistant' : null;
    if (!role) continue;
    const blocks = role === 'user' ? userBlocks(m) : assistantBlocks(m);
    if (role === 'assistant') model ??= m.model;
    if (blocks.length) {
      messages.push({ id: String(m.message_id), role, model: role === 'assistant' ? m.model : undefined, createdAt: unixToIso(m.inserted_at), blocks });
    }
  }

  return {
    id: String(session.id ?? deepseekSessionId(new URL(url).pathname) ?? ''),
    title: String(session.title || 'DeepSeek chat'),
    source: 'deepseek',
    url,
    model,
    createdAt: unixToIso(session.inserted_at),
    updatedAt: unixToIso(session.updated_at),
    messages,
    assets: {},
  };
}

/** The messages from the root to `current` (or, if unknown, to the newest message). */
function activePath(all: DeepSeekMessage[], current?: number | string | null): DeepSeekMessage[] {
  const byId = new Map(all.map((m) => [String(m.message_id), m]));
  let tip = current != null ? byId.get(String(current)) : undefined;
  tip ??= [...all].sort((a, b) => (a.inserted_at ?? 0) - (b.inserted_at ?? 0) || Number(a.message_id) - Number(b.message_id)).at(-1);
  const path: DeepSeekMessage[] = [];
  const seen = new Set<string>();
  for (let m = tip; m && !seen.has(String(m.message_id)); m = m.parent_id != null ? byId.get(String(m.parent_id)) : undefined) {
    seen.add(String(m.message_id));
    path.push(m);
  }
  return path.reverse();
}

function userBlocks(m: DeepSeekMessage): Block[] {
  const blocks: Block[] = [];
  for (const f of m.files ?? []) if (f.file_name) blocks.push({ type: 'attachment', name: f.file_name, size: f.file_size });
  const text = m.fragments?.length
    ? m.fragments
        .filter((f) => /request/i.test(f.type ?? ''))
        .map((f) => f.content ?? '')
        .join('\n\n')
    : (m.content ?? '');
  if (text.trim()) blocks.push({ type: 'text', text });
  return blocks;
}

function assistantBlocks(m: DeepSeekMessage): Block[] {
  let thinking = m.thinking_content ?? '';
  let answer = m.content ?? '';
  const results: SearchResult[] = [...(m.search_results ?? [])];
  if (m.fragments?.length) {
    const of = (re: RegExp) => m.fragments!.filter((f) => re.test(f.type ?? ''));
    thinking =
      of(/^think/i)
        .map((f) => f.content ?? '')
        .join('\n\n') || thinking;
    answer =
      of(/^response$|^template_response$/i)
        .map((f) => f.content ?? '')
        .join('\n\n') || answer;
    for (const f of of(/^search$/i)) results.push(...(f.results ?? []));
  }
  const sources = citedSources(results);
  const blocks: Block[] = [];
  if (thinking.trim()) blocks.push({ type: 'reasoning', title: 'Thought', text: thinking });
  if (answer.trim()) blocks.push({ type: 'markdown', text: linkCitations(answer, results, sources) });
  if (sources.length) blocks.push({ type: 'sources', items: sources });
  return blocks;
}

function citedSources(results: SearchResult[]): SourceLink[] {
  const out: SourceLink[] = [];
  for (const r of results) {
    if (r?.url && /^https?:\/\//.test(r.url) && !out.some((s) => s.url === r.url)) out.push({ title: r.title || new URL(r.url).hostname, url: r.url });
  }
  return out;
}

/** DeepSeek marks citations as [citation:N], N being a search result's cite_index. */
export function linkCitations(text: string, results: SearchResult[], sources: SourceLink[]): string {
  return text.replace(/[ \t]*\[citation:(\d+)\]/g, (_m, n: string) => {
    const r = results.find((x) => x.cite_index === Number(n)) ?? results[Number(n) - 1];
    if (!r?.url || !/^https?:\/\//.test(r.url)) return '';
    const i = sources.findIndex((s) => s.url === r.url);
    return ` [[${i + 1}]](${r.url})`;
  });
}

function unixToIso(t?: number | null): string | undefined {
  if (typeof t !== 'number' || !Number.isFinite(t)) return undefined;
  return new Date(t > 1e12 ? t : t * 1000).toISOString();
}

function userToken(): string {
  try {
    const raw = localStorage.getItem('userToken');
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return typeof parsed === 'string' ? parsed : typeof parsed?.value === 'string' ? parsed.value : '';
  } catch {
    return '';
  }
}

export const deepseek: SiteAdapter = {
  source: 'deepseek',
  hosts: ['chat.deepseek.com'],
  experimental: true,
  conversationId: (url) => deepseekSessionId(url.pathname),
  async capture(url, onProgress) {
    const id = deepseekSessionId(url.pathname);
    if (!id) throw new CaptureError('Open a DeepSeek chat first (the address should contain /a/chat/s/…).');
    const token = userToken();
    if (!token) throw new CaptureError('You are not signed in to DeepSeek in this tab.');
    onProgress('Reading conversation…', 0.1);
    const res = await pageFetch(`/api/v0/chat/history_messages?chat_session_id=${encodeURIComponent(id)}`, {
      credentials: 'include',
      headers: { accept: 'application/json', authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) throw new CaptureError('DeepSeek refused the request. Try reloading the page.');
    if (res.status === 429) throw new CaptureError('DeepSeek is rate-limiting requests. Wait a minute and try again.');
    if (!res.ok) throw new CaptureError(`DeepSeek returned HTTP ${res.status} for this chat.`);
    return parseDeepSeek(await res.json(), `https://chat.deepseek.com/a/chat/s/${id}`);
  },
};
