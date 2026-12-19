import type { Block, Conversation, Message } from '../../model/types';
import { htmlToMarkdown } from '../html';
import { CaptureError, type SiteAdapter } from '../types';

// Gemini Notebook (notebook.google.com, formerly NotebookLM) has no public API, so this adapter
// reads the open notebook's page: its title, the notebook summary, the sources, and the chat,
// with each citation turned into a footnote naming its source. Selectors reflect the page as of
// December 2026 and will need updating when Google changes it; hence "experimental".

const SEL = {
  title: 'editable-project-title',
  summary: '.notebook-summary',
  message: 'chat-message',
  user: '.from-user-container .message-text-content',
  answer: '.to-user-container .message-text-content',
  thinking: 'thinking-chain-view',
  citation: 'button.citation-marker',
  sourceTitle: 'source-picker .source-title, .source-title',
  scroller: '.chat-panel-content, chat-panel',
};

export function notebookId(path: string): string | null {
  return /\/notebook\/([0-9a-f-]{8,})/i.exec(path)?.[1] ?? null;
}

/** "3: Notes.txt" → [3, "Notes.txt"], from a citation marker's label. */
function citationOf(button: Element): { n: string; source: string; quote?: string } | undefined {
  const label = button.querySelector('[aria-label]')?.getAttribute('aria-label') ?? button.getAttribute('aria-label') ?? '';
  const quote = button.getAttribute(QUOTE) || undefined;
  const m = /^\s*(\d+)\s*:\s*(.+)$/.exec(label);
  if (m) return { n: m[1], source: m[2].trim(), quote };
  const n = button.textContent?.trim() ?? '';
  return /^\d+$/.test(n) ? { n, source: '', quote } : undefined;
}

/** Where capture leaves the passage a citation quotes, read from its popover. */
const QUOTE = 'data-c2p-quote';

