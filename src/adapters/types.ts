import type { ChatSummary, Conversation, Source } from '../model/types';

export class CaptureError extends Error {}
/** The site answered "too many requests"; worth trying again after a wait. */
export class RateLimitError extends CaptureError {}

export type Progress = (message: string, fraction?: number) => void;

/** Fetches a cross-origin file through the background worker (which has host permissions). */
export type ExtensionFetch = (url: string) => Promise<{ data: Uint8Array; mimeType: string }>;

/** One supported chat site. Runs in the content script on that site. */
export interface SiteAdapter {
  source: Source;
  /** Hostnames this adapter handles. */
  hosts: string[];
  /** Mark adapters that read the page's DOM rather than an API (more fragile). */
  experimental?: boolean;
  /** The conversation id in this URL, or null when the page is not a conversation. */
  conversationId(url: URL): string | null;
  /** Reads the conversation at this address. Adapters with `list` don't need it to be the open page. */
  capture(url: URL, onProgress: Progress, viaExtension: ExtensionFetch): Promise<Conversation>;
  /** The user's chats, most recent first, a page at a time. Only for sites with a history API. */
  list?(cursor?: string): Promise<{ chats: ChatSummary[]; next?: string }>;
}

/** Page size for `list`. */
export const LIST_PAGE = 50;

/** Runs tasks with bounded concurrency. */
export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(size, queue.length) }, async () => {
      while (queue.length) await fn(queue.shift()!);
    }),
  );
}

/** Downloads every asset with a pointer, recording failures on the asset instead of throwing. */
export async function downloadAssets(
  conv: Conversation,
  onProgress: Progress,
  download: (pointer: string) => Promise<{ data: Uint8Array; mimeType: string; name?: string }>,
): Promise<void> {
  const assets = Object.values(conv.assets).filter((a) => a.pointer && !a.data);
  let done = 0;
  await pool(assets, 4, async (asset) => {
    try {
      const { data, mimeType, name } = await download(asset.pointer!);
      asset.data = data;
      asset.mimeType = mimeType || asset.mimeType;
      if (name) asset.name = name;
    } catch (e) {
      asset.error = e instanceof Error ? e.message : String(e);
    }
    onProgress(`Downloading images (${++done}/${assets.length})…`, 0.05 + 0.25 * (done / assets.length));
  });
}

/**
 * fetch as the page would. Firefox gives content scripts their own fetch,
 * which does not resolve relative URLs against the page and is not the page's
 * origin; its `content.fetch` is the page's. URLs are made absolute either way.
 */
export async function pageFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(input, location.href).href;
  const page = (globalThis as { content?: { fetch?: typeof fetch } }).content;
  if (!page?.fetch) return fetch(url, init);
  // Objects from content.fetch belong to the page's compartment, and Firefox
  // denies the extension some operations on them (e.g. slicing the bytes).
  // Copy the response into this script's own memory.
  const res = await page.fetch(url, init);
  const nullBody = [101, 204, 205, 304].includes(res.status);
  const bytes = nullBody ? null : new Uint8Array(new Uint8Array(await res.arrayBuffer()));
  return new Response(bytes, { status: res.status, statusText: res.statusText, headers: { 'content-type': res.headers.get('content-type') ?? '' } });
}
