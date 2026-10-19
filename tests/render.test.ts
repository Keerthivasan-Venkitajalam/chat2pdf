import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { renderPdf } from '../src/engine/pdf';
import { renderMarkdown } from '../src/export/markdown';
import { conversationText, filterConversation } from '../src/model/filter';
import { loadScriptFonts } from '../src/engine/fonts';
import { DEFAULT_OPTIONS, type Conversation, type ExportOptions } from '../src/model/types';
import { fileFontCache, fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');

function sample(): Conversation {
  const conv = parseConversation(fixture('chatgpt-conversation.json'));
  conv.assets['file-PLOT1'].data = makePng(400, 240, 0);
  conv.assets['file-CHART1'].data = makePng(640, 400, 60);
  return conv;
}

const pageCount = (pdf: Uint8Array) =>
  (
    Buffer.from(pdf)
      .toString('latin1')
      .match(/\/Type\s*\/Page[^s]/g) ?? []
  ).length;

describe('PDF rendering', () => {
  beforeAll(() => mkdirSync(OUT, { recursive: true }));

  for (const variant of [
    { name: 'light', opts: { includeReasoning: true, includeTimestamps: true } },
    { name: 'dark', opts: { theme: 'dark', paper: 'us-letter', reading: { ...DEFAULT_OPTIONS.reading, font: 'libertinus' } } },
  ] as Array<{ name: string; opts: Partial<ExportOptions> }>) {
    it(`renders the sample chat (${variant.name})`, async () => {
      const opts = { ...DEFAULT_OPTIONS, ...variant.opts };
      const conv = filterConversation(sample(), opts);
      const { pdf, fallbacks } = await renderPdf(conv, opts, await nodeCompiler());
      writeFileSync(join(OUT, `sample-${variant.name}.pdf`), pdf);
      expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
      expect(pageCount(pdf)).toBeGreaterThan(1);
      // \weirdmacro has no Typst equivalent and must fall back, not fail.
      expect(fallbacks.math).toBeGreaterThanOrEqual(1);
      expect(fallbacks.images).toBe(0);
      expect(fallbacks.messages).toBe(0);
      // Tagged for screen readers: a structure tree, the language, and alternative text on
      // every formula (its LaTeX) and figure. `npm run check:pdfua` runs the full PDF/UA-1 check.
      const raw = Buffer.from(pdf).toString('latin1');
      const count = (re: RegExp) => (raw.match(re) ?? []).length;
      expect(raw).toContain('/StructTreeRoot');
      expect(raw).toMatch(/\/Lang\s*\(en/);
      expect(count(/\/S\s*\/Formula/g)).toBeGreaterThanOrEqual(8);
      expect(count(/\/Alt\s*[(<]/g)).toBeGreaterThanOrEqual(count(/\/S\s*\/Formula/g) + count(/\/S\s*\/Figure/g));
    }, 120_000);
  }

  it('fetches fonts for scripts the bundled fonts lack (network)', async () => {
    const conv = filterConversation(sample(), DEFAULT_OPTIONS);
    const loaded = await loadScriptFonts(conversationText(conv), fetch, fileFontCache());
    expect(loaded.families).toEqual(['Noto Sans SC', 'Noto Sans Tamil']);
    expect(loaded.failed).toEqual([]);
    const { pdf } = await renderPdf(conv, DEFAULT_OPTIONS, await nodeCompiler(loaded.fonts), {
      extraFontFamilies: loaded.families,
    });
    writeFileSync(join(OUT, 'sample-scripts.pdf'), pdf);
    const text = Buffer.from(pdf).toString('latin1');
    expect(text).toMatch(/NotoSansTamil/);
    expect(text).toMatch(/NotoSansSC/);
  }, 180_000);

  it('falls back when an image is corrupt', async () => {
    const conv = sample();
    conv.assets['file-CHART1'].data = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
    ]);
    const { pdf, fallbacks } = await renderPdf(conv, DEFAULT_OPTIONS, await nodeCompiler());
    expect(pdf.length).toBeGreaterThan(1000);
    expect(fallbacks.images).toBe(1);
  }, 120_000);

  it('survives hostile text', async () => {
    const conv: Conversation = {
      id: 'x',
      title: 'Hostile "title" #set page(width: 1pt) \\ $',
      source: 'chatgpt',
      assets: {},
      messages: [
        { id: '1', role: 'user', blocks: [{ type: 'text', text: '#panic("boom") ]) } $ " \\ // /* @ref <label> = heading\n- not a list' }] },
        {
          id: '2',
          role: 'assistant',
          blocks: [
            {
              type: 'markdown',
              text: '# ]})\n\n**#panic()** `#x` [link](javascript:alert(1)) <br> <script>x</script>\n\n| a |\n|---|\n| #b |\n\n$$\n\\frac{\n$$',
            },
            { type: 'code', language: 'weird lang"', code: '"); panic("x' },
          ],
        },
      ],
    };
    const { pdf } = await renderPdf(conv, DEFAULT_OPTIONS, await nodeCompiler());
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
  }, 120_000);

  it('handles a long conversation', async () => {
    const base = sample();
    const messages = Array.from({ length: 40 }, (_, i) => base.messages.map((m) => ({ ...m, id: `${m.id}-${i}` }))).flat();
    const conv = { ...base, messages };
    const t0 = Date.now();
    const { pdf } = await renderPdf(conv, DEFAULT_OPTIONS, await nodeCompiler());
    const ms = Date.now() - t0;
    writeFileSync(join(OUT, 'sample-long.pdf'), pdf);
    console.log(`240 messages → ${pageCount(pdf)} pages, ${(pdf.length / 1024).toFixed(0)} KB in ${ms} ms`);
    expect(pageCount(pdf)).toBeGreaterThan(40);
  }, 300_000);
});

describe('Markdown export', () => {
  it('bundles images into a zip with deduplicated assets', async () => {
    const conv = sample();
    conv.assets['file-CHART1'].data = conv.assets['file-PLOT1'].data; // same bytes twice
    const { ext, bytes } = await renderMarkdown(filterConversation(conv, DEFAULT_OPTIONS), DEFAULT_OPTIONS);
    expect(ext).toBe('zip');
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['assets/image-01.png', 'conversation.md']);
    const md = strFromU8(files['conversation.md']);
    writeFileSync(join(OUT, 'sample.md'), md);
    expect(md).toMatch(/^---\ntitle: "Softmax, charts and a quick literature check"/);
    expect(md).toContain('## You');
    expect(md).toContain('![loss.png](assets/image-01.png)');
    expect(md).toContain('```python\nimport numpy as np');
    expect(md).toContain('**Sources**');
    expect(md).not.toContain('EDITED-AWAY');
  });

  it('emits a plain .md when there are no images', async () => {
    const conv = { ...sample(), assets: {} };
    const { ext } = await renderMarkdown(conv, DEFAULT_OPTIONS);
    expect(ext).toBe('md');
  });
});
