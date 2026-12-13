import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseClaude } from '../src/adapters/claude/parse';
import { jsonItems } from '../src/archive/json-items';
import { openArchive, searchChats, splitMatches } from '../src/archive/open';
import { readZip } from '../src/archive/zip';
import type { Conversation } from '../src/model/types';
import { fixture } from './helpers';

const file = (name: string, data: Uint8Array | string) => new File([data as BlobPart], name);
const json = (value: unknown) => strToU8(JSON.stringify(value));
const streamOf = (bytes: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
      c.close();
    },
  });
const textOf = async (f: { stream(): Promise<ReadableStream<Uint8Array>> }) => new Response(await f.stream()).text();
// The 8 bytes every PNG starts with, and enough of a header to read a size from.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 4, 0, 0, 0, 3, 8, 2, 0, 0, 0]);

const gpt = (id: string, over: Record<string, unknown> = {}) => ({ ...fixture('chatgpt-conversation.json'), conversation_id: id, id, ...over });
/** The Claude fixture as the data export has it: no links between messages, no pointer, no model, no file contents. */
function claudeExport(over: Record<string, unknown> = {}) {
  const raw = fixture('claude-conversation.json');
  const path = new Set(parseClaudePath(raw));
  return {
    uuid: raw.uuid,
    name: raw.name,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    account: { uuid: 'account' },
    chat_messages: raw.chat_messages
      .filter((m: any) => path.has(m.uuid))
      .map(({ parent_message_uuid, index, files_v2, ...m }: any) => ({ ...m, files: (files_v2 ?? []).map((f: any) => ({ file_name: f.file_name })) })),
    ...over,
  };
}
function parseClaudePath(raw: any): string[] {
  const byId = new Map<string, any>(raw.chat_messages.map((m: any) => [m.uuid, m]));
  const out: string[] = [];
  for (let m = byId.get(raw.current_leaf_message_uuid); m; m = byId.get(m.parent_message_uuid)) out.push(m.uuid);
  return out;
}

describe('splitting a JSON array without parsing all of it', () => {
  const items = [{ a: 'brace } in [ a "quoted\\" string' }, { b: { c: [1, { d: '😀 தமிழ்  ' }] } }, {}, { last: '\\' }];
  const bytes = strToU8(JSON.stringify(items, null, 1));

  it.each([1, 2, 3, 7, 64, 1 << 20])('gives the same items in chunks of %i bytes', async (size) => {
    const seen = [];
    for await (const { start, end, text } of jsonItems(streamOf(bytes, size))) {
      expect(new TextDecoder().decode(bytes.slice(start, end))).toBe(text);
      seen.push(JSON.parse(text));
    }
    expect(seen).toEqual(items);
  });

  it('takes a single object as one item, and an empty list as none', async () => {
    const all = async (s: string) => {
      const out = [];
      for await (const { text } of jsonItems(streamOf(strToU8(s), 5))) out.push(text);
      return out;
    };
    expect(await all('{"mapping":{"x":[]}}')).toEqual(['{"mapping":{"x":[]}}']);
    expect(await all(' [ ] ')).toEqual([]);
    await expect(all('[{"a":1},{"b"')).rejects.toThrow('ends too early');
    await expect(all('not json')).rejects.toThrow('not a list of chats');
  });
});

