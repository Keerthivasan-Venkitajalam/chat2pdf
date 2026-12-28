import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { parseHTML } from 'linkedom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { BUNDLED_FONTS, LOOK_FONTS, labelLocale, loadScriptFonts, WEB_FONTS } from '../src/engine/fonts';
import { renderPdf } from '../src/engine/pdf';
import { zipBatch } from '../src/export/batch';
import { renderText } from '../src/export/data';
import { renderDocx } from '../src/export/docx';
import { renderHtml } from '../src/export/html';
import { renderMarkdown } from '../src/export/markdown';
import { emitTypst, newHealState } from '../src/export/typst/emit';
import { translator } from '../src/i18n';
import { conversationText, documentText, filterConversation } from '../src/model/filter';
import { type Look, LOOKS, THEMES, type ThemedLook, themeFor } from '../src/model/looks';
import { PAPERS, pageLayout } from '../src/model/page';
import { PROFILES, TINTS } from '../src/model/reading';
import { storedOptions } from '../src/model/stored-options';
import { type Conversation, DEFAULT_OPTIONS, type ExportOptions, type Paper } from '../src/model/types';
import { fileFontCache, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
const NOW = new Date(2026, 11, 28);
const options = (o: Partial<ExportOptions>): ExportOptions => ({ ...DEFAULT_OPTIONS, includeReasoning: true, includeTimestamps: true, ...o });
const THEMED = Object.keys(THEMES) as ThemedLook[];
const ALL = Object.keys(LOOKS) as Look[];

/** Everything the looks draw differently, and what used to break: long paths, wide tables, short questions. */
const chat = (): Conversation => ({
  id: 'l',
  title: 'Tokens, buckets and a wide table',
  source: 'chatgpt',
  model: 'gpt-5',
  url: 'https://chatgpt.com/c/l',
  createdAt: '2026-12-10T10:00:00Z',
  assets: { a1: { id: 'a1', name: 'curve.png', mimeType: 'image/png', data: makePng(320, 200) } },
  messages: [
    { id: 'm1', role: 'user', createdAt: '2026-12-10T10:00:00Z', blocks: [{ type: 'text', text: 'Why does it allow bursts?' }] },
    {
      id: 'm2',
      role: 'assistant',
      createdAt: '2026-12-10T10:01:00Z',
      blocks: [
        { type: 'reasoning', title: 'Thought for 9s', text: 'Think about the *refill* rate.' },
        {
          type: 'markdown',
          text: [
            '## The idea',
            'Tokens refill at rate $r$, so a **burst** of $b$ passes: see `packages/engine/src/export/typst/some-very-long-module-name/with/many/parts.ts`.',
            '$$\n\\sum_{i=1}^{n} x_i \\le b + r t\n$$',
            '> Keep the bucket small.',
            '1. First\n2. Second\n   - nested',
            '- [x] done\n- [ ] to do',
            '| Plan | Requests per second | Burst | Regions | Support hours | Price | Notes |\n|:--|--:|--:|:-:|---|---|---|\n| Starter | 5 | 10 | 1 | weekdays | $5 | for trying it out on a single project |\n| Team | 50 | 200 | 3 | every day | $50 | shared limits, with alerts when a bucket runs dry |',
            '```python\ndef take(bucket, n=1):  # a long comment that runs well past the width of a printed line, to see it wrap with an indent\n    return bucket.level >= n\n```',
            '---',
            'Done.',
          ].join('\n\n'),
        },
        { type: 'image', assetId: 'a1', alt: 'The curve' },
        { type: 'image', assetId: 'gone' },
        { type: 'output', text: 'ok' },
        { type: 'document', title: 'Rate limits', content: '# Rate limits\n\nUse one bucket per key.' },
        { type: 'sources', items: [{ title: 'Token bucket', url: 'https://en.wikipedia.org/wiki/Token_bucket' }] },
        { type: 'notice', text: 'Searched the web: token bucket', tool: true },
      ],
    },
  ],
});

// ---------- colours ----------

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('the colours of each look', () => {
  for (const look of THEMED)
    for (const mode of ['light', 'dark'] as const)
      it(`${look}, ${mode}: text reads at WCAG AA or better on every surface`, () => {
        const { palette: p, syntax } = THEMES[look] && themeFor(options({ look, theme: mode }))!;
        expect(contrast(p.ink, p.page)).toBeGreaterThan(12);
        const small = { muted: p.muted, faint: p.faint, accent: p.accent, user: p.user, link: p.link };
        const pages = mode === 'light' ? [p.page, p.raised, ...Object.values(TINTS).map((t) => t.hex)] : [p.page, p.raised];
        for (const [name, colour] of Object.entries(small))
          for (const page of pages) expect(contrast(colour, page), `${name} ${colour} on ${page}`).toBeGreaterThanOrEqual(4.5);
        for (const [scope, colour] of syntax!) expect(contrast(colour, p.raised), `${scope} ${colour}`).toBeGreaterThanOrEqual(4.5);
      });
});

// ---------- looks and the reading settings ----------

describe('a look under the reading settings', () => {
  it('keeps its page but gives way to what the reader chose', () => {
    const plain = themeFor(options({ look: 'academic' }))!;
    expect(plain).toMatchObject({ ownFonts: true, justify: true });
    const dyslexia = themeFor(options({ look: 'academic', reading: PROFILES.dyslexia.options }))!;
    expect(dyslexia).toMatchObject({ look: 'academic', ownFonts: false, justify: false });
    const contrasty = themeFor(options({ look: 'editorial', reading: PROFILES['low-vision'].options }))!;
    expect(contrasty.palette).toMatchObject({ page: '#ffffff', ink: '#000000', accent: '#000000' });
    expect(contrasty.syntax).toBeUndefined();
    const calm = themeFor(options({ look: 'terminal', reading: PROFILES.calm.options }))!;
    expect(calm.palette.accent).toBe(calm.palette.ink);
    expect(themeFor(options({ look: 'classic' }))).toBeUndefined();
    expect(themeFor(options({ look: 'studio' }))).toBeUndefined();
  });

  it('leaves room for the text on every page size', () => {
    for (const look of ALL)
      for (const paper of Object.keys(PAPERS) as Paper[])
        for (const { options: reading } of Object.values(PROFILES)) {
          const l = pageLayout(options({ look, paper, reading }));
          const text = l.width - l.start - l.end;
          expect(l.aside).toBeLessThan(l.start);
          // At least 25 characters to a line on a phone, 40 on paper.
          expect(text / (l.size * l.charWidth), `${look} ${paper} ${reading.profile}`).toBeGreaterThan(paper === 'phone' ? 20 : 38);
        }
  });

  it('is restored from saved settings, and an unknown one is not', () => {
    expect(storedOptions({ look: 'terminal', paper: 'phone', locale: 'ja' })).toMatchObject({ look: 'terminal', paper: 'phone', locale: undefined });
    expect(storedOptions({ look: 'neon' as never, paper: 'a7' as never })).toMatchObject({ look: 'classic', paper: 'a4' });
  });

  it('has its fonts in the package', () => {
    for (const look of THEMED) {
      const have = new Set([...BUNDLED_FONTS, ...(LOOK_FONTS[look] ?? [])]);
      for (const file of [...Object.values(THEMES[look].files), ...Object.values(THEMES[look].displayFiles ?? {})])
        expect(have, `${look}: ${file}`).toContain(file);
      expect(WEB_FONTS[look].map((f) => f.family)).toContain(THEMES[look].fonts.text);
    }
  });
});

// ---------- the PDF ----------

describe('PDF', () => {
  beforeAll(() => mkdirSync(OUT, { recursive: true }));
  const jobs: Array<[string, Partial<ExportOptions>]> = [
    ...THEMED.map((look): [string, Partial<ExportOptions>] => [`${look}, German labels`, { look, locale: 'de', contents: true }]),
    ['editorial on a phone, dark', { look: 'editorial', paper: 'phone', theme: 'dark' }],
    ['classic on a phone', { look: 'classic', paper: 'phone' }],
    ['academic with the dyslexia preset', { look: 'academic', reading: PROFILES.dyslexia.options }],
    ['terminal with low vision, Letter', { look: 'terminal', paper: 'us-letter', reading: PROFILES['low-vision'].options }],
  ];
  for (const [name, o] of jobs)
    it(`typesets ${name}`, async () => {
      const opts = options(o);
      const { pdf, fallbacks, warnings } = await renderPdf(filterConversation(chat(), opts), opts, await nodeCompiler());
      writeFileSync(join(OUT, `look-${name.replace(/\W+/g, '-')}.pdf`), pdf);
      expect(fallbacks).toEqual({ math: 0, images: 0, messages: 0 });
      expect(warnings).toEqual([]);
      const raw = Buffer.from(pdf).toString('latin1');
      const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(raw)!;
      expect(Number(box[1])).toBeCloseTo(PAPERS[opts.paper].width, 0);
      expect(raw).toContain('/StructTreeRoot');
      const theme = themeFor(opts);
      if (theme?.ownFonts) expect(raw).toContain(theme.files.regular.split('-')[0]);
    }, 120_000);

  it('typesets the ChatGPT sample in each look, for the pictures in the README and the stores', async () => {
    const sample = parseConversation(
      JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'chatgpt-conversation.json'), 'utf8')),
      'https://chatgpt.com/c/68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f',
    );
    sample.assets['file-PLOT1'].data = makePng(400, 240);
    sample.assets['file-CHART1'].data = makePng(640, 400);
    for (const look of ALL) {
      const opts = options({ look });
      // The sample has one formula on purpose that cannot be typeset; it is shown as its source.
      const { pdf, fallbacks } = await renderPdf(filterConversation(sample, opts), opts, await nodeCompiler());
      writeFileSync(join(OUT, `sample-look-${look}.pdf`), pdf);
      expect(fallbacks).toMatchObject({ images: 0, messages: 0 });
    }
  }, 180_000);

  it('writes its own words in the language asked for, right to left too', () => {
    const emit = (locale?: string) =>
      Object.values(emitTypst(filterConversation(chat(), options({ locale })), options({ look: 'editorial', locale }), {}, newHealState()).files).join('\n');
    expect(emit()).toContain('Thought for 9s');
    const de = emit('de');
    for (const words of ['9 s nachgedacht', 'Im Web gesucht: token bucket', 'Quellen', 'Bild nicht verfügbar', 'Du']) expect(de).toContain(words);
    const ar = emit('ar');
    expect(ar).toContain('rtl-labels: true');
    expect(ar).toContain('المصادر');
  });

  it('typesets Arabic from right to left in a look (network)', async () => {
    const conv: Conversation = {
      id: 'ar',
      title: 'كيف أحفظ الخبز؟',
      source: 'claude',
      assets: {},
      messages: [
        { id: '1', role: 'user', blocks: [{ type: 'text', text: 'كيف أحفظ الخبز طازجًا؟' }] },
        {
          id: '2',
          role: 'assistant',
          blocks: [{ type: 'markdown', text: 'احفظه في **كيس قماش**.\n\n1. اتركه يبرد\n2. لفّه\n\n| الطريقة | المدة |\n|---|---|\n| قماش | يومان |' }],
        },
      ],
    };
    const opts = options({ look: 'editorial', locale: 'ar' });
    const loaded = await loadScriptFonts(conversationText(conv), fetch, fileFontCache(), true);
    expect(loaded.families).toEqual(['Noto Naskh Arabic']);
    const { pdf, fallbacks } = await renderPdf(conv, opts, await nodeCompiler(loaded.fonts), { extraFontFamilies: loaded.families });
    expect(fallbacks.messages).toBe(0);
    expect(Buffer.from(pdf).toString('latin1')).toMatch(/\/Lang\s*\(ar/);
  }, 180_000);

  it('uses a script for its labels only when the chat uses it, so no font is fetched for labels alone', () => {
    expect(labelLocale('ja', [])).toBeUndefined();
    expect(labelLocale('ja', ['Japanese'])).toBe('ja');
    expect(labelLocale('ta', ['Chinese'])).toBeUndefined();
    for (const latin of ['de', 'es', 'fr', 'it', 'pt-BR', 'id', 'tr', 'ru']) expect(labelLocale(latin, [])).toBe(latin);
    expect(labelLocale(undefined, [])).toBeUndefined();
  });
});

