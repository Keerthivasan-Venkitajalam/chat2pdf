import { describe, expect, it } from 'vitest';
import { genUiToMarkdown, hasGenUi, refIndex, stampComponents } from '../src/adapters/chatgpt/genui';
import { applyContentReferences, parseConversation } from '../src/adapters/chatgpt/parse';
import { parseMarkdown } from '../src/markdown/parse';
import { CLOUD, LOGO_CARD, LOGO_CARD_META, WHATSAPP } from './fixtures/genui-answers';

const md = (s: string) => genUiToMarkdown(s);

describe('ChatGPT layout markup', () => {
  it('leaves ordinary answers alone', () => {
    const plain = 'Use **bold**, `<div>` in code and a <br> tag.\n\n<table><tr><td>a</td></tr></table>';
    expect(hasGenUi(plain)).toBe(false);
    expect(md(plain)).toBe(plain);
  });

  it('turns the answers from the bug report into Markdown', () => {
    const a = md(WHATSAPP);
    expect(a).toContain('**Meta Business Manager** · `Correct platform`');
    expect(a).toContain('[Open Meta WhatsApp Manager](https://business.facebook.com/latest/whatsapp_manager)');
    expect(a).not.toMatch(/<(row|favicon|spacer|badge|Link|Cite|AsyncImage)\b/);
    const b = md(CLOUD);
    expect(b).toContain('**Backend** · `DigitalOcean`\n\nBangalore region');
    expect(b).toContain('**Bautech Backend**\\\nDigitalOcean – Bangalore');
    expect(b).toContain('↕\\\nHTTPS / TLS encrypted communication');
    expect(b).toContain('- **Valkey** — Port 6379\n- **ClamAV API** — Private application API');
    // Tags inside code stay as written.
    expect(b).toContain('```html\n<box border>kept as code</box>\n```');
    expect(b).toContain('`<badge>x</badge>`');
    // The result parses as Markdown with no raw HTML left.
    const html: string[] = [];
    const walk = (n: any) => (n.type === 'html' ? html.push(n.value) : n.children?.forEach(walk));
    walk(parseMarkdown(b));
    expect(html).toEqual([]);
  });

  it('keeps HTML tables and inline SVG for the HTML converter', () => {
    const s =
      '<box>**Card**</box>\n\n<table>\n<tr><th>Plan</th></tr>\n<tr><td>EC2</td></tr>\n</table>\n\n<svg viewBox="0 0 10 10"><text x="1" y="5">hi</text></svg>';
    const out = md(s);
    expect(out).toContain('**Card**');
    expect(out).toContain('<table>\n<tr><th>Plan</th></tr>');
    expect(out).toContain('<text x="1" y="5">hi</text>');
  });

  it('builds tables, lists, charts and controls', () => {
    const out = md(
      [
        '<table><table-row><table-cell>**Plan**</table-cell><table-cell>RAM</table-cell></table-row><table-row><table-cell>EC2</table-cell><table-cell>16 GB</table-cell></table-row></table>',
        '<list><list-item>One</list-item><list-item>Two</list-item></list>',
        '<Chart content={{"title":"Load","data":[{"day":"Mon","req":30},{"day":"Tue","req":60}],"xKey":"day","series":["req"]}}/>',
        '<checkbox checked label="Backups"/>',
        '<WritingBlock title="Email">Hi team,\nThe audit is done.</WritingBlock>',
      ].join('\n\n'),
    );
    expect(out).toContain('| **Plan** | RAM |\n| --- | --- |\n| EC2 | 16 GB |');
    expect(out).toContain('- One\n- Two');
    expect(out).toContain('**Load**\n\n| day | req |\n| --- | --- |\n| Mon | 30 |\n| Tue | 60 |');
    expect(out).toContain('- [x] Backups');
    expect(out).toContain('**Email**\n\n> Hi team,');
  });

  it('never prints template code and survives broken markup', () => {
    const out = md('<box>{#each items as item}<text>{item.name}</text>{/each}Total</box>\n\n<row>**Open** <badge>never closed');
    expect(out).not.toMatch(/\{[#/@:]|\{item/);
    expect(out).toContain('Total');
    expect(out).toContain('**Open**');
    expect(out).toContain('`never closed`');
  });

  it('resolves citations from search results and from ChatGPT’s component results', () => {
    const resolve = refIndex([
      { search_result_groups: [{ entries: [{ url: 'https://a.example/x', title: 'A', ref_id: { turn_index: 0, ref_type: 'search', ref_index: 2 } }] }] },
    ]);
    expect(genUiToMarkdown('Fact. <Cite refs={["turn0search2","turn0search9"]}/>', resolve)).toBe('Fact. ([a.example](https://a.example/x))');
    // Unknown references vanish rather than print.
    expect(genUiToMarkdown('Fact. <Cite refs={["turn5search1"]}/>', resolve)).toBe('Fact.');

    const text = 'See <Cite refs={["x"]}/> and <AsyncImage query="logo"/>.';
    const stamped = stampComponents(text, {
      genui_components: [
        { type: 'cite', component_resolution_id: 'r1', start_index: text.indexOf('<Cite') },
        { type: 'async_image', component_resolution_id: 'r2', start_index: text.indexOf('<Async') },
      ],
      model_dil_v2: {
        appData: {
          opGenui: {
            componentResults: {
              r1: { state: { items: [{ title: 'Doc', url: 'https://b.example/doc?utm_source=chatgpt.com' }] } },
              r2: { state: { images: [{ content_url: 'https://images.openai.com/t/1.jpg', url: 'https://c.example/page', title: 'Logo' }] } },
            },
          },
        },
      },
    });
    const images: string[] = [];
    const out = genUiToMarkdown(stamped.text, undefined, [], {
      component: stamped.lookup,
      image: (img) => {
        images.push(img.src);
        return '[[IMG]]';
      },
    });
    expect(out).toContain('See ([b.example](https://b.example/doc))');
    expect(out).toContain('[[IMG]]');
    expect(images).toEqual(['https://images.openai.com/t/1.jpg']);
  });

  it('handles the live answer shape: results by id, logo cards, Link refs, CodeBlock diagrams', () => {
    const conv = parseConversation({
      current_node: 'a',
      mapping: {
        u: { id: 'u', parent: null, children: ['a'], message: { id: 'u', author: { role: 'user' }, content: { content_type: 'text', parts: ['Valkey?'] } } },
        a: {
          id: 'a',
          parent: 'u',
          children: [],
          message: {
            id: 'a',
            author: { role: 'assistant' },
            recipient: 'all',
            content: { content_type: 'text', parts: [LOGO_CARD] },
            metadata: LOGO_CARD_META,
          },
        },
      },
    } as any);
    const blocks = conv.messages[1].blocks;
    expect(blocks.map((b) => b.type)).toEqual(['markdown', 'image', 'markdown', 'sources']);
    // The logo keeps ChatGPT's size and needs no caption.
    expect(blocks[1]).toMatchObject({ type: 'image', width: 76, alt: 'Valkey open source key value database logo', caption: undefined });
    const text = blocks.map((b) => ('text' in b ? b.text : '')).join('\n');
    expect(text).toContain('**Valkey**\\\nOpen-source Redis-compatible database\\\nCaching, queues');
    // Two pages on one site: one chip.
    expect(text).toContain('Redis OSS 7.2. ([valkey.io](https://valkey.io/topics/migration/) +1)');
    expect(text).toContain('See [AWS Site-to-Site VPN](https://docs.aws.amazon.com/vpn/latest/s2svpn/).');
    // The diagram survives its client_defined_widget reference and becomes a Mermaid block.
    expect(text).toContain('```mermaid\nflowchart TD\n    A[User uploads file] --> B[Store in quarantine]');
    expect(text).not.toMatch(/<(row|box|AsyncImage|Entity|text|Cite|Link|CodeBlock)\b/);
  });

  it('keeps entity names and link text from private-use markers', () => {
    const { text } = applyContentReferences('Host on entity["company","Supabase","db"], see urlhttps://supabase.comSupabase docs.', {});
    expect(text).toBe('Host on Supabase, see [Supabase docs](https://supabase.com).');
  });
});

describe('raw HTML in answers', () => {
  const types = (s: string) => {
    const out: string[] = [];
    const walk = (n: any) => {
      out.push(n.type);
      n.children?.forEach(walk);
    };
    walk(parseMarkdown(s));
    return out;
  };

  it('becomes formatting, not tag text', () => {
    const t = types('H<sub>2</sub>O, 2<sup>10</sup>, <b>bold</b>, <kbd>Ctrl</kbd>, line<br>break, <a href="https://x.example">link</a>');
    expect(t).toEqual(expect.arrayContaining(['subscript', 'superscript', 'strong', 'inlineCode', 'break', 'link']));
    expect(t).not.toContain('html');
  });

  it('turns tables, details and images into blocks and drops scripts', () => {
    const t = types(
      '<table><tr><th>A</th></tr><tr><td>1</td></tr></table>\n\n<details>\n<summary>More</summary>\n\nBody\n\n</details>\n\n<img src="https://x.example/a.png" alt="A">\n\n<script>alert(1)</script>',
    );
    expect(t).toEqual(expect.arrayContaining(['table', 'tableRow', 'tableCell', 'strong', 'image']));
    expect(t).not.toContain('html');
    expect(JSON.stringify(parseMarkdown('<script>alert(1)</script>'))).not.toContain('alert');
  });
});
