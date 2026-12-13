import { describe, expect, it } from 'vitest';
import { downloadAssets, pool } from '../src/adapters/types';
import { base64Chunks, concatBytes, fromBase64, toBase64 } from '../src/messaging';
import type { Conversation } from '../src/model/types';

describe('extension messaging helpers', () => {
  it('round-trips bytes through base64, including large buffers', () => {
    const bytes = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
    expect(Buffer.compare(fromBase64(toBase64(bytes)), bytes)).toBe(0);
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
  });

  it('splits large payloads into ordered chunks and reassembles them', () => {
    const bytes = new Uint8Array(20 * 1024 * 1024).map((_, i) => i % 251);
    const chunks = [...base64Chunks(bytes)];
    expect(chunks.length).toBe(3);
    expect(chunks.map((c) => c.last)).toEqual([false, false, true]);
    // Buffer comparison: a deep equality diff of 20 MB would exhaust the heap.
    expect(Buffer.compare(concatBytes(chunks.map((c) => fromBase64(c.b64))), bytes)).toBe(0);
    // About 1.5 s alone, but CPU-bound: it runs beside the WebAssembly typesetting tests.
  }, 30_000);

  it('sends a single empty chunk for an empty file', () => {
    expect([...base64Chunks(new Uint8Array())]).toEqual([{ b64: '', last: true }]);
  });
});

describe('adapter helpers', () => {
  it('pool runs every task with bounded concurrency', async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await pool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      done.push(n);
      running--;
    });
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });

  it('downloadAssets fills in data, records failures and reports progress', async () => {
    const conv: Conversation = {
      id: 'c',
      title: 't',
      source: 'chatgpt',
      messages: [],
      assets: {
        a: { id: 'a', name: 'a.png', mimeType: '', pointer: 'ok' },
        b: { id: 'b', name: 'b.png', mimeType: 'image/png', pointer: 'broken' },
        c: { id: 'c', name: 'c.png', mimeType: 'image/png', data: new Uint8Array([1]) },
      },
    };
    const progress: string[] = [];
    await downloadAssets(
      conv,
      (m) => progress.push(m),
      async (pointer) => {
        if (pointer === 'broken') throw new Error('HTTP 403');
        return { data: new Uint8Array([9, 9]), mimeType: 'image/png', name: 'renamed.png' };
      },
    );
    expect(conv.assets.a).toMatchObject({ data: new Uint8Array([9, 9]), mimeType: 'image/png', name: 'renamed.png' });
    expect(conv.assets.b.error).toBe('HTTP 403');
    expect(conv.assets.c.data).toEqual(new Uint8Array([1]));
    expect(progress).toEqual(['Downloading images (1/2)…', 'Downloading images (2/2)…']);
  });
});
