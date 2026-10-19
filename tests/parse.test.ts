import { describe, expect, it } from 'vitest';
import { activePath, applyContentReferences, parseConversation } from '../src/adapters/chatgpt/parse';
import { filterConversation } from '../src/model/filter';
import { DEFAULT_OPTIONS } from '../src/model/types';
import { splitFences } from '../src/markdown/fences';
import { fixture } from './helpers';

const api = fixture('chatgpt-conversation.json');

describe('ChatGPT adapter', () => {
  const conv = parseConversation(api);

  it('follows only the active branch', () => {
    const ids = activePath(api).map((n) => n.id);
    expect(ids).toContain('u2');
    expect(ids).not.toContain('u2-old');
    expect(JSON.stringify(conv)).not.toContain('EDITED-AWAY');
  });

  it('drops hidden system and context messages', () => {
    expect(JSON.stringify(conv)).not.toContain('I am a data scientist');
    expect(conv.messages[0].role).toBe('user');
  });

  it('alternates user and assistant turns, merging tool steps into one turn', () => {
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    const turn2 = conv.messages[3].blocks.map((b) => b.type);
    expect(turn2).toEqual(['code', 'output', 'image', 'markdown', 'document']);
  });

  it('keeps user text verbatim but lifts pasted code into a code block', () => {
    const blocks = conv.messages[0].blocks;
    expect(blocks.map((b) => b.type)).toEqual(['text', 'code', 'text']);
    expect(blocks[0]).toMatchObject({ type: 'text', text: expect.stringContaining('*please*') });
    expect(blocks[1]).toMatchObject({ type: 'code', language: 'python' });
  });

  it('attaches the reasoning recap as the reasoning title', () => {
    const r = conv.messages[1].blocks.find((b) => b.type === 'reasoning');
    expect(r).toMatchObject({ title: 'Thought for 9s', text: expect.stringContaining('Subtract the max') });
  });

  it('registers images once and lists non-image attachments', () => {
    expect(Object.keys(conv.assets).sort()).toEqual(['file-CHART1', 'file-PLOT1']);
    const user2 = conv.messages[2].blocks;
    expect(user2.filter((b) => b.type === 'image')).toHaveLength(1);
    expect(user2.find((b) => b.type === 'attachment')).toMatchObject({ name: 'attention-is-all-you-need.pdf', size: 2215000 });
  });

  it('turns canvas documents into document blocks', () => {
    const doc = conv.messages[3].blocks.find((b) => b.type === 'document');
    expect(doc).toMatchObject({ title: 'Softmax cheat sheet', content: expect.stringContaining('Stable form') });
  });

  it('replaces citation markers and collects sources', () => {
    const last = conv.messages[5];
    const text = last.blocks.find((b) => b.type === 'markdown') as any;
    expect(text.text).not.toMatch(/[-]|【/);
    const sources = last.blocks.find((b) => b.type === 'sources') as any;
    expect(sources.items.map((s: any) => s.url)).toContain('https://en.wikipedia.org/wiki/Softmax_function');
    const a1 = conv.messages[1].blocks.find((b) => b.type === 'markdown') as any;
    expect(a1.text).toContain('([numpy.org](https://numpy.org/doc/stable/reference/generated/numpy.exp.html))');
  });

  it('summarises web searches as tool notices', () => {
    const notice = conv.messages[5].blocks.find((b) => b.type === 'notice');
    expect(notice).toMatchObject({ text: 'Searched the web: softmax function name origin Bridle 1990', tool: true });
  });

  it('carries metadata', () => {
    expect(conv).toMatchObject({
      title: 'Softmax, charts and a quick literature check',
      model: 'gpt-5',
      url: 'https://chatgpt.com/c/68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f',
    });
    expect(conv.messages[1].model).toBe('gpt-5-thinking');
  });

  it('filters reasoning and tool activity by option', () => {
    const lean = filterConversation(conv, { ...DEFAULT_OPTIONS, includeReasoning: false, includeToolCalls: false });
    const types = lean.messages.flatMap((m) => m.blocks.map((b) => b.type));
    expect(types).not.toContain('reasoning');
    expect(types).not.toContain('output');
    expect(types).toContain('image');
    expect(types).toContain('document');
  });

  it('survives a payload with no current_node and junk content', () => {
    const conv2 = parseConversation({
      title: '',
      mapping: {
        a: { id: 'a', parent: null, children: ['b'], message: { id: 'a', author: { role: 'user' }, content: { content_type: 'text', parts: ['hi', null] } } },
        b: { id: 'b', parent: 'a', children: [], message: { id: 'b', author: { role: 'assistant' }, content: { content_type: 'mystery_type' } } },
      },
    } as any);
    expect(conv2.title).toBe('ChatGPT conversation');
    expect(conv2.messages).toHaveLength(2);
    expect(conv2.messages[1].blocks[0]).toMatchObject({ type: 'notice', tool: true });
  });
});

describe('citations', () => {
  it('uses alt text, then first item link, and strips stray markers', () => {
    const out = applyContentReferences('Ax By Cz', {
      content_references: [
        { matched_text: 'x', alt: ' (alt)' },
        { matched_text: 'y', items: [{ title: 'T', url: 'https://example.com/a', attribution: 'Ex' }] },
      ],
    });
    expect(out.text).toBe('A (alt) B ([Ex](https://example.com/a)) C');
    expect(out.sources).toEqual([{ title: 'T', url: 'https://example.com/a' }]);
  });
});

describe('splitFences', () => {
  it('handles unclosed fences and tildes', () => {
    expect(splitFences('a\n~~~js\nx\n~~~\nb\n```\nopen')).toEqual([
      { kind: 'text', text: 'a' },
      { kind: 'code', lang: 'js', text: 'x' },
      { kind: 'text', text: 'b' },
      { kind: 'code', lang: '', text: 'open' },
    ]);
  });
});
