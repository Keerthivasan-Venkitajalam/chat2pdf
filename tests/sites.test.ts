import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { adapterFor } from '../src/adapters';
import { parseClaude } from '../src/adapters/claude/parse';
import { parseGeminiDom } from '../src/adapters/gemini/capture';
import { parsePerplexity } from '../src/adapters/perplexity/capture';
import { renderPdf } from '../src/engine/pdf';
import { filterConversation } from '../src/model/filter';
import { DEFAULT_OPTIONS, type Block } from '../src/model/types';
import { fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
const types = (blocks: Block[]) => blocks.map((b) => b.type);

describe('Claude adapter', () => {
  const conv = parseClaude(fixture('claude-conversation.json'));

  it('follows the active branch and keeps turn order', () => {
    expect(JSON.stringify(conv)).not.toContain('EDITED-AWAY');
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(conv).toMatchObject({
      source: 'claude',
      title: 'Token bucket rate limiter',
      model: 'claude-sonnet-4-5-20250929',
      url: 'https://claude.ai/chat/4b7c2a10-5d6e-4f80-9a1b-2c3d4e5f6a7b',
    });
  });

  it('reads user text, uploaded images and attachments', () => {
    const u = conv.messages[0].blocks;
    expect(types(u)).toEqual(['image', 'text', 'attachment']);
    expect(conv.assets['f-img-1']).toMatchObject({ pointer: '/api/org-1/files/f-img-1/preview', name: 'architecture.png' });
    expect(u[2]).toMatchObject({ name: 'config.yaml', size: 812 });
  });

  it('turns thinking into reasoning with its summary', () => {
    expect(conv.messages[1].blocks[0]).toMatchObject({ type: 'reasoning', title: 'Thought process · Working out the refill maths' });
  });

  it('shows each artifact once, in its final version, where it last changed', () => {
    const first = conv.messages[1].blocks.find((b) => b.type === 'notice');
    expect(first).toMatchObject({ text: 'Created “TokenBucket.ts” (latest version shown below)' });
    const doc = conv.messages[3].blocks.find((b) => b.type === 'document') as Extract<Block, { type: 'document' }>;
    expect(doc).toMatchObject({ title: 'TokenBucket.ts', language: 'typescript' });
    expect(doc.content).toContain('static backoff(n: number');
    expect(conv.messages.flatMap((m) => m.blocks).filter((b) => b.type === 'document' && b.title === 'TokenBucket.ts')).toHaveLength(1);
  });

  it('renders SVG artifacts as images', () => {
    const img = conv.messages[3].blocks.find((b) => b.type === 'image') as Extract<Block, { type: 'image' }>;
    expect(img.caption).toBe('Retry flow');
    expect(new TextDecoder().decode(conv.assets[img.assetId].data)).toMatch(/^<svg/);
  });

  it('summarises tools and collects sources', () => {
    const a = conv.messages[3].blocks;
    expect(a[0]).toMatchObject({ type: 'notice', text: 'Searched the web: retry storm exponential backoff jitter', tool: true });
    expect(a.find((b) => b.type === 'code')).toMatchObject({ language: 'javascript', title: 'Analysis tool' });
    expect(a.find((b) => b.type === 'output')).toMatchObject({ text: '[0.1,0.2,0.4,0.8,1.6,3.2]' });
    const sources = a.find((b) => b.type === 'sources') as Extract<Block, { type: 'sources' }>;
    expect(sources.items.map((s) => s.title)).toEqual(['Exponential Backoff And Jitter', 'Timeouts, retries and backoff with jitter']);
  });

  it('extracts legacy <antArtifact> tags', () => {
    expect(types(conv.messages[5].blocks)).toEqual(['markdown', 'document', 'markdown']);
    expect(conv.messages[5].blocks[1]).toMatchObject({ title: 'Rate limiting notes' });
  });

  it('typesets to PDF with Claude styling', async () => {
    conv.assets['f-img-1'].data = makePng(360, 200, 20);
    const opts = { ...DEFAULT_OPTIONS, includeReasoning: true };
    const { pdf, fallbacks } = await renderPdf(filterConversation(conv, opts), opts, await nodeCompiler());
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'sample-claude.pdf'), pdf);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(fallbacks).toEqual({ math: 0, images: 0, messages: 0 });
  }, 120_000);
});

describe('Gemini adapter (DOM)', () => {
  const html = readFileSync(join(ROOT, 'tests', 'fixtures', 'gemini-page.html'), 'utf8');
  const { document } = parseHTML(html);
  const conv = parseGeminiDom(document as unknown as Document, 'https://gemini.google.com/app/abc123def456');

  it('reads turns, code, math, tables and images from the page', () => {
    expect(conv).toMatchObject({ source: 'gemini', id: 'abc123def456', title: 'Binary search in Rust' });
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    const md = (conv.messages[1].blocks.find((b) => b.type === 'markdown') as { text: string }).text;
    expect(md).toContain('```rust\nfn binary_search');
    expect(md).toContain('\\(O(\\log n)\\)');
    expect(md).toContain('| Case | Steps |');
    expect(md).not.toMatch(/Copy code|content_copy/);
    expect(conv.messages[1].blocks[0]).toMatchObject({ type: 'reasoning' });
    expect(Object.values(conv.assets).map((a) => a.pointer)).toEqual(['https://lh3.googleusercontent.com/generated-chart.png']);
  });
});

describe('Perplexity adapter', () => {
  it('reads the block-based thread shape', () => {
    const conv = parsePerplexity(fixture('perplexity-thread.json'), 'https://www.perplexity.ai/search/what-is-jepa-AbC123');
    expect(conv.title).toBe('What is JEPA?');
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect((conv.messages[1].blocks[0] as { text: string }).text).toContain('Joint Embedding Predictive Architecture');
    expect((conv.messages[1].blocks[1] as Extract<Block, { type: 'sources' }>).items[0].url).toBe('https://arxiv.org/abs/2301.08243');
    expect((conv.messages[3].blocks[0] as { text: string }).text).toContain('V-JEPA');
  });
});

describe('site routing', () => {
  it.each([
    ['https://chatgpt.com/c/68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f', 'chatgpt', true],
    ['https://chatgpt.com/', 'chatgpt', false],
    ['https://claude.ai/chat/4b7c2a10-5d6e-4f80-9a1b-2c3d4e5f6a7b', 'claude', true],
    ['https://claude.ai/new', 'claude', false],
    ['https://gemini.google.com/app/abc123def456', 'gemini', true],
    ['https://www.perplexity.ai/search/what-is-jepa-AbC123', 'perplexity', true],
  ])('%s → %s', (url, source, isConversation) => {
    const a = adapterFor(url)!;
    expect(a.source).toBe(source);
    expect(!!a.conversationId(new URL(url))).toBe(isConversation);
  });

  it('ignores other sites', () => {
    expect(adapterFor('https://example.com/')).toBeUndefined();
  });
});
