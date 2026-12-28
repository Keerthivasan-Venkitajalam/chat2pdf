// Subpath imports: the package root also pulls in the on-screen renderer.
import { createTypstCompiler, type TypstCompiler } from '@myriaddreamin/typst.ts/compiler';
import { loadFonts } from '@myriaddreamin/typst.ts/dist/esm/options.init.mjs';
import { renderJson, renderText } from '../export/data';
import { renderDocx } from '../export/docx';
import { renderHtml } from '../export/html';
import { renderMarkdown } from '../export/markdown';
import { conversationText, fileNameFor, filterConversation } from '../model/filter';
import { redactConversation } from '../model/redact';
import { themeFor } from '../model/looks';
import { FONTS } from '../model/reading';
import type { Conversation, ExportOptions } from '../model/types';
import { drawDiagrams } from './diagrams';
import { browserFontCache, BUNDLED_FONTS, LOOK_FONTS, labelLocale, loadScriptFonts, WEB_FONTS } from './fonts';
import { convertToPng, rasteriseSvg } from './images';
import { renderPdf, type TypstCompilerLike } from './pdf';

// Runs in the engine host: the offscreen document (Chrome, Edge) or the
// background page (Firefox, Safari), both extension pages with a DOM.

export interface ExportOutput {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
  notes: string[];
}

/** URL of a file shipped with the extension (WXT's PublicPath type doesn't know generated assets). */
const assetUrl = (path: string) => (browser.runtime.getURL as (p: string) => string)(path);

let bundled: Promise<Uint8Array[]> | undefined;
let current: { key: string; compiler: Promise<TypstCompiler> } | undefined;

function bundledFonts(): Promise<Uint8Array[]> {
  bundled ??= Promise.all(BUNDLED_FONTS.map(loadFont));
  return bundled;
}

/** One compiler per font set; recreated only when a chat or its look needs different fonts. */
async function compilerFor(extraFonts: Uint8Array[], key: string): Promise<TypstCompilerLike> {
  if (current?.key !== key) {
    const previous = current;
    current = {
      key,
      compiler: (async () => {
        const c = createTypstCompiler();
        const fonts = [...(await bundledFonts()), ...extraFonts];
        await c.init({ getModule: () => assetUrl('/typst/compiler.wasm'), beforeBuild: [loadFonts(fonts, { assets: false })] });
        return c;
      })(),
    };
    previous?.compiler.then((c) => (c as any).compiler?.free?.()).catch(() => {});
  }
  return (await current.compiler) as unknown as TypstCompilerLike;
}

