import { CaptureError, downloadAssets, LIST_PAGE, pageFetch, RateLimitError, type ExtensionFetch, type SiteAdapter } from '../types';
import { parseConversation, pointerId, type ApiConversation } from './parse';

// Runs in the content script on chatgpt.com, so requests are same-origin and
// carry the user's own session. Nothing is sent anywhere else.

export function conversationIdFromUrl(url: string): string | null {
  const m = /\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(url);
  return m ? m[1] : null;
}

let tokenCache: { token: string; at: number } | undefined;

async function accessToken(): Promise<string> {
  if (tokenCache && Date.now() - tokenCache.at < 5 * 60_000) return tokenCache.token;
  const res = await pageFetch('/api/auth/session', { credentials: 'include' });
  if (!res.ok) throw new CaptureError(`Could not read your ChatGPT session (HTTP ${res.status}). Are you signed in?`);
  const body = await res.json().catch(() => ({}));
  if (!body?.accessToken) throw new CaptureError('You are not signed in to ChatGPT in this tab.');
  tokenCache = { token: body.accessToken, at: Date.now() };
  return body.accessToken;
}

/** Team and Enterprise workspaces need their account id on API calls. */
function workspaceHeaders(): Record<string, string> {
  const m = /(?:^|;\s*)_account=([^;]+)/.exec(document.cookie);
  const id = m ? decodeURIComponent(m[1]) : '';
  return id && id !== 'personal' ? { 'ChatGPT-Account-Id': id } : {};
}

async function api<T>(path: string): Promise<T> {
  const res = await pageFetch(`/backend-api${path}`, {
    credentials: 'include',
    headers: { Authorization: `Bearer ${await accessToken()}`, ...workspaceHeaders() },
  });
  if (res.status === 404) throw new CaptureError('This conversation was not found. It may be in another workspace or deleted.');
  if (res.status === 401 || res.status === 403) throw new CaptureError('ChatGPT refused access to this conversation. Try reloading the page.');
  if (res.status === 429) throw new RateLimitError('ChatGPT is rate-limiting requests. Wait a minute and try again.');
  if (!res.ok) throw new CaptureError(`ChatGPT returned HTTP ${res.status} for this conversation.`);
  return res.json() as Promise<T>;
}

/** Pictures ChatGPT found on the web are copies on its own image host; nothing else is fetched. */
const WEB_IMAGES = /^https:\/\/images\.openai\.com\//;

async function downloadPointer(pointer: string, conversationId: string, viaExtension: ExtensionFetch) {
  if (/^https?:/.test(pointer)) {
    if (!WEB_IMAGES.test(pointer)) throw new Error('Not an image ChatGPT hosts');
    return viaExtension(pointer);
  }
  const fileId = pointerId(pointer);
  const candidates = pointer.startsWith('sediment://')
    ? [`/files/download/${fileId}?conversation_id=${conversationId}&inline=false`, `/files/${fileId}/download`]
    : [`/files/${fileId}/download`, `/files/download/${fileId}?conversation_id=${conversationId}&inline=false`];

  let downloadUrl: string | undefined;
  let name: string | undefined;
  for (const path of candidates) {
    try {
      const meta = await api<{ download_url?: string; file_name?: string }>(path);
      if (meta.download_url) {
        downloadUrl = meta.download_url;
        name = meta.file_name;
        break;
      }
    } catch {
      // try the next endpoint shape
    }
  }
  if (!downloadUrl) throw new Error('No download link');

  const absolute = new URL(downloadUrl, location.origin);
  if (absolute.origin === location.origin) {
    const res = await pageFetch(absolute, { credentials: 'include', headers: { Authorization: `Bearer ${await accessToken()}`, ...workspaceHeaders() } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '', name };
  }
  try {
    const res = await pageFetch(absolute);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '', name };
  } catch {
    // File hosts may not send CORS headers to the page; the background worker has host permission.
    return { ...(await viaExtension(absolute.href)), name };
  }
}

export const chatgpt: SiteAdapter = {
  source: 'chatgpt',
  hosts: ['chatgpt.com'],
  conversationId: (url) => conversationIdFromUrl(url.pathname),
  async capture(url, onProgress, viaExtension) {
    const id = conversationIdFromUrl(url.pathname);
    if (!id) throw new CaptureError('Open a ChatGPT conversation first (the address should contain /c/…).');
    onProgress('Reading conversation…', 0.05);
    const conv = parseConversation(await api<ApiConversation>(`/conversation/${id}`), `https://chatgpt.com/c/${id}`);
    await downloadAssets(conv, onProgress, (pointer) => downloadPointer(pointer, id, viaExtension));
    return conv;
  },
  async list(cursor) {
    const offset = Number(cursor ?? 0);
    const page = await api<{
      items?: Array<{ id: string; title?: string | null; update_time?: string | number; create_time?: string | number }>;
      total?: number;
    }>(`/conversations?offset=${offset}&limit=${LIST_PAGE}&order=updated`);
    const items = page.items ?? [];
    const time = (t?: string | number) => {
      const d = new Date(typeof t === 'number' ? t * 1000 : (t ?? Number.NaN));
      return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
    };
    const end = offset + items.length;
    return {
      chats: items.map((c) => ({
        id: c.id,
        title: c.title?.trim() || 'Untitled chat',
        url: `https://chatgpt.com/c/${c.id}`,
        updated: time(c.update_time ?? c.create_time),
      })),
      // `total` can be missing or capped; a full page means there may be more.
      next: items.length === LIST_PAGE && end !== page.total ? String(end) : undefined,
    };
  },
};
