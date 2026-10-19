import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { parseClaude } from '../src/adapters/claude/parse';
import { renderDocx } from '../src/export/docx';
import { latexToOmml } from '../src/export/docx/omml';
import { filterConversation } from '../src/model/filter';
import { DEFAULT_OPTIONS } from '../src/model/types';
import { fixture, makePng, ROOT } from './helpers';

const OUT = join(ROOT, 'out');

/** Reads a .docx back with pandoc (independent of the writer): OMML equations become TeX. */
function pandoc(path: string): string {
  return execFileSync('pandoc', [path, '-t', 'markdown', '--wrap=none'], { encoding: 'utf8' });
}

describe('LaTeX → OMML', () => {
  it.each([
    ['\\frac{a}{b}', '<m:f>'],
    ['\\sqrt{x^2+1}', '<m:rad>'],
    ['\\sqrt[3]{x}', '<m:deg><m:r>'],
    ['\\sum_{i=1}^{n} x_i', '<m:nary>'],
    ['\\int_0^1 f(x)\\,dx', '<m:chr m:val="∫"/>'],
    ['\\hat{x} + \\vec{v}', '<m:acc>'],
    ['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '<m:m>'],
    ['\\left(\\frac{1}{2}\\right)', '<m:d>'],
    ['\\boxed{E=mc^2}', '<m:borderBox>'],
  ])('%s', (tex, expected) => {
    const omml = latexToOmml(tex, false)!;
    expect(omml).toContain(expected);
    expect(omml.startsWith('<m:oMath')).toBe(true);
  });

  it('returns null for invalid LaTeX', () => {
    expect(latexToOmml('\\frac{', false)).toBeNull();
  });
});

describe('Word export', () => {
  let chatgptMd: string;
  let claudeMd: string;

  beforeAll(async () => {
    mkdirSync(OUT, { recursive: true });
    const gpt = parseConversation(fixture('chatgpt-conversation.json'));
    gpt.assets['file-PLOT1'].data = makePng(400, 240, 0);
    gpt.assets['file-CHART1'].data = makePng(640, 400, 60);
    const opts = { ...DEFAULT_OPTIONS, format: 'docx' as const, includeReasoning: true, includeTimestamps: true };
    const a = await renderDocx(filterConversation(gpt, opts), opts);
    writeFileSync(join(OUT, 'sample-chatgpt.docx'), a.bytes);
    chatgptMd = pandoc(join(OUT, 'sample-chatgpt.docx'));
    writeFileSync(join(OUT, 'sample-chatgpt.docx.md'), chatgptMd);

    const claude = parseClaude(fixture('claude-conversation.json'));
    claude.assets['f-img-1'].data = makePng(360, 200, 20);
    const b = await renderDocx(filterConversation(claude, opts), opts);
    writeFileSync(join(OUT, 'sample-claude.docx'), b.bytes);
    claudeMd = pandoc(join(OUT, 'sample-claude.docx'));
  }, 120_000);

  it('is a valid OOXML package', async () => {
    const files = unzipSync(new Uint8Array(readFileSync(join(OUT, 'sample-chatgpt.docx'))));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['word/document.xml', '[Content_Types].xml', 'word/styles.xml', 'word/numbering.xml']));
    expect(Object.keys(files).filter((f) => f.startsWith('word/media/') && !f.endsWith('/'))).toHaveLength(2);
    expect(strFromU8(files['word/document.xml'])).not.toContain('<undefined');
    expect(strFromU8(files['word/document.xml'])).toContain('<m:oMath');
  });

  it('opens in python-docx', () => {
    const out = execFileSync(
      'python',
      ['-c', `import docx,sys; d=docx.Document(sys.argv[1]); print(len(d.paragraphs), len(d.tables), len(d.inline_shapes))`, join(OUT, 'sample-chatgpt.docx')],
      { encoding: 'utf8' },
    );
    const [paragraphs, tables, images] = out.trim().split(' ').map(Number);
    expect(paragraphs).toBeGreaterThan(40);
    expect(tables).toBe(1);
    expect(images).toBe(2);
  });

  it('keeps structure: turns as headings, lists, tables, code, links', () => {
    expect(chatgptMd).toMatch(/^# You/m);
    expect(chatgptMd).toMatch(/^# ChatGPT/m);
    expect(chatgptMd).toMatch(/^## What softmax does/m);
    expect(chatgptMd).toMatch(/\*\*Input\*\*/);
    expect(chatgptMd).toContain(String.raw`def softmax(z: np.ndarray) -\> np.ndarray:`);
    expect(chatgptMd).toContain('[numpy.exp --- NumPy Manual](https://numpy.org/doc/stable/reference/generated/numpy.exp.html)');
    expect(chatgptMd).not.toContain('EDITED-AWAY');
  });

  it('writes equations Word can edit (pandoc reads them back as TeX)', () => {
    expect(chatgptMd).toContain(String.raw`$z \in {\mathbb{R}}^{n}$`);
    expect(chatgptMd).toContain(String.raw`$$\sigma(z)_{i} = \frac{e^{z_{i} - \max_{k}z_{k}}}{\sum_{j = 1}^{n}e^{z_{j} - \max_{k}z_{k}}}$$`);
    expect(chatgptMd).toContain(String.raw`$$\boxed{`);
    // \weirdmacro has no conversion and is kept as source; dollar amounts stay text.
    expect(chatgptMd).toContain(String.raw`\\weirdmacro{x}`);
    expect(chatgptMd).toContain(String.raw`It costs \$5 and \$10`);
  });

  it('exports Claude conversations with artifacts', () => {
    expect(claudeMd).toMatch(/^# Claude/m);
    expect(claudeMd).toContain('static backoff(n: number');
    expect(claudeMd).toContain('Rate limiting notes');
    expect(claudeMd).toContain(String.raw`$r = \frac{C}{T}$`);
  });
});

describe('Word export with reading settings', () => {
  it('embeds the reading font and applies spacing, tint and bold emphasis', async () => {
    const { PROFILES } = await import('../src/model/reading');
    const gpt = parseConversation(fixture('chatgpt-conversation.json'));
    const reading = { ...PROFILES.dyslexia.options, wordAnchors: true };
    const opts = { ...DEFAULT_OPTIONS, format: 'docx' as const, reading };
    const font = (n: string) => new Uint8Array(readFileSync(join(ROOT, 'public', 'fonts', n)));
    const { bytes } = await renderDocx(filterConversation(gpt, opts), opts, {
      fontFiles: { regular: font('Lexend-Regular.ttf'), bold: font('Lexend-Bold.ttf') },
    });
    const path = join(OUT, 'reading-dyslexia.docx');
    writeFileSync(path, bytes);
    const files = unzipSync(bytes);
    const doc = strFromU8(files['word/document.xml']);
    const styles = strFromU8(files['word/styles.xml']);
    expect(styles).toContain('w:ascii="Lexend"');
    expect(styles).toMatch(/<w:spacing w:val="\d+"\/>/); // letter spacing in the default run style
    expect(doc).toContain('w:background w:color="FBF5E6"');
    expect(Object.keys(files).some((f) => f.startsWith('word/fonts/'))).toBe(true); // embedded font
    expect(strFromU8(files['word/fontTable.xml'])).toContain('w:embedRegular');
    // *sum to 1* becomes bold, not italic; word anchors bold the start of words.
    const md = pandoc(path);
    expect(md).toContain('**sum to 1**');
    expect(md).toContain('**Expl**ain'); // "Explain": 7 letters → first 4 bold
  });
});
