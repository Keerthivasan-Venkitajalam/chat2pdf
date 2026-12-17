import type { Block, Conversation, Message, SourceLink } from '../../model/types';
import { CaptureError, pageFetch, type SiteAdapter } from '../types';

// Perplexity serves a thread as JSON at /rest/thread/{slug}. The schema is
// undocumented and has changed several times, so the parser accepts the
// shapes seen so far; hence "experimental".

export function perplexitySlug(path: string): string | null {
  return /\/search\/([^/?#]+)/.exec(path)?.[1] ?? null;
}

const PERPLEXITY_LIMIT = 200;

export function parsePerplexity(raw: any, url: string): Conversation {
  const entries: any[] = Array.isArray(raw?.entries) ? raw.entries : Array.isArray(raw) ? raw : [];
  if (!entries.length) throw new CaptureError('Perplexity returned no answers for this thread.');
  const messages: Message[] = [];
  let title = '';
  let model: string | undefined;

  entries.forEach((e, i) => {
    const query: string = e.query_str ?? e.query ?? '';
    title ||= e.thread_title ?? query;
    model ??= e.display_model ?? e.mode;
    if (query.trim())
      messages.push({ id: `q${i}`, role: 'user', createdAt: e.updated_datetime ?? e.created_datetime, blocks: [{ type: 'text', text: query }] });

    const { answer, sources } = extract(e);
    const blocks: Block[] = [];
    if (answer.trim()) blocks.push({ type: 'markdown', text: answer });
    if (sources.length) blocks.push({ type: 'sources', items: sources });
    if (blocks.length) messages.push({ id: `a${i}`, role: 'assistant', model: e.display_model, blocks });
  });

  return {
    id: entries[0]?.thread_url_slug ?? perplexitySlug(new URL(url).pathname) ?? '',
    title: (title || 'Perplexity thread').slice(0, 200),
    source: 'perplexity',
    url,
    model,
    messages,
    assets: {},
  };
}

function extract(e: any): { answer: string; sources: SourceLink[] } {
  const sources: SourceLink[] = [];
  const add = (r: any) => {
    const url = r?.url ?? r?.link;
    if (typeof url === 'string' && /^https?:\/\//.test(url) && !sources.some((s) => s.url === url))
      sources.push({ title: r.name ?? r.title ?? new URL(url).hostname, url });
  };
  let answer = '';

  // Current shape: typed blocks.
  for (const b of e.blocks ?? []) {
    if (b?.markdown_block) answer ||= b.markdown_block.answer ?? (b.markdown_block.chunks ?? []).join('');
    for (const r of b?.web_result_block?.web_results ?? []) add(r);
  }
  // Older shape: `text` is a JSON string, either {answer, web_results} or a list of steps.
  if (!answer && typeof e.text === 'string') {
    try {
      const parsed = JSON.parse(e.text);
      const steps = Array.isArray(parsed) ? parsed : [parsed];
      for (const s of steps) {
        if (s?.step_type === 'FINAL' && s.content?.answer) {
          const inner = typeof s.content.answer === 'string' ? safeJson(s.content.answer) : s.content.answer;
          answer = inner?.answer ?? (typeof s.content.answer === 'string' ? s.content.answer : '');
          for (const r of inner?.web_results ?? []) add(r);
        } else if (s?.answer) {
          answer ||= s.answer;
        }
        for (const r of s?.web_results ?? s?.content?.web_results ?? []) add(r);
      }
    } catch {
      answer = e.text;
    }
  }
  for (const r of e.web_results ?? []) add(r);
  return { answer, sources };
}

function safeJson(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

export const perplexity: SiteAdapter = {
  source: 'perplexity',
  hosts: ['perplexity.ai'],
  experimental: true,
  conversationId: (url) => perplexitySlug(url.pathname),
  async capture(url, onProgress) {
    const slug = perplexitySlug(url.pathname);
    if (!slug) throw new CaptureError('Open a Perplexity thread first (the address should contain /search/…).');
    onProgress('Reading thread…', 0.1);
    const res = await pageFetch(
      `/rest/thread/${encodeURIComponent(slug)}?with_parent_info=true&with_schematized_response=true&limit=${PERPLEXITY_LIMIT}&source=default`,
      {
        credentials: 'include',
        headers: { accept: 'application/json' },
      },
    );
    if (!res.ok) throw new CaptureError(`Perplexity returned HTTP ${res.status} for this thread.`);
    const conv = parsePerplexity(await res.json(), url.href);
    // The thread API answers with at most this many entries.
    if (conv.messages.filter((m) => m.role === 'user').length >= PERPLEXITY_LIMIT)
      conv.incomplete = `Perplexity sent the first ${PERPLEXITY_LIMIT} questions of this thread; any after them are missing.`;
    return conv;
  },
};
