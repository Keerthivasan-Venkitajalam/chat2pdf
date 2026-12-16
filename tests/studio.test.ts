import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { renderPdf } from '../src/engine/pdf';
import { renderDocx } from '../src/export/docx';
import { renderHtml } from '../src/export/html';
import { emitTypst, newHealState } from '../src/export/typst/emit';
import { studioApplies } from '../src/model/looks';
import { PROFILES } from '../src/model/reading';
import { DEFAULT_OPTIONS, type ExportOptions } from '../src/model/types';
import { fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
mkdirSync(OUT, { recursive: true });
const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({ ...DEFAULT_OPTIONS, look: 'studio', ...o });
const chat = () => {
  const conv = parseConversation(fixture('chatgpt-conversation.json'), 'https://chatgpt.com/c/68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f');
  for (const a of Object.values(conv.assets)) a.data = makePng(320, 180, 120);
  return conv;
};

describe('Studio look', () => {
  it('gives way to high contrast and the minimal design', () => {
    expect(studioApplies(opts())).toBe(true);
    expect(studioApplies(opts({ look: 'classic' }))).toBe(false);
    expect(studioApplies(opts({ reading: { ...DEFAULT_OPTIONS.reading, highContrast: true } }))).toBe(false);
    expect(studioApplies(opts({ reading: PROFILES.calm.options }))).toBe(false);
  });

  it('passes the Rune palette to the typesetter, and nothing for Classic', () => {
    const cfg = (o: Partial<ExportOptions>) => emitTypst(chat(), opts(o), {}, newHealState()).files['/config.typ'];
    expect(cfg({})).toContain('studio: (page: rgb("#fcfcfc")');
    expect(cfg({ theme: 'dark' })).toContain('rgb("#121212")');
    expect(cfg({ look: 'classic' })).toContain('studio: none');
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`typesets a full chat as a ${theme} Studio PDF`, async () => {
      const { pdf, fallbacks } = await renderPdf(chat(), opts({ theme }), await nodeCompiler());
      writeFileSync(join(OUT, `studio-${theme}.pdf`), pdf);
      expect(fallbacks.messages).toBe(0);
      expect(pdf.length).toBeGreaterThan(10_000);
    }, 120_000);
  }

  it('styles the web page and the Word file', async () => {
    const html = new TextDecoder().decode(renderHtml(chat(), opts()));
    expect(html).toContain('class="studio');
    writeFileSync(join(OUT, 'studio.html'), html);
    const { bytes } = await renderDocx(chat(), opts());
    writeFileSync(join(OUT, 'studio.docx'), bytes);
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
