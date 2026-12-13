// Reads a ZIP through its index, unpacking only the files asked for. Data exports can be
// several gigabytes (every image and file ever uploaded), so they are never loaded whole.

export interface ArchiveFile {
  /** Path inside the archive. */
  name: string;
  /** Unpacked size in bytes. */
  size: number;
  stream(): Promise<ReadableStream<Uint8Array>>;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const NOT_A_ZIP = 'This file is not a complete ZIP. Download the export again.';

async function view(blob: Blob, from: number, to: number): Promise<DataView> {
  return new DataView(await blob.slice(Math.max(0, from), to).arrayBuffer());
}

const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

/** Where the index is and how many files it lists, from the end of the file. */
async function findIndex(zip: Blob): Promise<{ offset: number; size: number; count: number }> {
  // The end record is the last 22 bytes, unless a comment of up to 64 KB follows it.
  const tail = await view(zip, zip.size - 22 - 0xffff, zip.size);
  let at = tail.byteLength - 22;
  while (at >= 0 && !(tail.getUint32(at, true) === END && at + 22 + tail.getUint16(at + 20, true) === tail.byteLength)) at--;
  if (at < 0) throw new Error(NOT_A_ZIP);
  const index = { count: tail.getUint16(at + 10, true), size: tail.getUint32(at + 12, true), offset: tail.getUint32(at + 16, true) };
  if (index.count !== 0xffff && index.size !== 0xffffffff && index.offset !== 0xffffffff) return index;

  // ZIP64, for archives over 4 GB or with over 65,535 files: the real numbers are in another record.
  if (at < 20 || tail.getUint32(at - 20, true) !== LOCATOR64) throw new Error(NOT_A_ZIP);
  const recordAt = u64(tail, at - 12);
  const record = await view(zip, recordAt, recordAt + 56);
  if (record.byteLength < 56 || record.getUint32(0, true) !== END64) throw new Error(NOT_A_ZIP);
  return { count: u64(record, 32), size: u64(record, 40), offset: u64(record, 48) };
}

export async function readZip(zip: Blob): Promise<ArchiveFile[]> {
  const index = await findIndex(zip);
  const v = await view(zip, index.offset, index.offset + index.size);
  const bytes = new Uint8Array(v.buffer);
  const files: ArchiveFile[] = [];
  for (let at = 0, n = 0; n < index.count; n++) {
    if (at + 46 > v.byteLength || v.getUint32(at, true) !== CENTRAL) throw new Error(NOT_A_ZIP);
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    let packed = v.getUint32(at + 20, true);
    let size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true);
    const extraLength = v.getUint16(at + 30, true);
    let offset = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));

    // ZIP64 sizes, in this order and only for the fields that overflowed.
    for (let x = at + 46 + nameLength, end = x + extraLength; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) {
      if (v.getUint16(x, true) !== 1) continue;
      let field = x + 4;
      const next = () => {
        field += 8;
        return u64(v, field - 8);
      };
      if (size === 0xffffffff) size = next();
      if (packed === 0xffffffff) packed = next();
      if (offset === 0xffffffff) offset = next();
    }
    at += 46 + nameLength + extraLength + v.getUint16(at + 32, true);
    if (name.endsWith('/')) continue;

    const [packedSize, start] = [packed, offset];
    files.push({
      name,
      size,
      async stream() {
        if (flags & 1) throw new Error('This ZIP is protected with a password.');
        if (method !== 0 && method !== 8) throw new Error(`"${name}" is packed in a way this page cannot read.`);
        const head = await view(zip, start, start + 30);
        if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw new Error(NOT_A_ZIP);
        const data = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const raw = zip.slice(data, data + packedSize).stream() as ReadableStream<Uint8Array>;
        return method === 0 ? raw : raw.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
      },
    });
  }
  return files;
}
