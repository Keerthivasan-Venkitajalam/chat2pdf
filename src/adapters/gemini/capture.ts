import type { Asset, Block, Conversation, Message } from '../../model/types';
import { htmlToMarkdown } from '../html';
import { CaptureError, downloadAssets, pageFetch, type SiteAdapter } from '../types';

// Gemini has no stable JSON API, so this adapter reads the rendered page.
// Selectors reflect gemini.google.com as of late 2025 and will need updating
// when Google changes the markup; hence "experimental".

const SEL = {
  turn: 'user-query, model-response',
  userText: '.query-text, .user-query-container .query-content, .query-content',
  userImages: 'img.preview-image, user-query-file-preview img, .file-preview-container img',
  modelText: 'message-content .markdown, .model-response-text .markdown, .markdown',
  modelThoughts: 'model-thoughts .thoughts-content, .thoughts-container .markdown',
  modelImages: 'generated-image img, single-image img, .attachment-container img',
  scroller: 'infinite-scroller, #chat-history, .chat-history-scroll-container',
  title: '.conversation.selected .conversation-title, [data-test-id="conversation-title"], .conversation-title.selected',
};

export function geminiConversationId(path: string): string | null {
  return /\/app\/([0-9a-f]{8,})/i.exec(path)?.[1] ?? null;
}

/** Pure DOM → Conversation (testable with any DOM implementation). */
export function parseGeminiDom(doc: Document, url: string): Conversation {
  const assets: Record<string, Asset> = {};
  const messages: Message[] = [];
  const image = (img: Element): Block | undefined => {
    const src = img.getAttribute('src');
    if (!src || src.startsWith('data:image/svg')) return undefined;
    const id = `gemini-img-${Object.keys(assets).length + 1}`;
    assets[id] = { id, name: img.getAttribute('alt') || id, mimeType: 'image/png', pointer: src };
    return { type: 'image', assetId: id, alt: img.getAttribute('alt') || undefined };
  };

  doc.querySelectorAll(SEL.turn).forEach((turn, i) => {
    const blocks: Block[] = [];
    if (turn.tagName.toLowerCase() === 'user-query') {
      turn.querySelectorAll(SEL.userImages).forEach((img) => {
        const b = image(img);
        if (b) blocks.push(b);
      });
      const textEl = turn.querySelector(SEL.userText);
      const lines = textEl ? [...textEl.querySelectorAll('.query-text-line, p')].map((p) => p.textContent ?? '') : [];
      const text = (lines.length ? lines.join('\n') : (textEl?.textContent ?? '')).trim();
      if (text) blocks.push({ type: 'text', text });
      if (blocks.length) messages.push({ id: `u${i}`, role: 'user', blocks });
    } else {
      const thoughts = turn.querySelector(SEL.modelThoughts);
      if (thoughts) {
        const t = htmlToMarkdown(thoughts);
        if (t) blocks.push({ type: 'reasoning', title: 'Thinking', text: t });
      }
      const md = turn.querySelector(SEL.modelText);
      if (md) {
        const text = htmlToMarkdown(md);
        if (text) blocks.push({ type: 'markdown', text });
      }
      turn.querySelectorAll(SEL.modelImages).forEach((img) => {
        const b = image(img);
        if (b) blocks.push(b);
      });
      if (blocks.length) messages.push({ id: `a${i}`, role: 'assistant', blocks });
    }
  });

  const firstUser = messages.find((m) => m.role === 'user')?.blocks.find((b) => b.type === 'text') as { text: string } | undefined;
  const title =
    doc.querySelector(SEL.title)?.textContent?.trim() ||
    (doc.title && !/^(Google )?Gemini$/i.test(doc.title.trim()) ? doc.title.replace(/\s*[-|]\s*Gemini$/i, '').trim() : '') ||
    firstUser?.text.split('\n')[0].slice(0, 80) ||
    'Gemini conversation';
  return { id: geminiConversationId(new URL(url).pathname) ?? '', title, source: 'gemini', url, messages, assets };
}

/**
 * Scrolls the history to the top until no older turns load. True when that settled: two looks in
 * a row found the same number of turns, with the history scrolled to its top.
 */
async function loadFullHistory(onProgress: (m: string) => void): Promise<boolean> {
  const scroller = document.querySelector<HTMLElement>(SEL.scroller);
  if (!scroller) return document.querySelectorAll(SEL.turn).length > 0;
  let count = -1;
  for (let i = 0; i < 40; i++) {
    const now = document.querySelectorAll(SEL.turn).length;
    if (now === count) return scroller.scrollTop <= 1;
    count = now;
    onProgress(`Loading earlier messages (${now})…`);
    scroller.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 700));
  }
  return false;
}

export const gemini: SiteAdapter = {
  source: 'gemini',
  hosts: ['gemini.google.com'],
  experimental: true,
  conversationId: (url) => geminiConversationId(url.pathname),
  async capture(url, onProgress, viaExtension) {
    if (!geminiConversationId(url.pathname)) throw new CaptureError('Open a Gemini conversation first.');
    const settled = await loadFullHistory((m) => onProgress(m, 0.05));
    const conv = parseGeminiDom(document, url.href);
    if (!settled)
      conv.incomplete = 'Gemini kept loading older messages, so the start of this chat may be missing. Scroll to the top of the chat and export again.';
    if (!conv.messages.length) throw new CaptureError('No messages found on this page. Gemini may have changed its layout.');
    await downloadAssets(conv, onProgress, async (src) => {
      try {
        const res = await pageFetch(src, { credentials: 'include' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '' };
      } catch {
        return viaExtension(src);
      }
    });
    return conv;
  },
};
