import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { parseConversation } from '../src/adapters/chatgpt/parse';
import { parseClaude } from '../src/adapters/claude/parse';
import { mermaidSources, sizeSvg } from '../src/engine/diagrams';
import { renderPdf } from '../src/engine/pdf';
import { renderJson, renderText } from '../src/export/data';
import { renderDocx } from '../src/export/docx';
import { renderHtml } from '../src/export/html';
import { renderMarkdown } from '../src/export/markdown';
import { emitTypst, newHealState } from '../src/export/typst/emit';
import { documentLang, filterConversation } from '../src/model/filter';
import { PROFILES } from '../src/model/reading';
import { DEFAULT_OPTIONS, type Conversation, type ExportOptions } from '../src/model/types';
import { fixture, makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
mkdirSync(OUT, { recursive: true });

const MERMAID = 'flowchart LR\n  A[Request] --> B{Tokens left?}\n  B -->|yes| C[Serve]\n  B -->|no| D[Reject]';
// What Mermaid emits (abridged): width="100%", a max-width style and a viewBox.
const MERMAID_SVG = `<svg id="c2p-diagram-0" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 420px;" viewBox="0 0 420.5 180" role="graphics-document document" aria-roledescription="flowchart-v2"><rect x="10" y="60" width="90" height="40" fill="#ececff" stroke="#9370db"/><text x="55" y="85" text-anchor="middle" font-family="Inter" font-size="14">Request</text><path d="M100 80 L170 80" stroke="#333"/><rect x="170" y="50" width="110" height="60" fill="#ececff"/><text x="225" y="85" text-anchor="middle" font-family="Inter" font-size="14">Tokens left?</text></svg>`;

function chatgpt(): Conversation {
  const conv = parseConversation(fixture('chatgpt-conversation.json'), 'https://chatgpt.com/c/68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f');
  for (const a of Object.values(conv.assets)) a.data = makePng(320, 180, 120);
  return conv;
}

/** A chat with a Mermaid diagram, hostile HTML and a non-Latin reply. */
function diagramChat(drawn = true): Conversation {
  const conv: Conversation = {
    id: 'd1',
    title: 'Rate limiter design',
    source: 'claude',
    url: 'https://claude.ai/chat/d1',
    messages: [
      { id: 'u1', role: 'user', blocks: [{ type: 'text', text: 'Draw the flow <script>alert(1)</script>' }] },
      {
        id: 'a1',
        role: 'assistant',
        blocks: [
          {
            type: 'markdown',
            text: `Here is the flow:\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`\n\nInline <img src=x onerror=alert(1)> HTML is dropped, and [bad](javascript:alert(1)) links are not links.\n\nThe cost is \\(O(1)\\) per request.`,
          },
        ],
      },
      { id: 'u2', role: 'user', blocks: [{ type: 'text', text: 'And in a list?' }] },
      { id: 'a2', role: 'assistant', blocks: [{ type: 'markdown', text: `1. Step one\n\n   \`\`\`mermaid\n   sequenceDiagram\n     A->>B: hi\n   \`\`\`` }] },
    ],
    assets: {},
  };
  if (drawn) {
    const sized = sizeSvg(MERMAID_SVG);
    conv.assets['diagram-0'] = {
      id: 'diagram-0',
      name: 'diagram-1.svg',
      mimeType: 'image/svg+xml',
      data: new TextEncoder().encode(sized.svg),
      width: sized.width,
      height: sized.height,
    };
    conv.diagrams = { [MERMAID.trim()]: 'diagram-0' };
  }
  return conv;
}

const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({ ...DEFAULT_OPTIONS, ...o });

describe('Web page (HTML) export', () => {
  it('is a self-contained, well-formed page with math, colour code, images and contents', () => {
    const conv = chatgpt();
    const o = opts({ includeReasoning: true });
    const bytes = renderHtml(filterConversation(conv, o), o);
    const html = new TextDecoder().decode(bytes);
    writeFileSync(join(OUT, 'sample-chatgpt.html'), bytes);
    const { document } = parseHTML(html);
    expect(document.querySelector('title')?.textContent).toBe(conv.title);
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    expect(document.querySelectorAll('article.turn').length).toBe(conv.messages.length);
    expect(document.querySelectorAll('nav.toc li').length).toBe(conv.messages.filter((m) => m.role === 'user').length);
    expect(document.querySelectorAll('math').length).toBeGreaterThan(2);
    expect(document.querySelector('.code .hljs-keyword, .code [class^="hljs-"]')).toBeTruthy();
    expect(document.querySelector('img[src^="data:image/png;base64,"]')).toBeTruthy();
    expect(document.querySelector('details.reasoning')).toBeTruthy();
    // Headings nest under the message's <h2>: the answer's "## What softmax does" is an <h3>.
    expect(document.querySelector('.md h3')?.textContent).toBe('What softmax does');
    expect(document.querySelector('.md h1, .md h2')).toBeNull();
    // Nothing loads from the network when the file is opened.
    expect(html).not.toMatch(/<(img|script|link)[^>]+(src|href)="https?:/);
  });

  it('draws diagrams and neutralises hostile content', () => {
    const conv = diagramChat();
    const html = new TextDecoder().decode(renderHtml(conv, opts()));
    writeFileSync(join(OUT, 'sample-diagram.html'), html);
    const { document } = parseHTML(html);
    expect(document.querySelector('figure.diagram img[src^="data:image/svg+xml;base64,"]')).toBeTruthy();
    // The diagram's source stays available, folded away.
    expect(document.querySelector('figure.diagram details code')?.textContent).toContain('flowchart LR');
    // Undrawn diagrams (the one in a list) keep their source.
    expect(html).toContain('sequenceDiagram');
    expect(document.querySelectorAll('script').length).toBe(1); // only the page's own
    expect(html).not.toContain('<script>alert');
    expect(html).not.toMatch(/onerror=/i);
    expect(html).not.toContain('href="javascript:');
  });

  it('applies reading comfort: font, spacing, bold emphasis, word anchors', () => {
    const r = { ...PROFILES.dyslexia.options, wordAnchors: true };
    const html = new TextDecoder().decode(
      renderHtml(chatgpt(), opts({ reading: r }), { reading: { regular: new Uint8Array([0, 1, 0, 0, 1]), bold: new Uint8Array([0, 1, 0, 0, 2]) } }),
    );
    expect(html).toContain('@font-face{font-family:"Lexend";font-weight:400');
    expect(html).toContain('--lh:1.6');
    expect(html).toContain('--page:#fbf5e6');
    expect(html).toMatch(/<body class="[^"]*bold-emph/);
    expect(html).toMatch(/<b class="wa">/);
  });

  it('honours the dark theme', () => {
    expect(new TextDecoder().decode(renderHtml(chatgpt(), opts({ theme: 'dark' })))).toContain('data-theme="dark"');
  });
});

describe('JSON and text exports', () => {
  it('JSON keeps the full model with embedded images', () => {
    const conv = chatgpt();
    const parsed = JSON.parse(new TextDecoder().decode(renderJson(conv)));
    expect(parsed).toMatchObject({ title: conv.title, source: 'chatgpt', exporter: 'Chat2PDF' });
    expect(parsed.messages).toHaveLength(conv.messages.length);
    const asset = Object.values(parsed.assets)[0] as { base64: string };
    expect(Buffer.from(asset.base64, 'base64').subarray(1, 4).toString()).toBe('PNG');
  });

  it('text is a readable transcript', () => {
    const conv = chatgpt();
    const txt = new TextDecoder().decode(renderText(conv, opts()));
    writeFileSync(join(OUT, 'sample-chatgpt.txt'), txt);
    expect(txt.startsWith(`${conv.title}\n===`)).toBe(true);
    expect(txt).toContain('\nYou:\n');
    expect(txt).toContain('\nChatGPT:\n');
    expect(txt).toContain('Sources:');
  });
});

describe('Mermaid diagrams', () => {
  it('finds diagram sources anywhere in a chat', () => {
    const sources = mermaidSources(diagramChat(false));
    expect(sources).toEqual([MERMAID, 'sequenceDiagram\n  A->>B: hi']);
  });

  it('gives Mermaid SVGs a natural pixel size', () => {
    const s = sizeSvg(MERMAID_SVG);
    expect(s).toMatchObject({ width: 421, height: 180 });
    expect(s.svg).toMatch(/^<svg width="421" height="180" id=/);
    expect(s.svg).not.toContain('max-width');
    expect(s.svg).not.toContain('width="100%"');
  });

  it('PDF embeds the diagram, with a contents page', async () => {
    const conv = diagramChat();
    const o = opts({ contents: true });
    const { pdf, fallbacks } = await renderPdf(conv, o, await nodeCompiler());
    writeFileSync(join(OUT, 'sample-diagram.pdf'), pdf);
    expect(fallbacks).toEqual({ math: 0, images: 0, messages: 0 });
  }, 120_000);

  it('PDF shows the source when diagrams are off', async () => {
    const { pdf, fallbacks } = await renderPdf(diagramChat(), opts({ renderDiagrams: false }), await nodeCompiler());
    expect(fallbacks.images).toBe(0);
    expect(pdf.length).toBeGreaterThan(1000);
  }, 120_000);

  it('Word embeds the diagram as a picture', async () => {
    const conv = diagramChat();
    const { bytes } = await renderDocx(conv, opts(), { convertImage: async () => makePng(842, 360, 30) });
    writeFileSync(join(OUT, 'sample-diagram.docx'), bytes);
    const files = unzipSync(bytes);
    const xml = strFromU8(files['word/document.xml']);
    expect(Object.keys(files).filter((f) => f.startsWith('word/media/') && !f.endsWith('/'))).toHaveLength(1);
    expect(xml).not.toContain('flowchart LR');
    expect(xml).toContain('sequenceDiagram');
    // Natural size (421 px wide), not the 2× raster.
    const cx = Number(/<wp:extent cx="(\d+)"/.exec(xml)?.[1]);
    expect(cx).toBe(421 * 9525);
  });

  it('Markdown keeps diagram source for GitHub and Obsidian', async () => {
    const md = await renderMarkdown(diagramChat(), opts({ format: 'markdown' }));
    const text = md.ext === 'md' ? strFromU8(md.bytes) : strFromU8(unzipSync(md.bytes)['conversation.md']);
    expect(text).toContain('```mermaid\nflowchart LR');
  });
});

describe('Word design', () => {
  it('embeds Inter and JetBrains Mono and shows site and language logos', async () => {
    const font = (name: string) => new Uint8Array(readFileSync(join(ROOT, 'public', 'fonts', name)));
    const conv = chatgpt();
    const { bytes } = await renderDocx(conv, opts(), {
      fontFiles: { regular: font('Inter-Regular.ttf'), bold: font('Inter-Bold.ttf') },
      monoFiles: { regular: font('JetBrainsMono-Regular.ttf') },
      rasterise: async (_svg, px) => makePng(px, px, 10),
    });
    writeFileSync(join(OUT, 'sample-chatgpt-logos.docx'), bytes);
    const files = unzipSync(bytes);
    const styles = strFromU8(files['word/styles.xml']);
    expect(styles).toContain('w:ascii="Inter"');
    expect(strFromU8(files['word/fontTable.xml'])).toContain('JetBrains Mono');
    expect(Object.keys(files).filter((f) => f.startsWith('word/fonts/') && !f.endsWith('/')).length).toBeGreaterThanOrEqual(3);
    const media = Object.keys(files).filter((f) => f.startsWith('word/media/') && f.endsWith('.svg'));
    expect(media.length).toBeGreaterThanOrEqual(3); // site, user, Python
    expect(strFromU8(files['word/document.xml'])).toContain('Python');
  });
});

describe('choosing messages', () => {
  it('exports only the chosen messages', () => {
    const conv = parseClaude(fixture('claude-conversation.json'));
    const ids = [conv.messages[2].id, conv.messages[3].id];
    const filtered = filterConversation(conv, opts({ messageIds: ids }));
    expect(filtered.messages.map((m) => m.id)).toEqual(ids);
    expect(filterConversation(conv, opts({ messageIds: [] })).messages).toHaveLength(conv.messages.length);
  });
});

describe('answers only and a page per question', () => {
  it('drops the questions when asked', () => {
    const conv = parseClaude(fixture('claude-conversation.json'));
    const answers = filterConversation(conv, opts({ includeQuestions: false }));
    expect(answers.messages.length).toBeGreaterThan(0);
    expect(answers.messages.every((m) => m.role === 'assistant')).toBe(true);
  });

  it('starts every question after the first on a new page, in PDF and Word', async () => {
    const conv = diagramChat(false);
    const typst = (o: Partial<ExportOptions>) => emitTypst(conv, opts(o), {}, newHealState()).files['/main.typ'];
    expect(typst({ pageBreaks: true }).match(/#pagebreak\(weak: true\)/g)).toHaveLength(1);
    expect(typst({})).not.toContain('#pagebreak');
    const xml = async (o: Partial<ExportOptions>) => strFromU8(unzipSync((await renderDocx(conv, opts(o))).bytes)['word/document.xml']);
    expect((await xml({ pageBreaks: true })).match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
    expect(await xml({})).not.toContain('pageBreakBefore');
    const { pdf, fallbacks } = await renderPdf(conv, opts({ pageBreaks: true }), await nodeCompiler());
    writeFileSync(join(OUT, 'sample-page-breaks.pdf'), pdf);
    expect(fallbacks.messages).toBe(0);
    expect(strFromU8(pdf).match(/\/Type\s*\/Page\b/g)?.length).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it('tags Markdown for note apps', async () => {
    const md = strFromU8((await renderMarkdown(diagramChat(false), opts())).bytes);
    expect(md).toContain('tags: [ai-chat, claude]');
  });
});

describe('document language', () => {
  const chat = (text: string): Conversation => ({
    id: 'x',
    title: 't',
    source: 'chatgpt',
    messages: [{ id: 'm', role: 'assistant', blocks: [{ type: 'markdown', text }] }],
    assets: {},
  });
  it.each([
    ['The quick brown fox jumps over the lazy dog.', 'en'],
    ['தமிழ் ஒரு செம்மொழி ஆகும். இது மிகவும் பழமையானது.', 'ta'],
    ['机器学习是人工智能的一个分支。', 'zh'],
    ['これは日本語の文章です。機械学習について説明します。', 'ja'],
    ['مرحبا بالعالم، هذا نص عربي.', 'ar'],
    ['Code only:\n```python\nprint("hi")\n```\nतो यह हिंदी में है और काफी लंबा वाक्य है।', 'hi'],
  ])('%s → %s', (text, lang) => {
    expect(documentLang(chat(text))).toBe(lang);
  });
});