/** A quoted passage shortened for a footnote: whole words, about 240 characters. */
export function shortQuote(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= 240) return one;
  const cut = one.slice(0, 240);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 180))}…`;
}

/**
 * Opens each citation's popover in the page for a moment to read the passage it quotes, and
 * leaves it on the marker for the export. At most `limit` citations, one per number in an answer.
 */
export async function readQuotes(limit = 150, onProgress?: (m: string) => void): Promise<number> {
  let read = 0;
  for (const answer of document.querySelectorAll(SEL.answer)) {
    const seen = new Set<string>();
    for (const b of answer.querySelectorAll<HTMLElement>(SEL.citation)) {
      const c = citationOf(b);
      if (!c || seen.has(c.n) || read >= limit) continue;
      seen.add(c.n);
      b.click();
      let panel: Element | null = null;
      for (let k = 0; k < 10 && !panel; k++) {
        await new Promise((r) => setTimeout(r, 60));
        panel = document.querySelector('.citation-tooltip-panel');
      }
      const text = (panel as HTMLElement | null)?.innerText ?? panel?.textContent ?? '';
      // The popover starts with the source's name; the rest is the passage.
      const quote = c.source && text.trim().startsWith(c.source) ? text.trim().slice(c.source.length) : text;
      if (quote.trim()) b.setAttribute(QUOTE, shortQuote(quote));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (document.querySelector('.citation-tooltip-panel')) b.click();
      read++;
      if (read % 10 === 0) onProgress?.(`Reading citations (${read})…`);
    }
  }
  return read;
}

/**
 * An answer's rendered content → Markdown with footnotes. Gemini Notebook draws headings and
 * paragraphs as classed divs and citations as numbered buttons; they become Markdown headings and
 * footnote references, with one footnote per cited source at the end of the answer.
 */
export function answerMarkdown(el: Element, prefix: string): string {
  const clone = el.cloneNode(true) as Element;
  for (const t of clone.querySelectorAll(SEL.thinking)) t.remove();
  const doc = clone.ownerDocument;
  for (const div of clone.querySelectorAll('div.paragraph')) {
    const level = /\bheading(\d)\b/.exec(div.className)?.[1];
    if (!level) continue;
    const h = doc.createElement(`h${Math.min(6, Math.max(1, Number(level)))}`);
    // Moved, not copied as HTML: Google's pages enforce Trusted Types, which forbid HTML strings.
    h.append(...div.childNodes);
    div.replaceWith(h);
  }
  // Citations: a placeholder Turndown leaves alone, turned into footnote references afterwards.
  const notes = new Map<string, { source: string; quote?: string }>();
  for (const b of clone.querySelectorAll(SEL.citation)) {
    const c = citationOf(b);
    const holder = b.parentElement?.tagName === 'SPAN' && b.parentElement.childElementCount === 1 ? b.parentElement : b;
    if (!c) {
      holder.remove();
      continue;
    }
    if (!notes.has(c.n)) notes.set(c.n, { source: c.source, quote: c.quote });
    holder.replaceWith(doc.createTextNode(`C2PFN${c.n}C2PFN`));
  }
  let md = htmlToMarkdown(clone)
    .replace(/\s*C2PFN(\d+)C2PFN/g, (_, n: string) => `[^${prefix}-${n}]`)
    // Several citations in a row: one space-free run of references.
    .replace(/\](\s+)\[\^/g, '][^');
  if (notes.size) {
    const defs = [...notes]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([n, { source, quote }]) => `[^${prefix}-${n}]: ${source || `Source ${n}`}${quote ? `: “${quote}”` : ''}`);
    md += `\n\n${defs.join('\n')}`;
  }
  return md.trim();
}

/** Pure DOM → Conversation (testable with any DOM implementation). */
export function parseNotebookDom(doc: Document, url: string): Conversation {
  const titleEl = doc.querySelector(SEL.title);
  const title =
    (titleEl?.querySelector('input') as HTMLInputElement | null)?.value?.trim() ||
    titleEl?.textContent?.trim() ||
    doc.title.replace(/\s*-\s*(Gemini Notebook|NotebookLM)$/i, '').trim() ||
    'Gemini Notebook';
  const messages: Message[] = [];

  const summary = doc.querySelector(SEL.summary);
  const sources = [...new Set([...doc.querySelectorAll(SEL.sourceTitle)].map((e) => e.textContent?.trim() ?? '').filter(Boolean))];
  const intro: Block[] = [];
  if (summary?.textContent?.trim()) intro.push({ type: 'document', title: 'Notebook summary', content: htmlToMarkdown(summary) });
  if (sources.length) intro.push({ type: 'markdown', text: `**Sources (${sources.length})**\n\n${sources.map((s) => `- ${s}`).join('\n')}` });
  if (intro.length) messages.push({ id: 'summary', role: 'assistant', blocks: intro });

  [...doc.querySelectorAll(SEL.message)].forEach((m, i) => {
    const user = m.querySelector(SEL.user);
    if (user) {
      const text = (user as HTMLElement).innerText ?? user.textContent ?? '';
      if (text.trim()) messages.push({ id: `q${i}`, role: 'user', blocks: [{ type: 'text', text: text.trim() }] });
      return;
    }
    const answer = m.querySelector(SEL.answer);
    if (!answer) return;
    const blocks: Block[] = [];
    const thinking = m.querySelector(`${SEL.thinking} .thinking-chain__content, ${SEL.thinking} [class*="content"]`);
    if (thinking?.textContent?.trim()) blocks.push({ type: 'reasoning', title: 'Thoughts', text: htmlToMarkdown(thinking) });
    const text = answerMarkdown(answer, `a${i}`);
    if (text) blocks.push({ type: 'markdown', text });
    if (blocks.length) messages.push({ id: `a${i}`, role: 'assistant', blocks });
  });

  return { id: notebookId(new URL(url).pathname) ?? '', title, source: 'notebook', url, messages, assets: {} };
}

/** Scrolls the chat to the top until no older messages load. True when that settled. */
async function loadFullChat(onProgress: (m: string) => void): Promise<boolean> {
  const scroller = document.querySelector<HTMLElement>(SEL.scroller);
  if (!scroller) return true;
  let count = -1;
  for (let i = 0; i < 30; i++) {
    const now = document.querySelectorAll(SEL.message).length;
    if (now === count) return true;
    count = now;
    onProgress(`Loading earlier messages (${now})…`);
    scroller.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}

export const notebook: SiteAdapter = {
  source: 'notebook',
  hosts: ['notebook.google.com', 'notebooklm.google.com'],
  experimental: true,
  conversationId: (url) => notebookId(url.pathname),
  async capture(url, onProgress) {
    if (!notebookId(url.pathname)) throw new CaptureError('Open a notebook first.');
    // The notebook loads after the page: wait for its title or chat.
    for (let i = 0; i < 20 && !document.querySelector(`${SEL.message}, ${SEL.summary}`); i++) await new Promise((r) => setTimeout(r, 300));
    const settled = await loadFullChat((m) => onProgress(m, 0.05));
    // The passage behind each citation, for its footnote. A popover that will not open costs nothing.
    try {
      await readQuotes(150, (m) => onProgress(m, 0.1));
    } catch {
      // Footnotes then name the source only.
    }
    const conv = parseNotebookDom(document, url.href);
    if (!conv.messages.length) throw new CaptureError('Nothing to export yet: this notebook has no summary or chat on the page.');
    if (!settled)
      conv.incomplete =
        'Gemini Notebook kept loading older messages, so the start of this chat may be missing. Scroll to the top of the chat and export again.';
    return conv;
  },
};
