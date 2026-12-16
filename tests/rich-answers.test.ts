// Rich answers end to end: ChatGPT's layout markup with its resolved images and
// citations, raw HTML, SVG drawings and every Mermaid diagram type, through the real
// parser and the PDF, Word, HTML and Markdown exporters. Writes out/rich-answers.*
// for a visual check.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { type ApiConversation, parseConversation } from '../src/adapters/chatgpt/parse';
import { flattenForeignObjects, sizeSvg } from '../src/engine/diagrams';
import { renderPdf } from '../src/engine/pdf';
import { renderDocx } from '../src/export/docx';
import { renderHtml } from '../src/export/html';
import { renderMarkdown } from '../src/export/markdown';
import { filterConversation } from '../src/model/filter';
import { type Conversation, DEFAULT_OPTIONS } from '../src/model/types';
import { CLOUD, LOGO_CARD, LOGO_CARD_META, WHATSAPP } from './fixtures/genui-answers';
import { MERMAID_GALLERY } from './fixtures/mermaid-gallery';
import { makePng, nodeCompiler, ROOT } from './helpers';

const OUT = join(ROOT, 'out');
const IMG = 'https://images.openai.com/thumbnails/url/whatsapp-manager.jpg';

const HTML_ANSWER = `Water is H<sub>2</sub>O and 2<sup>10</sup> = 1024. Press <kbd>Ctrl</kbd> + <kbd>C</kbd>.<br>New line after a break, <b>bold</b>, <i>italic</i>, <del>gone</del>, <a href="https://example.com">a link</a> and <span style="color:red">a span</span>.

<details>
<summary>Why it works</summary>

Hidden **Markdown** inside details.

</details>

<table>
  <tr><th>Plan</th><th>RAM</th></tr>
  <tr><td>Droplet</td><td>4 GB</td></tr>
  <tr><td>EC2</td><td>16 GB</td></tr>
</table>

<div align="center"><img src="https://example.com/logo.png" alt="Logo"></div>

<script>alert(1)</script>

A paragraph after the HTML, with an entity: entity["company","Supabase","database platform"] hosts the data.`;

const SVG_ANSWER =
  'A drawing:\n\n```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80" onload="alert(1)"><script>alert(2)</script><rect x="5" y="5" width="190" height="70" rx="12" fill="#0e9f6e"/><text x="100" y="48" text-anchor="middle" font-size="22" fill="white">Chat2PDF</text></svg>\n```';

