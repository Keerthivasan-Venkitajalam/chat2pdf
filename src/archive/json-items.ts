export interface JsonItem {
  /** Byte range in the stream, to read this item again later. */
  start: number;
  end: number;
  text: string;
}

/**
 * The items of a JSON array, one at a time, without parsing the whole file: a long history is
 * hundreds of megabytes of JSON, more than a browser can hold as one string. A file that is a
 * single object counts as one item.
 */
export async function* jsonItems(stream: ReadableStream<Uint8Array>): AsyncGenerator<JsonItem> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let depth = 0;
  let inString = false;
  let escaped = false;
  /** The depth items are at: 1 inside an array, 0 for a single object. */
  let level = -1;
  let start = -1;
  let held: Uint8Array[] = [];
  let offset = 0;

  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    let from = 0;
    for (let i = 0; i < chunk.length; i++) {
      // Quotes, brackets and backslashes are single bytes that never occur inside a UTF-8 character.
      const c = chunk[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === 0x5c) escaped = true;
        else if (c === 0x22) inString = false;
      } else if (c === 0x22) inString = true;
      else if (c === 0x7b || c === 0x5b) {
        if (level < 0) level = c === 0x5b ? 1 : 0;
        if (depth === level && start < 0) {
          start = offset + i;
          from = i;
        }
        depth++;
      } else if (c === 0x7d || c === 0x5d) {
        depth--;
        if (start >= 0 && depth === level) {
          held.push(chunk.subarray(from, i + 1));
          const text = held.map((part) => decoder.decode(part, { stream: true })).join('') + decoder.decode();
          yield { start, end: offset + i + 1, text };
          start = -1;
          held = [];
        }
      }
    }
    if (start >= 0) held.push(chunk.subarray(from));
    offset += chunk.length;
  }
  if (level < 0) throw new Error('This file is not a list of chats.');
  if (depth !== 0 || inString) throw new Error('This file ends too early. Download the export again.');
}
