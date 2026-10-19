import { emitTypst, newHealState, type Emitted, type HealState, type PreparedImage } from '../export/typst/emit';
import type { Conversation, ExportOptions } from '../model/types';
import { sniffImage, TYPST_FORMATS } from './images';

/** The subset of the typst.ts compiler the renderer needs (injected so it runs in Node tests too). */
export interface TypstCompilerLike {
  addSource(path: string, source: string): void;
  mapShadow(path: string, content: Uint8Array): void;
  resetShadow(): void;
  compile(options: { mainFilePath: string; format?: any; diagnostics?: 'full' }): Promise<{
    result?: Uint8Array;
    diagnostics?: Array<{ path: string; range: string; severity: string; message: string }>;
  }>;
}

export interface RenderPdfOptions {
  /** Font families fetched for scripts the bundled fonts don't cover. */
  extraFontFamilies?: string[];
  /** Re-encodes images in formats the compiler can't decode. */
  convertImage?: (data: Uint8Array, mimeType: string) => Promise<Uint8Array>;
  onProgress?: (message: string) => void;
}

export interface RenderPdfResult {
  pdf: Uint8Array;
  /** Fragments and messages that fell back to simpler rendering. */
  fallbacks: { math: number; images: number; messages: number };
  /** Compiler warnings (e.g. a missing font family). */
  warnings: string[];
}

const PDF_FORMAT = 1; // CompileFormatEnum.pdf

export async function renderPdf(
  conv: Conversation,
  opts: ExportOptions,
  compiler: TypstCompilerLike,
  { extraFontFamilies = [], convertImage, onProgress }: RenderPdfOptions = {},
): Promise<RenderPdfResult> {
  const images = await prepareImages(conv, convertImage);
  const heal = newHealState();
  const load = (doc: Emitted) => {
    compiler.resetShadow();
    for (const [path, src] of Object.entries(doc.files)) compiler.addSource(path, src);
    for (const [path, bytes] of Object.entries(doc.binaries)) compiler.mapShadow(path, bytes);
    for (const [path, bytes] of Object.entries(images.binaries)) compiler.mapShadow(path, bytes);
  };

  // Pass 1: evaluate the fragments alone (cheap, no layout) and switch broken
  // ones to their fallbacks. Typst stops at the first error per file, so this
  // takes one round per broken fragment.
  onProgress?.('Checking formulas…');
  for (let round = 0; ; round++) {
    const doc = emitTypst(conv, opts, images.prepared, heal, extraFontFamilies);
    if (!doc.fragCount) break;
    load(doc);
    compiler.addSource('/probe.typ', '#import "/frags.typ": *\n');
    const { diagnostics = [] } = await compiler.compile({ mainFilePath: '/probe.typ', format: PDF_FORMAT, diagnostics: 'full' });
    const bad = fragErrors(diagnostics, doc, heal);
    if (!bad.length) break;
    if (round > 400) {
      for (let i = 0; i < doc.fragCount; i++) heal.badFrags.add(i);
      break;
    }
    for (const i of bad) heal.badFrags.add(i);
  }

  // Pass 2: full layout. Errors here are image decoding problems or (should
  // never happen) a message the emitter got wrong; fall back and retry.
  onProgress?.('Typesetting…');
  for (let round = 0; round < 30; round++) {
    const doc = emitTypst(conv, opts, images.prepared, heal, extraFontFamilies);
    load(doc);
    const { result, diagnostics = [] } = await compiler.compile({ mainFilePath: '/main.typ', format: PDF_FORMAT, diagnostics: 'full' });
    const errors = diagnostics.filter((d) => d.severity === 'error');
    if (result && !errors.length) {
      const warnings = diagnostics.filter((d) => d.severity === 'warning').map((d) => d.message);
      return { pdf: result, fallbacks: countFallbacks(doc, heal), warnings: [...new Set(warnings)] };
    }
    const bad = fragErrors(errors, doc, heal);
    if (bad.length) {
      for (const i of bad) heal.badFrags.add(i);
      continue;
    }
    const msgs = messageErrors(errors, doc, heal);
    if (msgs.length) {
      for (const i of msgs) heal.plainMessages.add(i);
      continue;
    }
    const first = errors[0];
    throw new Error(first ? `Typesetting failed: ${first.message} (${first.path}:${first.range})` : 'Typesetting failed');
  }
  throw new Error('Typesetting failed after repeated fallbacks');
}

function lineOf(range: string): number {
  return Number.parseInt(range.split(':')[0] ?? '', 10);
}

function fragErrors(diags: Array<{ path: string; range: string; severity: string }>, doc: Emitted, heal: HealState): number[] {
  const out = new Set<number>();
  for (const d of diags) {
    if (d.severity !== 'error' || d.path !== '/frags.typ') continue;
    const idx = lineOf(d.range) - doc.fragLine0;
    if (idx >= 0 && idx < doc.fragCount && !heal.badFrags.has(idx)) out.add(idx);
  }
  return [...out];
}

function messageErrors(diags: Array<{ path: string; range: string; severity: string }>, doc: Emitted, heal: HealState): number[] {
  const out = new Set<number>();
  for (const d of diags) {
    if (d.severity !== 'error' || d.path !== '/main.typ') continue;
    const line = lineOf(d.range);
    const idx = doc.messageLines.findIndex(([a, b]) => line >= a && line <= b);
    if (idx >= 0 && !heal.plainMessages.has(idx)) out.add(idx);
  }
  return [...out];
}

function countFallbacks(doc: Emitted, heal: HealState) {
  let math = 0;
  let images = 0;
  const frags = doc.files['/frags.typ'].split('\n');
  for (const i of heal.badFrags) {
    const line = frags[i + doc.fragLine0] ?? '';
    // Images and diagrams fall back to a placeholder or to the diagram's source.
    if (line.includes('missing-image') || line.includes('codeblock(')) images++;
    else math++;
  }
  return { math, images, messages: heal.plainMessages.size };
}

interface PreparedImages {
  prepared: Record<string, PreparedImage>;
  binaries: Record<string, Uint8Array>;
}

async function prepareImages(conv: Conversation, convert?: (data: Uint8Array, mimeType: string) => Promise<Uint8Array>): Promise<PreparedImages> {
  const prepared: Record<string, PreparedImage> = {};
  const binaries: Record<string, Uint8Array> = {};
  let n = 0;
  for (const asset of Object.values(conv.assets)) {
    if (!asset.data?.length) continue;
    let data = asset.data;
    let info = sniffImage(data);
    if (!TYPST_FORMATS.includes(info.format)) {
      if (!convert) continue;
      try {
        data = await convert(data, asset.mimeType);
        info = sniffImage(data);
      } catch {
        continue;
      }
    }
    const path = `/assets/img${++n}.${info.format === 'unknown' ? 'png' : info.format}`;
    binaries[path] = data;
    prepared[asset.id] = { path, width: info.width ?? asset.width, height: info.height ?? asset.height };
  }
  return { prepared, binaries };
}
