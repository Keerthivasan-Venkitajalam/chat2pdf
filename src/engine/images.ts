export type ImageFormat = 'png' | 'jpg' | 'gif' | 'webp' | 'svg' | 'unknown';

export interface ImageInfo {
  format: ImageFormat;
  width?: number;
  height?: number;
}

/** Reads the format and pixel size from an image's header bytes. */
export function sniffImage(b: Uint8Array): ImageInfo {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

  if (b.length > 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { format: 'png', width: u32be(16), height: u32be(20) };
  if (b.length > 10 && ascii(0, 4) === 'GIF8') return { format: 'gif', width: u16le(6), height: u16le(8) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { format: 'jpg', height: u16be(i + 5), width: u16be(i + 7) };
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      i += 2 + u16be(i + 2);
    }
    return { format: 'jpg' };
  }
  if (b.length > 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4);
    if (chunk === 'VP8 ') return { format: 'webp', width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === 'VP8L')
      return {
        format: 'webp',
        width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
        height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
      };
    if (chunk === 'VP8X') return { format: 'webp', width: 1 + u24le(24), height: 1 + u24le(27) };
    return { format: 'webp' };
  }
  const head = new TextDecoder().decode(b.subarray(0, 1024));
  if (/<svg[\s>]/i.test(head)) {
    // Size from width/height attributes, else the viewBox.
    const tag = /<svg\b[^>]*>/i.exec(head)?.[0] ?? '';
    const num = (name: string) => Number(new RegExp(`\\b${name}="([\\d.]+)(px)?"`).exec(tag)?.[1]) || undefined;
    const vb = /viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(tag);
    return { format: 'svg', width: num('width') ?? (vb ? Number(vb[1]) : undefined), height: num('height') ?? (vb ? Number(vb[2]) : undefined) };
  }
  return { format: 'unknown' };
}

/** Draws a square SVG logo to a PNG of the given size. Browser-only. */
export async function rasteriseSvg(svg: string, px: number): Promise<Uint8Array> {
  const sized = svg.replace(/^<svg\b/, `<svg width="${px}" height="${px}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = new OffscreenCanvas(px, px);
    canvas.getContext('2d')!.drawImage(img, 0, 0, px, px);
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Formats the Typst compiler decodes natively. */
export const TYPST_FORMATS: ImageFormat[] = ['png', 'jpg', 'gif', 'webp', 'svg'];

/**
 * Re-encodes an image as PNG (AVIF, HEIC, BMP for the PDF engine; WebP and
 * SVG for Word). Browser-only: relies on the platform's decoders.
 */
export async function convertToPng(data: Uint8Array, mimeType: string): Promise<Uint8Array> {
  const blob = new Blob([data as BlobPart], { type: mimeType });
  let source: CanvasImageSource & { width: number; height: number };
  if (mimeType === 'image/svg+xml' && typeof Image !== 'undefined') {
    // createImageBitmap can't decode SVG; an <img> can (extension pages have a DOM).
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    source = img;
  } else {
    source = await createImageBitmap(blob);
  }
  // Vector input has no pixel size of its own: rasterise it sharply.
  const scale = mimeType === 'image/svg+xml' ? Math.min(2, 2000 / Math.max(source.width, source.height, 1)) : 1;
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  canvas.getContext('2d')!.drawImage(source, 0, 0, w, h);
  if ('close' in source) (source as ImageBitmap).close();
  const out = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await out.arrayBuffer());
}