export async function runExport(conv: Conversation, options: ExportOptions, onProgress: (message: string, fraction?: number) => void): Promise<ExportOutput> {
  let filtered = filterConversation(conv, options);
  if (!filtered.messages.length) throw new Error('This conversation has no messages to export.');
  const notes: string[] = [];
  if (options.hideSecrets !== false) {
    const { conversation, count } = redactConversation(filtered);
    filtered = conversation;
    if (count) notes.push(`${count} password${count > 1 ? 's or keys' : ' or key'} hidden`);
  }
  if (conv.incomplete) notes.push(conv.incomplete);
  const missing = Object.values(conv.assets).filter((a) => !a.data?.length).length;
  if (missing) notes.push(`${missing} image${missing > 1 ? 's' : ''} could not be loaded`);

  if (options.format === 'markdown') {
    onProgress('Writing Markdown…', 0.6);
    const md = await renderMarkdown(filtered, options);
    return { bytes: md.bytes, mimeType: md.mimeType, filename: fileNameFor(conv.title, md.ext), notes };
  }
  if (options.format === 'json') {
    onProgress('Writing JSON…', 0.6);
    return { bytes: renderJson(filtered), mimeType: 'application/json', filename: fileNameFor(conv.title, 'json'), notes };
  }
  if (options.format === 'txt') {
    onProgress('Writing text…', 0.6);
    return { bytes: renderText(filtered, options), mimeType: 'text/plain', filename: fileNameFor(conv.title, 'txt'), notes };
  }

  // PDF, Word and HTML draw Mermaid diagrams.
  if (options.renderDiagrams) {
    onProgress('Drawing diagrams…', 0.36);
    try {
      const { failed } = await drawDiagrams(filtered, assetUrl('/mermaid/mermaid.esm.min.mjs'), assetUrl('/fonts/Inter-Regular.ttf'));
      if (failed) notes.push(`${failed} diagram${failed > 1 ? 's' : ''} shown as source (Mermaid could not read ${failed > 1 ? 'them' : 'it'})`);
    } catch (e) {
      console.warn('[Chat2PDF] diagrams unavailable', e);
      notes.push(`diagrams shown as source (${e instanceof Error ? e.message : String(e)})`);
    }
  }

  if (options.format === 'html' && options.clipboard) {
    // Pasted into Docs, Notion or Word: no embedded fonts, which would only bloat the clipboard.
    onProgress('Copying…', 0.6);
    return { bytes: renderHtml(filtered, options, { web: [] }), mimeType: 'text/html', filename: fileNameFor(conv.title, 'html'), notes };
  }
  if (options.format === 'html') {
    onProgress('Writing web page…', 0.6);
    const files = FONTS[options.reading.font].files;
    const reading =
      options.reading.font === 'inter' ? undefined : { regular: await loadFont(files.regular), bold: files.bold ? await loadFont(files.bold) : undefined };
    const web = await Promise.all(WEB_FONTS[options.look ?? 'classic'].map(async (f) => ({ ...f, data: await loadFont(`web/${f.file}`) })));
    return { bytes: renderHtml(filtered, options, { reading, web }), mimeType: 'text/html', filename: fileNameFor(conv.title, 'html'), notes };
  }

  if (options.format === 'docx') {
    onProgress('Writing Word document…', 0.6);
    // Embed the fonts so the document looks the same on computers without them.
    const theme = themeFor(options);
    const load = async (name?: string) => (name ? loadFont(name) : undefined);
    const files = theme?.ownFonts ? theme.files : FONTS[options.reading.font].files;
    const fontFiles = {
      regular: await loadFont(files.regular),
      bold: await load(files.bold),
      italic: await load(files.italic),
      boldItalic: await load(files.boldItalic),
    };
    const labelFiles =
      theme?.ownFonts && theme.fonts.label === 'Inter' ? { regular: await loadFont('Inter-Regular.ttf'), bold: await loadFont('Inter-Bold.ttf') } : undefined;
    const monoFiles = {
      regular: await loadFont('JetBrainsMono-Regular.ttf'),
      bold: await loadFont('JetBrainsMono-Bold.ttf'),
      italic: await loadFont('JetBrainsMono-Italic.ttf'),
    };
    const { bytes, fallbacks } = await renderDocx(filtered, options, { convertImage: convertToPng, fontFiles, monoFiles, labelFiles, rasterise: rasteriseSvg });
    if (fallbacks.math) notes.push(`${fallbacks.math} formula${fallbacks.math > 1 ? 's' : ''} kept as LaTeX source`);
    if (fallbacks.images) notes.push(`${fallbacks.images} image${fallbacks.images > 1 ? 's' : ''} could not be embedded`);
    return {
      bytes,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filename: fileNameFor(conv.title, 'docx'),
      notes,
    };
  }

  const theme = themeFor(options);
  // With a reading-comfort font in place of the look's own, only its formula font is left to load.
  const lookFonts = ((theme && LOOK_FONTS[theme.look]) ?? []).filter((f) => theme?.ownFonts || f.includes('Math'));
  let families: string[] = [];
  let extra: Uint8Array[] = [];
  let scripts: string[] = [];
  if (options.extraFonts) {
    const loaded = await loadScriptFonts(conversationText(filtered), fetch, browserFontCache(), !!theme?.serif && theme.ownFonts);
    families = loaded.families;
    extra = loaded.fonts;
    scripts = loaded.scripts;
    if (families.length) onProgress(`Loaded fonts for ${loaded.scripts.join(', ')}`, 0.4);
    if (loaded.failed.length) notes.push(`Could not download fonts for ${loaded.failed.join(', ')}`);
  }

  onProgress('Starting the typesetter…', 0.45);
  const compiler = await compilerFor([...(await Promise.all(lookFonts.map(loadFont))), ...extra], [...lookFonts, ...families].join('|'));
  const { pdf, fallbacks } = await renderPdf(filtered, { ...options, locale: labelLocale(options.locale, scripts) }, compiler, {
    extraFontFamilies: families,
    convertImage: convertToPng,
    onProgress: (m) => onProgress(m, m.startsWith('Typesetting') ? 0.7 : 0.55),
  });
  if (fallbacks.math) notes.push(`${fallbacks.math} formula${fallbacks.math > 1 ? 's' : ''} shown as LaTeX source`);
  if (fallbacks.images) notes.push(`${fallbacks.images} image${fallbacks.images > 1 ? 's' : ''} could not be decoded`);
  if (fallbacks.messages) notes.push(`${fallbacks.messages} message${fallbacks.messages > 1 ? 's' : ''} shown as plain text`);
  return { bytes: pdf, mimeType: 'application/pdf', filename: fileNameFor(conv.title, 'pdf'), notes };
}

async function loadFont(name: string): Promise<Uint8Array> {
  const res = await fetch(assetUrl(`/fonts/${name}`));
  if (!res.ok) throw new Error(`Missing bundled font ${name}`);
  return new Uint8Array(await res.arrayBuffer());
}