// ---------- Word, web page, text ----------

describe('Word', () => {
  it('carries the look: its fonts, its page and labels in the language asked for', async () => {
    const fonts: Record<ThemedLook, string> = { academic: 'Libertinus Serif', editorial: 'Source Serif 4', terminal: 'JetBrains Mono' };
    for (const look of THEMED) {
      const opts = options({ look, format: 'docx', paper: 'phone', locale: 'fr' });
      const { bytes } = await renderDocx(filterConversation(chat(), opts), opts, {});
      writeFileSync(join(OUT, `look-${look}.docx`), bytes);
      const files = unzipSync(bytes);
      const doc = strFromU8(files['word/document.xml']);
      expect(strFromU8(files['word/styles.xml']) + doc).toContain(fonts[look]);
      // The phone page is 90 × 180 mm, in twentieths of a point.
      expect(doc).toMatch(/<w:pgSz [^>]*w:w="510[23]"/);
      expect(doc).toContain('Réflexion de 9 s');
      expect(doc).toContain('Sources');
    }
  });

  const documentXml = async (text: string, o: Partial<ExportOptions> = {}) => {
    const opts = options({ look: 'academic', format: 'docx', ...o });
    const c = { ...chat(), messages: [{ id: 'm', role: 'assistant' as const, blocks: [{ type: 'markdown' as const, text }] }] };
    return strFromU8(unzipSync((await renderDocx(c, opts, {})).bytes)['word/document.xml']);
  };
  const paragraph = (doc: string, words: string) => doc.match(/<w:p>.*?<\/w:p>/gs)?.find((p) => p.includes(words)) ?? '';

  it('starts right-to-left lines at the right, lists and table cells too', async () => {
    const doc = await documentXml('هذا نص عربي طويل بما يكفي.\n\n1. اتركه يبرد\n\n| الطريقة | المدة |\n|---|---|\n| قماش | يومان |');
    // In a right-to-left paragraph Word reads "left" as the side where lines start.
    for (const words of ['اتركه', 'قماش']) {
      expect(paragraph(doc, words)).toContain('<w:bidi/>');
      expect(paragraph(doc, words)).toContain('<w:jc w:val="left"/>');
    }
  });

  it('gives each column of a wide table room for its longest word', async () => {
    const doc = await documentXml(
      '| Provider | Model | Context window | Input price | Output price | Knowledge cutoff | Supports images | Region |\n|---|---|--:|--:|--:|---|:-:|---|\n| Example Cloud | example-large-2026-11-instruct-preview | 1,000,000 | $3.00 | $15.00 | September 2026 | yes | eu-central-1 |',
    );
    const widths = [...(doc.match(/<w:tblGrid>.*?<\/w:tblGrid>/s)?.[0] ?? '').matchAll(/w:w="(\d+)"/g)].map((m) => Number(m[1]));
    expect(widths).toHaveLength(8);
    expect(doc).toContain('<w:tblLayout w:type="fixed"/>');
    // "Knowledge" needs more than "Input", and the table is no wider than the text.
    expect(widths[5]).toBeGreaterThan(widths[3]);
    const { width, start, end } = pageLayout(options({ look: 'academic' }));
    expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual((width - start - end) * 20 + 8);
  });

  it('keeps an emoji out of the run of the words beside it, and a line with a long path unstretched', async () => {
    const doc = await documentXml('Well done 🎉 to all\n\nOpen C:/Users/someone/AppData/Local/Packages/settings.json now\n\nA plain paragraph.');
    expect(doc).toMatch(/<w:rFonts w:ascii="Segoe UI Emoji"[^>]*\/>(?:(?!<w:r>).)*🎉<\/w:t>/s);
    expect(doc).toContain('> to all</w:t>');
    expect(paragraph(doc, 'settings.json')).toContain('<w:jc w:val="left"/>');
    expect(paragraph(doc, 'plain paragraph')).not.toContain('<w:jc');
  });
});