function chatgptJson(): ApiConversation {
  const answer = `${WHATSAPP}\n\n${CLOUD}`;
  const at = (needle: string) => answer.indexOf(needle);
  const node = (id: string, parent: string | null, role: string, text: string, metadata: Record<string, unknown> = {}) => ({
    id,
    parent,
    children: [],
    message: { id, author: { role }, create_time: 1765800000, content: { content_type: 'text', parts: [text] }, recipient: 'all', metadata },
  });
  return {
    title: 'Rich answers',
    create_time: 1765800000,
    current_node: 'm6',
    mapping: {
      m1: node('m1', null, 'user', 'How do I change the WhatsApp display name, and what does our cloud setup look like?'),
      m2: node('m2', 'm1', 'assistant', answer, {
        model_slug: 'gpt-6',
        genui_components: [
          { type: 'async_image', component_resolution_id: 'img1', start_index: at('<AsyncImage'), end_index: at('<AsyncImage') + 10 },
          { type: 'cite', component_resolution_id: 'cite1', start_index: at('<Cite'), end_index: at('<Cite') + 5 },
          { type: 'link', component_resolution_id: 'link1', start_index: at('<Link'), end_index: at('<Link') + 5 },
        ],
        model_dil_v2: {
          appData: {
            opGenui: {
              componentResults: {
                img1: {
                  componentName: 'AsyncImage',
                  status: 'done',
                  state: { images: [{ content_url: IMG, title: 'WhatsApp Manager', url: 'https://www.facebook.com/business/help/display-name' }] },
                },
                cite1: {
                  componentName: 'Cite',
                  status: 'done',
                  state: {
                    items: [
                      {
                        title: 'Display name guidelines',
                        url: 'https://developers.facebook.com/docs/whatsapp/display-names?utm_source=chatgpt.com',
                        source_label: 'Meta',
                      },
                    ],
                  },
                },
                link1: {
                  componentName: 'Link',
                  status: 'done',
                  state: { url: 'https://business.facebook.com/latest/whatsapp_manager', title: 'WhatsApp Manager' },
                },
              },
            },
          },
        },
        search_result_groups: [
          {
            domain: 'clamav.net',
            entries: [
              {
                url: 'https://docs.clamav.net/manual/Usage/Scanning.html',
                title: 'ClamAV scanning',
                ref_id: { turn_index: 961530, ref_type: 'search', ref_index: 0 },
              },
            ],
          },
        ],
      }),
      m3: node('m3', 'm2', 'user', 'And some HTML, diagrams and a drawing?'),
      m4: node(
        'm4',
        'm3',
        'assistant',
        `${HTML_ANSWER}\n\n${SVG_ANSWER}\n\n${Object.entries(MERMAID_GALLERY)
          .filter(([, src]) => src)
          .map(([name, src]) => `#### ${name}\n\n\`\`\`mermaid\n${src}\n\`\`\``)
          .join('\n\n')}`,
        { model_slug: 'gpt-6' },
      ),
      m5: node('m5', 'm4', 'user', 'Tell me about Valkey.'),
      m6: node('m6', 'm5', 'assistant', LOGO_CARD, { ...LOGO_CARD_META, model_slug: 'gpt-6' }),
    },
  } as ApiConversation;
}

/** The Mermaid drawings made by the browser audit (out/diagrams), as the engine would attach them. */
function attachDiagrams(conv: Conversation): number {
  let n = 0;
  conv.diagrams = {};
  for (const [name, src] of Object.entries(MERMAID_GALLERY)) {
    const file = join(OUT, 'diagrams', `${name}.svg`);
    if (!src || !existsSync(file)) continue;
    const sized = sizeSvg(flattenForeignObjects(readFileSync(file, 'utf8')));
    const id = `diagram-${n++}`;
    conv.assets[id] = { id, name: `${id}.svg`, mimeType: 'image/svg+xml', data: new TextEncoder().encode(sized.svg), width: sized.width, height: sized.height };
    conv.diagrams[src.trim()] = id;
  }
  return n;
}

describe('rich answers', () => {
  beforeAll(() => mkdirSync(OUT, { recursive: true }));

  it('converts layout markup, citations, images and HTML into the conversation model', () => {
    const conv = parseConversation(chatgptJson());
    const text = conv.messages.flatMap((m) => m.blocks.map((b) => ('text' in b ? b.text : ''))).join('\n');
    // No component tags survive outside code.
    const outsideCode = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
    expect(outsideCode).not.toMatch(/<\/?(box|row|grid|grid-item|badge|favicon|spacer|Cite|AsyncImage|Link|icon|text|divider)\b/);
    expect(text).toContain('**Meta Business Manager** · `Correct platform`');
    expect(text).toContain(
      '[WhatsApp Manager](https://business.facebook.com/latest/whatsapp_manager)'.replace('WhatsApp Manager', 'Open Meta WhatsApp Manager'),
    );
    expect(text).toContain('[developers.facebook.com](https://developers.facebook.com/docs/whatsapp/display-names)');
    expect(text).toContain('([docs.clamav.net](https://docs.clamav.net/manual/Usage/Scanning.html))');
    expect(text).toContain('- **Valkey** — Port 6379');
    expect(text).toContain('↕');
    expect(text).toContain('Supabase hosts the data');
    // The found picture is an image block with its source, downloaded like an upload.
    const image = conv.messages[1].blocks.find((b) => b.type === 'image');
    expect(image).toMatchObject({ type: 'image', alt: expect.stringContaining('WhatsApp Manager'), caption: expect.stringContaining('facebook.com') });
    expect(Object.values(conv.assets).some((a) => a.pointer === IMG)).toBe(true);
    // Code fences keep their tags.
    expect(text).toContain('<box border>kept as code</box>');
    const sources = conv.messages[1].blocks.find((b) => b.type === 'sources');
    expect(sources && 'items' in sources ? sources.items.map((s) => s.url) : []).toContain('https://docs.clamav.net/manual/Usage/Scanning.html');
  });

  it('renders every format without raw tags', async () => {
    const conv = parseConversation(chatgptJson());
    for (const a of Object.values(conv.assets)) if (a.pointer === IMG) a.data = makePng(640, 360, 200);
    for (const a of Object.values(conv.assets)) if (a.pointer?.endsWith('valkey-logo')) a.data = makePng(500, 500, 0);
    const drawn = attachDiagrams(conv);
    const opts = { ...DEFAULT_OPTIONS, renderDiagrams: true };
    const filtered = filterConversation(conv, opts);

    // SVG drawings are drawn by the engine in the browser; mirror what it attaches.
    const { cleanSvg } = await import('../src/engine/diagrams');
    const svgSource = /```svg\n([\s\S]*?)\n```/.exec(SVG_ANSWER)![1];
    const clean = cleanSvg(svgSource)!;
    expect(clean).not.toMatch(/<script|onload/);
    const s = sizeSvg(clean);
    filtered.assets['svg-0'] = {
      id: 'svg-0',
      name: 'svg-0.svg',
      mimeType: 'image/svg+xml',
      data: new TextEncoder().encode(s.svg),
      width: s.width,
      height: s.height,
    };
    filtered.diagrams = { ...conv.diagrams, [svgSource.trim()]: 'svg-0' };

    const { pdf, fallbacks } = await renderPdf(filtered, opts, await nodeCompiler());
    writeFileSync(join(OUT, 'rich-answers.pdf'), pdf);
    expect(fallbacks.images).toBe(0);
    expect(fallbacks.messages).toBe(0);
    const raw = Buffer.from(pdf).toString('latin1');
    expect(raw).not.toContain('<row');

    const html = new TextDecoder().decode(renderHtml(filtered, opts));
    writeFileSync(join(OUT, 'rich-answers.html'), html);
    expect(html).toContain('<sub>2</sub>');
    expect(html).toContain('<sup>10</sup>');
    expect(html).not.toMatch(/&lt;(row|box|badge|details|summary|table)\b/);
    // Scripts only ever appear escaped, as source text.
    expect(html).not.toMatch(/<script>alert|onload="alert/);

    const docx = await renderDocx(filtered, opts);
    writeFileSync(join(OUT, 'rich-answers.docx'), docx.bytes);

    // With images the Markdown export is a zip: the text plus its pictures.
    const exported = await renderMarkdown(filtered, opts);
    const md = exported.ext === 'zip' ? strFromU8(unzipSync(exported.bytes)['conversation.md']) : strFromU8(exported.bytes);
    writeFileSync(join(OUT, 'rich-answers.md'), md);
    expect(md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')).not.toMatch(/<(row|box|badge|Cite)\b/);
    if (drawn) expect(Object.keys(filtered.diagrams ?? {}).length).toBeGreaterThan(20);
  }, 180_000);
});
