import { describe, expect, it } from 'vitest';
import { parsePerplexity } from '../src/adapters/perplexity/capture';
import { contextPack } from '../src/export/handoff';
import { citation } from '../src/model/cite';
import { filterConversation, messageCount } from '../src/model/filter';
import { type Conversation, DEFAULT_OPTIONS } from '../src/model/types';

const conv = (n: number, extra: Partial<Conversation> = {}): Conversation => ({
  id: 'c1',
  title: 'Planning the budget',
  source: 'claude',
  model: 'Claude Opus 5.5',
  url: 'https://claude.ai/chat/abc',
  createdAt: '2026-12-01T10:00:00Z',
  assets: {},
  messages: Array.from({ length: n }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 ? 'assistant' : 'user',
    blocks:
      i % 2
        ? [
            { type: 'markdown', text: `Answer ${i}. ${'word '.repeat(40)}` },
            { type: 'reasoning', text: 'secret thoughts' },
          ]
        : [{ type: 'text', text: `Question ${i}: my key is sk-proj-${'a1'.repeat(20)}` }],
  })),
  ...extra,
});

describe('message count on the cover', () => {
  it('says the chat is whole, a part, or may be longer', () => {
    expect(messageCount(filterConversation(conv(4), DEFAULT_OPTIONS))).toBe('All 4 messages');
    expect(messageCount(filterConversation(conv(4), { ...DEFAULT_OPTIONS, messageIds: ['m0', 'm1'] }))).toBe('2 of 4 messages');
    expect(messageCount({ ...conv(4), incomplete: 'cut' })).toBe('4 messages (the chat may be longer)');
  });

  it('reads every question of a Perplexity thread up to the API limit', () => {
    const entries = Array.from({ length: 200 }, (_, i) => ({ query_str: `q${i}`, answer: `a${i}` }));
    expect(parsePerplexity({ entries }, 'https://www.perplexity.ai/search/x').messages.filter((m) => m.role === 'user').length).toBe(200);
  });
});

describe('continue in another AI', () => {
  it('writes one compact message, without reasoning or secrets', () => {
    const p = contextPack(conv(4));
    expect(p.text).toContain('I am continuing a conversation I had with Claude (Claude Opus 5.5)');
    expect(p.text).toContain('### Me\n\nQuestion 0');
    expect(p.text).toContain('### Claude\n\nAnswer 1.');
    expect(p.text).not.toContain('secret thoughts');
    expect(p.text).not.toContain('sk-proj-');
    expect(p.omitted).toBe(0);
    expect(p.tokens).toBe(Math.ceil(p.text.length / 4));
  });

  it('keeps the first question and the latest messages when the chat is too long', () => {
    const p = contextPack(conv(40), 3000);
    expect(p.omitted).toBeGreaterThan(0);
    expect(p.text).toContain('Question 0');
    expect(p.text).toContain('Answer 39');
    expect(p.text).toContain(`(${p.omitted} earlier messages left out to fit)`);
    expect(p.text.length).toBeLessThan(3400);
  });
});

describe('cite this chat', () => {
  const c = {
    source: 'chatgpt' as const,
    title: 'Photosynthesis basics',
    url: 'https://chatgpt.com/c/123',
    model: 'GPT-5',
    createdAt: '2026-03-14T09:00:00Z',
    firstPrompt: 'Explain how photosynthesis turns light into chemical energy in plants, step by step please',
  };
  const accessed = new Date('2026-12-18T12:00:00Z');
  it('formats APA, MLA, Chicago and BibTeX', () => {
    expect(citation(c, 'apa', accessed)).toBe('OpenAI. (2026). ChatGPT (GPT-5, Mar 14 version) [Large language model]. https://chatgpt.com/c/123');
    expect(citation(c, 'mla', accessed)).toBe(
      '“Explain how photosynthesis turns light into chemical energy in plants, step by…” prompt. ChatGPT, GPT-5 version, OpenAI, 14 Mar. 2026, chatgpt.com/c/123.',
    );
    expect(citation(c, 'chicago', accessed)).toBe(
      'ChatGPT (GPT-5), response to “Explain how photosynthesis turns light into chemical energy in plants, step by…,” OpenAI, March 14, 2026, https://chatgpt.com/c/123.',
    );
    const bib = citation(c, 'bibtex', accessed);
    expect(bib.startsWith('@misc{openai2026photosynthesis,')).toBe(true);
    expect(bib).toContain('author = {{OpenAI}}');
    expect(bib).toContain('howpublished = {\\url{https://chatgpt.com/c/123}}');
    expect(bib).toContain('Accessed 2026-12-18');
  });
});