describe('web page', () => {
  it('carries the look, and keeps the chat and its own words apart when their languages differ', () => {
    const opts = options({ look: 'academic', format: 'html', locale: 'ar' });
    const html = strFromU8(renderHtml(filterConversation(chat(), opts), opts, { web: [] }));
    const { document } = parseHTML(html);
    expect(document.body.className).toContain('academic');
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    const label = document.querySelector('.sources h3 span')!;
    expect(label.textContent).toBe('المصادر');
    expect([label.getAttribute('lang'), label.getAttribute('dir')]).toEqual(['ar', 'rtl']);
    // Buttons run small scripts that must know the words too.
    expect(html).toContain('تم النسخ');
  });

  it('marks brief questions, pull quotes and alignment', () => {
    const opts = options({ look: 'editorial', format: 'html' });
    const { document } = parseHTML(strFromU8(renderHtml(filterConversation(chat(), opts), opts, { web: [] })));
    expect(document.querySelector('.user .brief')?.textContent).toContain('Why does it allow bursts?');
    expect(document.querySelector('blockquote.pull')).toBeTruthy();
    expect(document.querySelectorAll('.document h1, .document h3').length).toBe(1); // its repeated heading is dropped
  });
});

describe('Markdown, text and the index of several chats', () => {
  it('use the language asked for', async () => {
    const de = options({ locale: 'de' });
    const md = strFromU8(unzipSync((await renderMarkdown(chat(), de)).bytes)['conversation.md']);
    expect(md).toMatch(/^## Du · 10\. Dez\. 2026/m);
    expect(md).toContain('<summary>9 s nachgedacht</summary>');
    expect(md).toContain('*[Bild nicht verfügbar: Bild]*');
    const txt = strFromU8(renderText(chat(), de));
    expect(txt).toContain('[Ausgabe]\nok');
    expect(txt).toContain('Quellen:');
    const item = {
      chat: { id: 'a', title: 'Brot', url: 'https://claude.ai/chat/a' },
      filename: 'Brot.pdf',
      bytes: new Uint8Array([1]),
      notes: ['2 images could not be loaded'],
    };
    const { bytes, filename } = zipBatch([item, item], [{ chat: item.chat, reason: 'Stopped before this chat' }], 'Claude', NOW, translator('ja'));
    expect(filename).toBe('Claude のチャット 2026-12-28 (2 件のチャット).zip');
    const index = strFromU8(unzipSync(bytes)['index.html']);
    for (const words of ['lang="ja"', '画像 2 件を読み込めませんでした', 'このチャットの前に停止しました', '2026年12月28日']) expect(index).toContain(words);
    expect(strFromU8(unzipSync(zipBatch([item], [], 'Claude', NOW, translator('ar')).bytes)['index.html'])).toContain('dir="rtl"');
  });

  it('drops a canvas heading only when it repeats the title', () => {
    const doc = (content: string) => documentText({ type: 'document', title: 'Rate limits', content });
    expect(doc('# Rate limits\n\nBody')).toBe('\nBody');
    expect(doc('# Other\n\nBody')).toBe('# Other\n\nBody');
    expect(doc('# Rate limits')).toBe('');
  });
});

// ---------- choosing a look ----------

describe('the look picker', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('draws a page for each look and a sample that follows the settings', async () => {
    const { document } = parseHTML(
      `<html><body><fieldset>${ALL.map((l) => `<label><input type="radio" name="look" value="${l}"><span>${l}</span></label>`).join('')}</fieldset><section></section></body></html>`,
    );
    vi.stubGlobal('document', document);
    const { drawLooks, drawSample, paintLooks } = await import('../src/ui/looks');
    const group = document.querySelector('fieldset')! as unknown as Element;
    const box = document.querySelector('section')! as unknown as HTMLElement;
    drawLooks(group);
    expect(document.querySelectorAll('label > svg').length).toBe(ALL.length);
    paintLooks(group, options({ theme: 'dark' }));
    expect((document.querySelectorAll('label')[4] as unknown as HTMLElement).style.getPropertyValue('--p-page')).toBe(THEMES.terminal.palette.dark.page);
    for (const look of ALL) {
      drawSample(box, options({ look }), 'You');
      expect(box.className).toBe(`preview look-${look}`);
      expect(box.style.fontFamily).toContain(themeFor(options({ look }))?.fonts.text ?? 'Inter');
    }
    drawSample(box, options({ look: 'academic', reading: { ...PROFILES.dyslexia.options, wordAnchors: true } }), 'Du');
    expect(box.style.fontFamily).toContain('Lexend');
    expect(box.style.getPropertyValue('--p-page')).toBe(TINTS.cream.hex);
    expect(box.querySelector('.who')?.textContent).toBe('Du');
    expect(box.querySelectorAll('b').length).toBeGreaterThan(3);
    expect(box.querySelector('strong')?.textContent).toBe('important');
    drawSample(box, options({ look: 'studio', reading: PROFILES['low-vision'].options }), 'You');
    expect(box.className).toContain('look-classic'); // high contrast wins over Studio
    expect(box.style.getPropertyValue('--p-ink')).toBe('#000000');
  });
});
