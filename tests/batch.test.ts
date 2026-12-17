import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatgpt } from '../src/adapters/chatgpt/capture';
import { claude } from '../src/adapters/claude/capture';
import { CaptureError, LIST_PAGE, RateLimitError } from '../src/adapters/types';
import { RATE_LIMIT_WAITS_S, runBatch } from '../src/batch';
import { zipBatch } from '../src/export/batch';
import type { ChatSummary, Conversation } from '../src/model/types';

const chat = (id: string, extra: Partial<ChatSummary> = {}): ChatSummary => ({ id, title: `Chat ${id}`, url: `https://chatgpt.com/c/${id}`, ...extra });
const conv = {} as Conversation;

describe('running a batch', () => {
  const run = (chats: ChatSummary[], over: Partial<Parameters<typeof runBatch>[1]> = {}) => {
    const rendered: string[] = [];
    const reports: Array<[string, number | undefined]> = [];
    const slept: number[] = [];
    const result = runBatch(chats, {
      capture: async () => conv,
      render: async (c) => void rendered.push(c.id),
      report: (m, f) => void reports.push([m, f]),
      stopped: () => false,
      sleep: async (ms) => void slept.push(ms),
      ...over,
    });
    return { result, rendered, reports, slept };
  };

  it('exports every chat in order, with progress that only moves forward', async () => {
    const { result, rendered, reports } = run([chat('a'), chat('b'), chat('c')], {
      capture: async (_c, step) => {
        step('Reading conversation…', 0.05);
        step('Typesetting…', 0.7);
        return conv;
      },
    });
    expect(await result).toEqual({ done: 3, skipped: [] });
    expect(rendered).toEqual(['a', 'b', 'c']);
    const fractions = reports.map(([, f]) => f!);
    expect(fractions).toEqual([...fractions].sort((x, y) => x - y));
    expect(Math.max(...fractions)).toBeLessThan(1);
  });

  it('skips a chat that fails, whether reading or typesetting it, and says why', async () => {
    const { result, rendered } = run([chat('a'), chat('b'), chat('c')], {
      capture: async (c) => {
        if (c.id === 'a') throw new CaptureError('Deleted');
        return conv;
      },
      render: async (c) => {
        if (c.id === 'b') throw new Error('No messages');
        rendered.push(c.id);
      },
    });
    const { done, skipped } = await result;
    expect(done).toBe(1);
    expect(skipped.map((s) => [s.chat.id, s.reason])).toEqual([
      ['a', 'Deleted'],
      ['b', 'No messages'],
    ]);
  });

  it('waits out rate limits, then gives up on that chat only', async () => {
    let left = 2;
    const limited = run([chat('a')], {
      capture: async () => {
        if (left-- > 0) throw new RateLimitError('slow down');
        return conv;
      },
    });
    expect((await limited.result).done).toBe(1);
    expect(limited.slept.reduce((a, b) => a + b, 0)).toBe((RATE_LIMIT_WAITS_S[0] + RATE_LIMIT_WAITS_S[1]) * 1000);

    const always = run([chat('a'), chat('b')], {
      capture: async (c) => {
        if (c.id === 'a') throw new RateLimitError('slow down');
        return conv;
      },
    });
    expect(await always.result).toMatchObject({ done: 1, skipped: [{ reason: 'slow down' }] });
  });

  it('stops between chats, and while waiting for a rate limit', async () => {
    let stop = false;
    const between = run([chat('a'), chat('b'), chat('c')], {
      render: async () => {
        stop = true;
      },
      stopped: () => stop,
    });
    expect(await between.result).toMatchObject({ done: 1, skipped: [{ chat: { id: 'b' } }, { chat: { id: 'c' } }] });

    let pressed = false;
    let seconds = 0;
    const waiting = run([chat('a')], {
      capture: async () => {
        throw new RateLimitError('slow down');
      },
      sleep: async () => {
        seconds++;
        if (seconds === 3) pressed = true;
      },
      stopped: () => pressed,
    });
    expect(await waiting.result).toMatchObject({ done: 0, skipped: [{ reason: 'Stopped before this chat' }] });
    expect(seconds).toBe(3);
  });
});

