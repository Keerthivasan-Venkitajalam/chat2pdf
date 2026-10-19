import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adapterFor } from '../src/adapters';
import { parseDeepSeek } from '../src/adapters/deepseek/capture';
import { activeBranch, parseGrok } from '../src/adapters/grok/capture';
import { renderPdf } from '../src/engine/pdf';
import { filterConversation } from '../src/model/filter';
import { DEFAULT_OPTIONS, type Block } from '../src/model/types';
import { fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
const types = (blocks: Block[]) => blocks.map((b) => b.type);
const text = (b: Block | undefined) => (b && 'text' in b ? b.text : '');

describe('Grok adapter', () => {
  const { meta, responses } = fixture('grok-conversation.json');
  const conv = parseGrok(meta, responses, 'https://grok.com/c/0b6f3c2e-8a41-4d0e-9f7b-5c1a2d3e4f50');

  it('follows the newest branch and skips control responses', () => {
    expect(JSON.stringify(conv)).not.toContain('OLD-REGENERATED-AWAY');
    expect(JSON.stringify(conv)).not.toContain('control');
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(conv).toMatchObject({ source: 'grok', title: 'Kalman filter intuition', model: 'grok-4', createdAt: '2026-10-10T09:00:00.000Z' });
  });

  it('prefers the branch shown on the page', () => {
    const path = activeBranch(
      responses.filter((r: any) => !r.isControl),
      new Set(['r1', 'r2-old']),
    );
    expect(path.map((r) => r.responseId)).toEqual(['r1', 'r2-old']);
  });

  it('reads uploads, thinking, citations and generated images', () => {
    const [u, a, , a2] = conv.messages;
    expect(types(u.blocks)).toEqual(['image', 'attachment', 'text']);
    expect(conv.assets['grok-file-fm1'].pointer).toBe('https://assets.grok.com/users/u1/fm1/content');
    expect(u.blocks[1]).toMatchObject({ name: 'sensor-log.csv', size: 20480 });
    expect(types(a.blocks)).toEqual(['reasoning', 'markdown', 'sources']);
    const md = text(a.blocks[1]);
    expect(md).not.toContain('grok:render');
    expect(md).toContain('**Kalman gain** [[1]](https://en.wikipedia.org/wiki/Kalman_filter):');
    expect(md).toContain('[[2]](https://www.kalmanfilter.net/kalman1d.html)');
    expect(types(a2.blocks)).toEqual(['markdown', 'image']);
    expect(Object.values(conv.assets).map((x) => x.pointer)).toContain('https://assets.grok.com/users/u1/generated/g1/image.jpg');
  });

  it('typesets to PDF', async () => {
    for (const a of Object.values(conv.assets)) a.data = makePng(240, 160, 200);
    const opts = { ...DEFAULT_OPTIONS, includeReasoning: true };
    const { pdf, fallbacks } = await renderPdf(filterConversation(conv, opts), opts, await nodeCompiler());
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'sample-grok.pdf'), pdf);
    expect(fallbacks).toEqual({ math: 0, images: 0, messages: 0 });
  }, 120_000);
});

describe('DeepSeek adapter', () => {
  const conv = parseDeepSeek(fixture('deepseek-history.json'), 'https://chat.deepseek.com/a/chat/s/7d0c5b1e-2f3a-4c5d-8e9f-0a1b2c3d4e5f');

  it('follows the branch ending at the current message', () => {
    expect(JSON.stringify(conv)).not.toContain('EDITED-AWAY');
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(conv).toMatchObject({ source: 'deepseek', title: 'Prime sieve in Python', model: 'deepseek-reasoner' });
    expect(conv.createdAt).toBe(new Date(1760083200123).toISOString());
  });

  it('reads fragment-based messages', () => {
    const [u, a] = conv.messages;
    expect(types(u.blocks)).toEqual(['attachment', 'text']);
    expect(text(u.blocks[1])).toBe('Write a sieve of Eratosthenes.\nUse numpy if it helps.');
    expect(types(a.blocks)).toEqual(['reasoning', 'markdown', 'sources']);
    const md = text(a.blocks[1]);
    expect(md).toContain('$p^2$ [[1]](https://en.wikipedia.org/wiki/Sieve_of_Eratosthenes):');
    expect(md).toContain('[[2]](https://numpy.org/doc/stable/)');
    expect(md).not.toContain('citation:');
  });

  it('reads legacy flat messages', () => {
    const a = conv.messages[3];
    expect(types(a.blocks)).toEqual(['reasoning', 'markdown', 'sources']);
    expect(text(a.blocks[1])).toContain('[[1]](https://cp-algorithms.com/algebra/sieve-of-eratosthenes.html)');
  });

  it('reports API errors', () => {
    expect(() => parseDeepSeek({ code: 0, data: { biz_code: 3, biz_msg: 'session not found' } }, 'https://chat.deepseek.com/a/chat/s/x')).toThrow(
      /session not found/,
    );
  });

  it('typesets to PDF', async () => {
    const opts = { ...DEFAULT_OPTIONS, includeReasoning: true };
    const { pdf, fallbacks } = await renderPdf(filterConversation(conv, opts), opts, await nodeCompiler());
    writeFileSync(join(OUT, 'sample-deepseek.pdf'), pdf);
    expect(fallbacks).toEqual({ math: 0, images: 0, messages: 0 });
  }, 120_000);
});

describe('site routing (Grok, DeepSeek)', () => {
  it.each([
    ['https://grok.com/c/0b6f3c2e-8a41-4d0e-9f7b-5c1a2d3e4f50', 'grok', true],
    ['https://grok.com/', 'grok', false],
    ['https://chat.deepseek.com/a/chat/s/7d0c5b1e-2f3a-4c5d-8e9f-0a1b2c3d4e5f', 'deepseek', true],
    ['https://chat.deepseek.com/', 'deepseek', false],
  ])('%s → %s', (url, source, isConversation) => {
    const a = adapterFor(url)!;
    expect(a.source).toBe(source);
    expect(!!a.conversationId(new URL(url))).toBe(isConversation);
  });
});