describe('reading a ZIP through its index', () => {
  const entries = { 'a.txt': strToU8('stored'), 'dir/ü.txt': strToU8('packed '.repeat(500)) };
  const zip = zipSync({ 'a.txt': [entries['a.txt'], { level: 0 }], 'dir/ü.txt': entries['dir/ü.txt'] });

  it('lists and unpacks stored and compressed files', async () => {
    const files = await readZip(new Blob([zip as BlobPart]));
    expect(files.map((f) => [f.name, f.size])).toEqual([
      ['a.txt', 6],
      ['dir/ü.txt', 3500],
    ]);
    expect(await textOf(files[0])).toBe('stored');
    expect(await textOf(files[1])).toBe('packed '.repeat(500));
  });

  it('finds the index behind a comment, and refuses files that are cut short', async () => {
    const commented = new Uint8Array([...zip, ...strToU8('hello')]);
    new DataView(commented.buffer).setUint16(zip.length - 2, 5, true);
    expect(await readZip(new Blob([commented]))).toHaveLength(2);
    await expect(readZip(new Blob([zip.slice(0, zip.length - 30) as BlobPart]))).rejects.toThrow('not a complete ZIP');
    await expect(readZip(new Blob(['tiny']))).rejects.toThrow('not a complete ZIP');
  });

  it('reads ZIP64 archives, as files over 4 GB are', async () => {
    // One stored file whose sizes and position are only in the 64-bit fields.
    const data = strToU8('from a very large archive');
    const name = strToU8('conversations.json');
    const u = (n: number, size: 2 | 4 | 8) => Array.from({ length: size }, (_, i) => (i < 4 ? (n >>> (8 * i)) & 255 : 0));
    const ff = [255, 255, 255, 255];
    const local = [
      ...u(0x04034b50, 4),
      ...u(45, 2),
      ...u(0, 2),
      ...u(0, 2),
      ...u(0, 4),
      ...u(0, 4),
      ...ff,
      ...ff,
      ...u(name.length, 2),
      ...u(0, 2),
      ...name,
      ...data,
    ];
    const extra = [...u(1, 2), ...u(24, 2), ...u(data.length, 8), ...u(data.length, 8), ...u(0, 8)];
    const central = [...u(0x02014b50, 4), ...u(45, 2), ...u(45, 2), ...u(0, 2), ...u(0, 2), ...u(0, 4), ...u(0, 4), ...ff, ...ff];
    central.push(...u(name.length, 2), ...u(extra.length, 2), ...u(0, 2), ...u(0, 2), ...u(0, 2), ...u(0, 4), ...ff, ...name, ...extra);
    const end64 = [
      ...u(0x06064b50, 4),
      ...u(44, 8),
      ...u(45, 2),
      ...u(45, 2),
      ...u(0, 4),
      ...u(0, 4),
      ...u(1, 8),
      ...u(1, 8),
      ...u(central.length, 8),
      ...u(local.length, 8),
    ];
    const locator = [...u(0x07064b50, 4), ...u(0, 4), ...u(local.length + central.length, 8), ...u(1, 4)];
    const end = [...u(0x06054b50, 4), ...u(0, 4), 255, 255, 255, 255, ...ff, ...ff, ...u(0, 2)];
    const files = await readZip(new Blob([new Uint8Array([...local, ...central, ...end64, ...locator, ...end])]));
    expect(files.map((f) => [f.name, f.size])).toEqual([['conversations.json', data.length]]);
    expect(await textOf(files[0])).toBe('from a very large archive');
  });

  it('says so when a file is password-protected', async () => {
    const locked = zip.slice();
    const v = new DataView(locked.buffer);
    const central = v.getUint32(locked.length - 6, true);
    v.setUint16(central + 8, v.getUint16(central + 8, true) | 1, true);
    await expect((await readZip(new Blob([locked])))[0].stream()).rejects.toThrow('password');
  });
});