describe('the ZIP', () => {
  const now = new Date(2026, 11, 13);
  it('dates files, numbers repeated titles and unpacks Markdown folders', () => {
    const md = zipSync({ 'conversation.md': strToU8('---\ntitle: "Ünïcode & #1"\n---\n\n![a](assets/a.png)\n'), 'assets/a.png': new Uint8Array([1]) });
    const { bytes, filename } = zipBatch(
      [
        {
          chat: chat('a', { title: 'Plan', updated: '2026-12-10T08:00:00Z' }),
          filename: 'Plan.pdf',
          bytes: strToU8('%PDF'),
          notes: ['1 image could not be downloaded'],
        },
        { chat: chat('b', { title: 'plan', updated: '2026-12-10T09:00:00Z' }), filename: 'plan.pdf', bytes: strToU8('%PDF'), notes: [] },
        { chat: chat('c', { title: 'Ünïcode & #1' }), filename: 'Ünïcode & #1.zip', bytes: md, notes: [] },
      ],
      [],
      'ChatGPT',
      now,
    );
    expect(filename).toBe('ChatGPT chats 2026-12-13 (3 chats).zip');
    const files = unzipSync(bytes);
    // Markdown chats become notes of an Obsidian vault, with a home note linking them.
    expect(Object.keys(files).sort()).toEqual(
      ['2026-12-10 Plan.pdf', '2026-12-10 plan (2).pdf', 'index.html', 'attachments/Ünïcode & #1/a.png', 'Chats/Ünïcode & #1.md', 'ChatGPT chats.md'].sort(),
    );
    const note = strFromU8(files['Chats/Ünïcode & #1.md']);
    expect(note).toContain(`](../attachments/${encodeURIComponent('Ünïcode & #1')}/a.png)`);
    expect(note).not.toContain('](assets/');
    expect(note).toContain('aliases: ["Ünïcode & #1"]');
    expect(strFromU8(files['ChatGPT chats.md'])).toContain('- [[Chats/Ünïcode & #1|Ünïcode & #1]]');
    const index = strFromU8(files['index.html']);
    // Links must survive spaces, # and & in titles.
    expect(index).toContain(`href="Chats/${encodeURIComponent('Ünïcode & #1')}.md"`);
    expect(index).toContain('1 image could not be downloaded');
    expect(index).not.toContain('Not exported');
  });

  it('lists what is missing and escapes titles', () => {
    const { bytes } = zipBatch(
      [{ chat: chat('a'), filename: 'Chat a.txt', bytes: strToU8('x'), notes: [] }],
      [{ chat: chat('b', { title: '<img src=x onerror=alert(1)>' }), reason: 'Deleted & gone' }],
      'Claude',
      now,
    );
    const index = strFromU8(unzipSync(bytes)['index.html']);
    expect(index).toContain('Not exported');
    expect(index).toContain('&lt;img src=x');
    expect(index).toContain('Deleted &amp; gone');
    expect(index).not.toContain('<img');
  });
});

describe('listing chats', () => {
  afterEach(() => vi.unstubAllGlobals());
  const serve = (routes: Record<string, (url: URL) => unknown>, origin: string) => {
    const asked: string[] = [];
    vi.stubGlobal('location', { href: `${origin}/`, origin });
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input);
      asked.push(url.pathname + url.search);
      const body = routes[url.pathname]?.(url);
      return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 429 });
    });
    return asked;
  };

  it('pages through ChatGPT history', async () => {
    const row = (i: number) => ({ id: `id-${i}`, title: i === 1 ? null : `T${i}`, update_time: i % 2 ? '2026-12-01T10:00:00.123456Z' : 1_764_583_200 });
    const asked = serve(
      {
        '/api/auth/session': () => ({ accessToken: 't' }),
        '/backend-api/conversations': (u) => {
          const offset = Number(u.searchParams.get('offset'));
          return { total: 60, items: Array.from({ length: Math.min(LIST_PAGE, 60 - offset) }, (_, i) => row(offset + i)) };
        },
      },
      'https://chatgpt.com',
    );
    const first = await chatgpt.list!();
    expect(first.chats).toHaveLength(50);
    expect(first.next).toBe('50');
    expect(first.chats[1]).toEqual({ id: 'id-1', title: 'Untitled chat', url: 'https://chatgpt.com/c/id-1', updated: '2026-12-01T10:00:00.123Z' });
    expect(first.chats[2].updated).toBe('2025-12-01T10:00:00.000Z');
    const last = await chatgpt.list!(first.next);
    expect(last.chats).toHaveLength(10);
    expect(last.next).toBeUndefined();
    expect(asked.at(-1)).toContain('offset=50');
  });

  it('reads Claude history, also when the whole list comes at once', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ uuid: `u${i}`, name: i ? `N${i}` : '', updated_at: '2026-12-01T10:00:00Z' }));
    let n = LIST_PAGE;
    serve(
      { '/api/organizations': () => [{ uuid: 'org', capabilities: ['chat'] }], '/api/organizations/org/chat_conversations': () => rows(n) },
      'https://claude.ai',
    );
    expect(await claude.list!()).toMatchObject({ next: '50', chats: { 0: { title: 'Untitled chat', url: 'https://claude.ai/chat/u0' } } });
    n = 180;
    const all = await claude.list!();
    expect(all.chats).toHaveLength(180);
    expect(all.next).toBeUndefined();
  });

  it('reports a rate limit as one, so a batch can wait', async () => {
    serve({ '/api/organizations': () => [{ uuid: 'org' }] }, 'https://claude.ai');
    await expect(claude.list!()).rejects.toBeInstanceOf(RateLimitError);
  });
});
