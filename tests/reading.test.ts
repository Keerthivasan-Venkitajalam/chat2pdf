import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { renderPdf } from '../src/engine/pdf';
import { emitTypst, newHealState } from '../src/export/typst/emit';
import { filterConversation } from '../src/model/filter';
import { normaliseReading, PROFILES, wordAnchorRuns } from '../src/model/reading';
import { storedOptions } from '../src/model/stored-options';
import { DEFAULT_OPTIONS, type ExportOptions } from '../src/model/types';
import { fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');

function sample() {
  const conv = parseConversation(fixture('chatgpt-conversation.json'));
  conv.assets['file-PLOT1'].data = makePng(400, 240, 0);
  conv.assets['file-CHART1'].data = makePng(640, 400, 60);
  return conv;
}

describe('word anchors', () => {
  it('bolds the start of words in alphabetic scripts only', () => {
    expect(wordAnchorRuns('Reading is fun, அது 你好')).toEqual([
      { text: 'Read', anchor: true },
      { text: 'ing ', anchor: false },
      { text: 'i', anchor: true },
      { text: 's ', anchor: false },
      { text: 'f', anchor: true },
      { text: 'un, அது 你好', anchor: false },
    ]);
  });
});

describe('reading settings', () => {
  it('clamps out-of-range values', () => {
    const r = normaliseReading({ size: 9, lineHeight: 0.2, wordSpacing: Number.NaN, font: 'comic' as any, tint: 'neon' as any });
    expect(r).toMatchObject({ size: 2, lineHeight: 1.2, wordSpacing: 100, font: 'inter', tint: 'none' });
  });

  it('dyslexia profile follows the BDA style guide and WCAG 1.4.12', () => {
    const d = PROFILES.dyslexia.options;
    expect(d.lineHeight).toBeGreaterThanOrEqual(1.5);
    expect(d.size * 10.2).toBeGreaterThanOrEqual(11.5); // ≥ ~12 pt equivalent
    expect(d.boldEmphasis).toBe(true);
    expect(d.tint).not.toBe('none');
    expect(d.shortLines).toBe(true);
  });

  it('puts the settings into the Typst config', () => {
    const opts: ExportOptions = { ...DEFAULT_OPTIONS, reading: PROFILES.dyslexia.options };
    const cfg = emitTypst(filterConversation(sample(), opts), opts, {}, newHealState()).files['/config.typ'];
    expect(cfg).toContain('family: "Lexend"');
    expect(cfg).toContain('page-fill: rgb("#fbf5e6")');
    expect(cfg).toContain('bold-emph: true');
    expect(cfg).toMatch(/tracking: 0\.04em/);
  });
});

describe('saved settings (popup and keyboard shortcut)', () => {
  it('fills in defaults for anything missing', () => {
    expect(storedOptions(undefined)).toEqual({ ...DEFAULT_OPTIONS, messageIds: undefined, reading: storedOptions({}).reading });
    expect(storedOptions({ format: 'docx', paper: 'us-letter' })).toMatchObject({ format: 'docx', paper: 'us-letter', theme: DEFAULT_OPTIONS.theme });
  });

  it('ignores formats it does not know and never carries over a message selection', () => {
    const o = storedOptions({ format: 'epub', messageIds: ['a', 'b'], reading: { size: 99, font: 'nope' } });
    expect(o.format).toBe(DEFAULT_OPTIONS.format);
    expect(o.messageIds).toBeUndefined();
    expect(o.reading.size).toBeLessThanOrEqual(2);
  });
});

describe('PDF with each reading profile', () => {
  const variants: Array<[string, Partial<ExportOptions>]> = [
    ...Object.entries(PROFILES).map(([k, p]) => [k, { reading: p.options }] as [string, Partial<ExportOptions>]),
    ['opendyslexic', { reading: { ...PROFILES.dyslexia.options, font: 'opendyslexic', tint: 'peach' } }],
    ['dark-high-contrast', { theme: 'dark', reading: { ...PROFILES['low-vision'].options } }],
  ];
  it.each(variants)(
    '%s',
    async (name, extra) => {
      const opts = { ...DEFAULT_OPTIONS, includeReasoning: true, ...extra } as ExportOptions;
      const { pdf, fallbacks, warnings } = await renderPdf(filterConversation(sample(), opts), opts, await nodeCompiler());
      mkdirSync(OUT, { recursive: true });
      writeFileSync(join(OUT, `reading-${name}.pdf`), pdf);
      expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
      expect(fallbacks.messages).toBe(0);
      expect(warnings.filter((w) => /font|family/i.test(w))).toEqual([]);
      const latin = Buffer.from(pdf).toString('latin1');
      if (opts.reading.font === 'lexend') expect(latin).toMatch(/Lexend/);
      if (opts.reading.font === 'opendyslexic') expect(latin).toMatch(/OpenDyslexic/);
      if (opts.reading.font === 'atkinson') expect(latin).toMatch(/AtkinsonHyperlegible/);
    },
    120_000,
  );
});