describe('opening a data export', () => {
  it('reads every numbered conversations file of a ChatGPT export, newest first', async () => {
    const zip = zipSync({
      'conversations-000.json': json([gpt('one', { update_time: 1_700_000_000 }), gpt('two', { update_time: 1_750_000_000, title: 'New chat' })]),
      'conversations-001.json': json([gpt('three', { update_time: 1_720_000_000 }), { mapping: 5 }, gpt('empty', { mapping: {}, current_node: undefined })]),
      'shared_conversations.json': json([{ id: 'not a chat' }]),
      'user.json': json({ email: 'x' }),
    });
    const archive = await openArchive([file('export.zip', zip)]);
    expect(archive.chats.map((c) => c.id)).toEqual(['two', 'three', 'one']);
    expect(archive.chats.every((c) => c.source === 'chatgpt' && c.messages > 1)).toBe(true);
    expect(archive.unreadable).toBe(1);
    expect(archive.chats[2].url).toBe('https://chatgpt.com/c/one');
    // "New chat" is no title: the first question stands in for it.
    expect(archive.chats[0].title).not.toBe('New chat');
    expect((await archive.load(archive.chats[0])).title).toBe(archive.chats[0].title);
  });

  it('finds the images of a chat by their id, wherever they are, and says which are missing', async () => {
    const zip = zipSync({ 'conversations.json': json([gpt('one')]), 'dalle-generations/file-CHART1-0a1b.webp': PNG, 'file-PLOT12-other.png': PNG });
    const archive = await openArchive([file('export.zip', zip)]);
    const assets = Object.values((await archive.load(archive.chats[0])).assets);
    const chart = assets.find((a) => a.pointer?.endsWith('file-CHART1'))!;
    const plot = assets.find((a) => a.pointer?.endsWith('file-PLOT1'))!;
    expect(chart.data).toEqual(PNG);
    expect(chart.mimeType).toBe('image/png'); // by content, not by the misleading name
    expect(plot.data).toBeUndefined(); // file-PLOT12 is another file
    expect(plot.error).toBe('Not in the export');
  });

  it('reads a Claude export like the live chat, though its messages are a flat list', async () => {
    const archive = await openArchive([file('data-batch-0000.zip', zipSync({ 'conversations.json': json([claudeExport()]), 'users.json': json([]) }))]);
    const got = await archive.load(archive.chats[0]);
    const live = parseClaude(fixture('claude-conversation.json'));
    const said = (c: Conversation) => c.messages.map((m) => [m.role, m.blocks.filter((b) => b.type !== 'image' && b.type !== 'attachment')]);
    expect(got.messages.length).toBeGreaterThan(1);
    expect(said(got)).toEqual(said(live));
    expect(archive.chats[0]).toMatchObject({ source: 'claude', title: live.title, messages: live.messages.length });
  });

  it('copes with what real Claude exports contain', async () => {
    const message = (sender: string, content: unknown[], extra = {}) => ({ sender, text: '', content, created_at: '2026-01-01T00:00:00Z', ...extra });
    const archive = await openArchive([
      file(
        'conversations.json',
        json([
          claudeExport({ uuid: 'nothing said', chat_messages: [] }),
          claudeExport({
            uuid: 'untitled',
            name: '',
            chat_messages: [
              message('human', [{ type: 'text', text: 'Why is the sky blue?' }], {
                files: [{ file_name: 'sky.png' }, { file_name: 'notes.txt' }],
                attachments: [{ file_name: 'notes.txt' }],
              }),
              message('assistant', [{ type: 'tool_use', name: 'bash', input: { command: 'ls' } }]),
              message('human', [{ type: 'tool_result', name: 'bash', content: [{ type: 'text', text: 'a.txt' }] }]),
              message('assistant', [{ type: 'text', text: 'Rayleigh scattering.' }]),
            ],
          }),
        ]),
      ),
    ]);
    expect(archive.chats.map((c) => c.title)).toEqual(['Why is the sky blue?']);
    const conv = await archive.load(archive.chats[0]);
    // A turn of tool results is part of the answer, not something the person said.
    expect(conv.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(new Set(conv.messages.map((m) => m.id)).size).toBe(2);
    expect(conv.messages[0].blocks.filter((b) => b.type === 'attachment').map((b) => b.name)).toEqual(['notes.txt', 'sky.png']);
  });

  it('opens ZIPs inside a ZIP, several files at once, and keeps the newer copy of a chat', async () => {
    const inner = zipSync({ 'conversations.json': json([gpt('one', { title: 'Old title', update_time: 1 })]), 'file-CHART1-a.png': PNG });
    const outer = file('privacy.zip', zipSync({ 'Conversations__1.zip': inner, 'readme.html': strToU8('hi') }));
    const later = file('renamed (2).json', json([gpt('one', { title: 'New title', update_time: 2 })]));
    const archive = await openArchive([outer, later, file('claude.zip', zipSync({ 'conversations.json': json([claudeExport()]) }))]);
    expect(archive.chats.map((c) => [c.source, c.title]).sort()).toEqual([
      ['chatgpt', 'New title'],
      ['claude', claudeExport().name],
    ]);
    const conv = await archive.load(archive.chats.find((c) => c.source === 'chatgpt')!);
    expect(Object.values(conv.assets).some((a) => a.data)).toBe(true);
  });

  it('explains files that are not an export', async () => {
    await expect(openArchive([file('photos.zip', zipSync({ 'a.png': PNG }))])).rejects.toThrow('no chats in this file');
    await expect(openArchive([file('package.json', '{"name":"x"}')])).rejects.toThrow('format this version cannot read');
    await expect(openArchive([file('conversations.json', '[]')])).rejects.toThrow('no chats with messages');
  });

  it('never reads the parts of a ZIP it does not need', async () => {
    const big = new Uint8Array(5_000_000).fill(7);
    const zip = zipSync({ 'video.mp4': [big, { level: 0 }], 'conversations.json': json([gpt('one')]), 'file-CHART1-a.png': PNG });
    let read = 0;
    const counting = (blob: Blob): Blob =>
      new Proxy(blob, {
        get(target, key) {
          if (key === 'slice') return (a: number, b: number) => counting(target.slice(a, b));
          if (key === 'arrayBuffer' || key === 'stream' || key === 'text') read += target.size;
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    const archive = await openArchive([counting(file('export.zip', zip)) as File]);
    await archive.load(archive.chats[0]);
    expect(zip.length).toBeGreaterThan(5_000_000);
    expect(read).toBeLessThan(250_000);
  });
});

describe('searching everything that was said', () => {
  const chat = (id: string, title: string, text: string) => ({ id, title, url: '', source: 'claude' as const, messages: 2, text: `${title}\n${text}` });
  const chats = [
    chat('1', 'Token bucket', `${'How do I limit requests? '.repeat(9)}Use a leaky bucket.`),
    chat('2', 'Lunch', 'A café near the office (cheap).'),
    chat('3', 'Buckets', 'Nothing else.'),
  ];
  const ids = (q: string) => searchChats(chats, q).map((h) => h.chat.id);

  it('needs every word, in the title or the messages, in any case', () => {
    expect(ids('')).toEqual(['1', '2', '3']);
    expect(ids('bucket')).toEqual(['1', '3']);
    expect(ids('BUCKET leaky')).toEqual(['1']);
    expect(ids('CAFÉ')).toEqual(['2']);
    expect(ids('(cheap)')).toEqual(['2']); // not a pattern
    expect(ids('absent')).toEqual([]);
  });

  it('marks the matches in a text', () => {
    expect(splitMatches('A café, (cheap)', 'CAFÉ (cheap)')).toEqual(['A ', 'café', ', ', '(cheap)', '']);
    expect(splitMatches('nothing typed', ' ')).toEqual(['nothing typed']);
  });

  it('quotes the words around a match that the title does not show', () => {
    const [hit] = searchChats(chats, 'bucket leaky');
    expect(hit.excerpt).toMatch(/^….*Use a leaky bucket\.$/);
    expect(searchChats(chats, 'lunch')[0].excerpt).toBeUndefined();
  });
});
