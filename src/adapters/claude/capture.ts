import { CaptureError, downloadAssets, LIST_PAGE, pageFetch, RateLimitError, type SiteAdapter } from '../types';
import { parseClaude, type ClaudeConversation } from './parse';

// Runs on claude.ai. Requests are same-origin and authenticated by the user's
// own session cookie; nothing is sent anywhere else.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function claudeConversationId(path: string): string | null {
  const m = new RegExp(`/chat/(${UUID.source})`, 'i').exec(path);
  return m ? m[1] : null;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await pageFetch(path, { credentials: 'include', headers: { accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw new CaptureError('Claude refused the request. Are you signed in to claude.ai in this tab?');
  if (res.status === 404) throw new CaptureError('This conversation was not found in your Claude organisation.');
  if (res.status === 429) throw new RateLimitError('Claude is rate-limiting requests. Wait a minute and try again.');
  if (!res.ok) throw new CaptureError(`claude.ai returned HTTP ${res.status}.`);
  return res.json() as Promise<T>;
}

/** The organisation the user is working in: the lastActiveOrg cookie, else the first chat-capable org. */
async function organisationId(): Promise<string> {
  const cookie = /(?:^|;\s*)lastActiveOrg=([^;]+)/.exec(document.cookie)?.[1];
  if (cookie) return decodeURIComponent(cookie);
  const orgs = await getJson<Array<{ uuid: string; capabilities?: string[] }>>('/api/organizations');
  const org = orgs.find((o) => o.capabilities?.includes('chat')) ?? orgs[0];
  if (!org) throw new CaptureError('No Claude organisation found for this account.');
  return org.uuid;
}

export const claude: SiteAdapter = {
  source: 'claude',
  hosts: ['claude.ai'],
  conversationId: (url) => claudeConversationId(url.pathname),
  async capture(url, onProgress) {
    const id = claudeConversationId(url.pathname);
    if (!id) throw new CaptureError('Open a Claude conversation first (the address should contain /chat/…).');
    onProgress('Reading conversation…', 0.05);
    const org = await organisationId();
    const raw = await getJson<ClaudeConversation>(`/api/organizations/${org}/chat_conversations/${id}?tree=True&rendering_mode=messages&render_all_tools=true`);
    const conv = parseClaude(raw, `https://claude.ai/chat/${id}`);
    await downloadAssets(conv, onProgress, async (pointer) => {
      const res = await pageFetch(pointer, { credentials: 'include' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '' };
    });
    return conv;
  },
  async list(cursor) {
    const offset = Number(cursor ?? 0);
    const org = await organisationId();
    const items = await getJson<Array<{ uuid: string; name?: string; updated_at?: string }>>(
      `/api/organizations/${org}/chat_conversations?limit=${LIST_PAGE}&offset=${offset}`,
    );
    return {
      chats: items.map((c) => ({ id: c.uuid, title: c.name?.trim() || 'Untitled chat', url: `https://claude.ai/chat/${c.uuid}`, updated: c.updated_at })),
      // Exactly a full page means there may be more; a longer answer is the whole history at once.
      next: items.length === LIST_PAGE ? String(offset + items.length) : undefined,
    };
  },
};
