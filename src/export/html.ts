import type { Element, ElementContent, Properties, Root as HastRoot } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { common, createLowlight } from 'lowlight';
import type { Code, Image, Link } from 'mdast';
import type { InlineMath, Math as MathNode } from 'mdast-util-math';
import { toHast, type State } from 'mdast-util-to-hast';
import { STUDIO, STUDIO_SYNTAX, type StudioPalette, studioApplies } from '../model/looks';
import { SPRINGS, springEasing } from '../ui/spring';
import temml from 'temml';
import { langIcon, siteIcon, svgDataUrl, userIcon } from '../brand';
import { sniffImage } from '../engine/images';
import { nestHeadings, parseMarkdown } from '../markdown/parse';
import { diagramAsset, documentLang, formatBytes, formatDate, formatTime, hostname, messagePreview } from '../model/filter';
import { FONTS, TINTS, wordAnchorRuns, type ReadingOptions } from '../model/reading';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from '../model/types';

// A single self-contained web page: images, diagrams and the reading font are
// embedded, math is native MathML, code is coloured at export time. It works
// offline, prints cleanly, and keeps the interactive parts of a chat
// (collapsible reasoning, copy buttons) that PDF and Word cannot.

export interface HtmlFonts {
  /** The chosen reading font, when it isn't Inter. */
  reading?: { regular: Uint8Array; bold?: Uint8Array };
  /** Latin WOFF2 cuts of Inter, Inter Tight and JetBrains Mono. */
  web?: Array<{ family: string; weight: number; style: string; data: Uint8Array }>;
}

const lowlight = createLowlight(common);

export function renderHtml(conv: Conversation, opts: ExportOptions, fonts?: HtmlFonts): Uint8Array {
  const site = SOURCES[conv.source];
  const r = opts.reading;
  const ctx: Ctx = {
    conv,
    opts,
    anchors: r.wordAnchors,
    colour: !r.minimal,
    avatars: {
      user: svgDataUrl(userIcon(r.minimal ? '#57606a' : '#2f6fdf')),
      assistant: svgDataUrl(siteIcon(conv.source, '#1f2328')),
    },
  };
  const turns = conv.messages.map((m, i) => turn(m, i, ctx));
  const meta = [
    site.name,
    conv.model,
    `${conv.messages.length} messages`,
    conv.createdAt && `Started ${formatDate(new Date(conv.createdAt))}`,
    `Exported ${formatDate(new Date())}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const toc = conv.messages.map((m, i) => (m.role === 'user' ? `<li><a href="#m${i + 1}">${esc(messagePreview(m, 60))}</a></li>` : '')).join('');

  const html = `<!doctype html>
<html lang="${esc(documentLang(conv))}" data-theme="${opts.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Chat2PDF">
<meta name="color-scheme" content="light dark">
<title>${esc(conv.title)}</title>
<style>${fontFaces(r, fonts)}${css(r, opts, site.accent, site.accentDark)}</style>
<link rel="icon" href="${svgDataUrl(siteIcon(conv.source, '#1f2328'))}">
</head>
<body class="${[r.minimal && 'minimal', r.boldEmphasis && 'bold-emph', r.highContrast && 'hc', r.separateTurns && 'separate', studioApplies(opts) && 'studio'].filter(Boolean).join(' ')}">
<a class="skip" href="#chat">Skip to the conversation</a>
<div class="layout">
<nav class="toc" aria-label="Questions in this conversation">
<p class="toc-title">Questions</p>
<ol>${toc}</ol>
</nav>
<main id="chat">
<header class="doc-head">
<p class="kicker">${r.minimal ? '' : `<img class="logo" src="${svgDataUrl(siteIcon(conv.source, '#1f2328'))}" alt="" data-mono="${conv.source === 'chatgpt' || conv.source === 'grok'}">`}${esc(site.name)}</p>
<h1>${esc(conv.title)}</h1>
<p class="meta">${esc(meta)}${conv.url && /^https:/.test(conv.url) ? ` · <a href="${esc(conv.url)}">Open original</a>` : ''}</p>
<button type="button" class="theme" aria-label="Switch between light and dark">◐</button>
</header>
${turns.join('\n')}
<footer class="doc-foot">Exported with Chat2PDF. Processed entirely on the reader's device.</footer>
</main>
</div>
<script>${SCRIPT}</script>
</body>
</html>
`;
  return new TextEncoder().encode(html);
}

interface Ctx {
  conv: Conversation;
  opts: ExportOptions;
  anchors: boolean;
  colour: boolean;
  avatars: { user: string; assistant: string };
}

function turn(m: Message, i: number, ctx: Ctx): string {
  const user = m.role === 'user';
  const label = user ? 'You' : SOURCES[ctx.conv.source].assistant;
  const time = ctx.opts.includeTimestamps ? formatTime(m.createdAt) : undefined;
  const model = !user && m.model && m.model !== ctx.conv.model ? m.model : undefined;
  const body = m.blocks.map((b) => block(b, ctx)).join('\n');
  return `<article class="turn ${m.role}" id="m${i + 1}" aria-label="${esc(label)}">
<h2 class="who">${ctx.opts.reading.minimal ? '' : `<span class="avatar"><img src="${user ? ctx.avatars.user : ctx.avatars.assistant}" alt=""${!user && (ctx.conv.source === 'chatgpt' || ctx.conv.source === 'grok') ? ' data-mono="true"' : ''}></span>`}<span class="name">${esc(label)}</span>${model ? `<span class="tag">${esc(model)}</span>` : ''}${time ? `<time>${esc(time)}</time>` : ''}<a class="anchor" href="#m${i + 1}" aria-label="Link to this message">#</a></h2>
<div class="body">${body}</div>
</article>`;
}

function block(b: Block, ctx: Ctx): string {
  switch (b.type) {
    case 'markdown':
      return `<div class="md">${markdown(b.text, ctx)}</div>`;
    case 'text':
      return `<div class="plain">${b.text
        .trim()
        .split('\n')
        .map((l) => prose(l, ctx))
        .join('<br>')}</div>`;
    case 'code':
      return codeBlock(b.language, b.code, ctx, b.title);
    case 'output':
      return codeBlock('', b.text, ctx, b.title ?? 'Output');
    case 'image':
      return figure(b.assetId, b.alt, b.caption, ctx, b.width);
    case 'attachment':
      return `<p class="attachment"><span aria-hidden="true">📎</span> <strong>${esc(b.name)}</strong>${b.size ? ` <span class="muted">${esc(formatBytes(b.size))}</span>` : ''}</p>`;
    case 'reasoning':
      return `<details class="reasoning"><summary>${esc(b.title ?? 'Reasoning')}</summary><div class="md">${markdown(b.text, ctx)}</div></details>`;
    case 'document':
      return `<section class="document"><h3>${esc(b.title)}</h3>${b.language ? codeBlock(b.language, b.content, ctx) : `<div class="md">${markdown(b.content, ctx)}</div>`}</section>`;
    case 'sources':
      return `<section class="sources"><h3>Sources</h3><ol>${b.items
        .filter((s) => safeUrl(s.url))
        .map((s) => `<li><a href="${esc(s.url)}">${esc(s.title)}</a> <span class="muted">${esc(hostname(s.url))}</span></li>`)
        .join('')}</ol></section>`;
    case 'notice':
      return `<p class="notice">${esc(b.text)}</p>`;
  }
}

function figure(assetId: string, alt: string | undefined, caption: string | undefined, ctx: Ctx, width?: number): string {
  const asset = ctx.conv.assets[assetId];
  const name = alt || 'image';
  if (!asset?.data?.length) return `<p class="missing">Image not available: ${esc(name)}</p>`;
  const size = width ? ` style="width:${Math.round(width)}px"` : '';
  const align = width && width <= 160 ? ' style="text-align:left"' : '';
  return `<figure${align}><img src="${dataUrl(asset.data, asset.mimeType)}" alt="${esc(name)}" loading="lazy"${size}>${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`;
}

function codeBlock(lang: string, code: string, ctx: Ctx, title?: string): string {
  const diagram = ctx.opts.renderDiagrams ? diagramAsset(ctx.conv, lang, code) : undefined;
  if (diagram) {
    return `<figure class="diagram"><img src="${dataUrl(diagram.data!, 'image/svg+xml')}" alt="Diagram"><details><summary>Diagram source</summary>${codeBlock('', code, { ...ctx, opts: { ...ctx.opts, renderDiagrams: false } }, 'mermaid')}</details></figure>`;
  }
  const l = lang.trim().toLowerCase();
  let inner: string;
  if (ctx.colour && l && lowlight.registered(l)) {
    try {
      inner = toHtml(lowlight.highlight(l, code.replace(/\n$/, '')));
    } catch {
      inner = esc(code);
    }
  } else inner = esc(code.replace(/\n$/, ''));
  const icon = langIcon(l, '#3b3f46', !ctx.colour);
  const name = icon?.name ?? l;
  const head = `${icon ? `<img class="lang" src="${svgDataUrl(icon.svg)}" alt=""${icon.svg.includes('#3b3f46') ? ' data-mono="true"' : ''}>` : ''}<span>${esc(name || 'code')}</span>${title ? `<span class="title">${esc(title)}</span>` : ''}`;
  return `<div class="code"><div class="code-head">${head}<button type="button" class="copy">Copy</button></div><pre><code${l ? ` class="language-${esc(l)}"` : ''}>${inner}</code></pre></div>`;
}

// ---------- Markdown (mdast) → HTML ----------

function markdown(text: string, ctx: Ctx): string {
  // Messages are <h2>; headings inside an answer start at <h3>.
  const tree = toHast(nestHeadings(parseMarkdown(text), 3), {
    handlers: {
      code: (_s: State, n: Code) => raw(codeBlock(n.lang ?? '', n.value, ctx)),
      math: (_s: State, n: MathNode) => raw(math(n.value, true)),
      inlineMath: (_s: State, n: InlineMath) => raw(math(n.value, false)),
      superscript: (s: State, n: any) => ({ type: 'element', tagName: 'sup', properties: {}, children: s.all(n) }) as Element,
      subscript: (s: State, n: any) => ({ type: 'element', tagName: 'sub', properties: {}, children: s.all(n) }) as Element,
      // Remote images would load from the web when the file is opened; link to them instead.
      image: (_s: State, n: Image) => (safeUrl(n.url) ? raw(`<a href="${esc(n.url)}">[Image: ${esc(n.alt || 'image')}]</a>`) : raw(esc(n.alt ?? ''))),
      link: (s: State, n: Link) => {
        const children = s.all(n);
        if (!safeUrl(n.url)) return children;
        return { type: 'element', tagName: 'a', properties: { href: n.url } as Properties, children } as Element;
      },
    } as any,
  }) as HastRoot;
  if (ctx.anchors) anchorWords(tree);
  return toHtml(tree, { allowDangerousHtml: true });
}

const raw = (value: string) => ({ type: 'raw', value }) as unknown as ElementContent;

function math(latex: string, display: boolean): string {
  try {
    return temml.renderToString(latex, { displayMode: display, throwOnError: true, annotate: true } as any);
  } catch {
    return display ? `<pre class="math-src"><code>${esc(latex)}</code></pre>` : `<code>${esc(latex)}</code>`;
  }
}

/** Bold word beginnings in prose text nodes (never inside code or math). */
function anchorWords(node: HastRoot | Element) {
  node.children = node.children.flatMap((c): any => {
    if (c.type === 'element') {
      if (!['code', 'pre', 'math', 'svg'].includes(c.tagName)) anchorWords(c);
      return [c];
    }
    if (c.type !== 'text') return [c];
    return wordAnchorRuns(c.value).map((run) =>
      run.anchor
        ? { type: 'element', tagName: 'b', properties: { className: ['wa'] }, children: [{ type: 'text', value: run.text }] }
        : { type: 'text', value: run.text },
    );
  });
}

function prose(s: string, ctx: Ctx): string {
  if (!ctx.anchors) return esc(s);
  return wordAnchorRuns(s)
    .map((r) => (r.anchor ? `<b class="wa">${esc(r.text)}</b>` : esc(r.text)))
    .join('');
}

// ---------- page ----------

// Latin, Latin-1 and common punctuation: other scripts fall through to the reader's system fonts.
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

function fontFaces(r: ReadingOptions, fonts?: HtmlFonts): string {
  if (!fonts) return '';
  let out = '';
  for (const f of fonts.web ?? []) {
    out += `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};font-display:swap;unicode-range:${LATIN};src:url(data:font/woff2;base64,${base64(f.data)}) format("woff2")}`;
  }
  if (fonts.reading) {
    const family = FONTS[r.font].family;
    const face = (data: Uint8Array, weight: number) =>
      `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;font-display:swap;src:url(${dataUrl(data, sniffFont(data))})}`;
    out += face(fonts.reading.regular, 400) + (fonts.reading.bold ? face(fonts.reading.bold, 700) : '');
  }
  return out;
}

/** The Studio look (Rune's OpenCode design): palette, monospace labels and syntax colours. */
function studioCss(r: ReadingOptions): string {
  const vars = (p: StudioPalette) =>
    `--page:${p.page};--ink:${p.ink};--muted:${p.muted};--border:${p.border};--subtle:${p.raised};--user:${p.raised};--code:${p.raised};--link:${p.link};--accent:${p.ink};--user-accent:${p.muted}${r.font === 'inter' ? ';--display:var(--font)' : ''}`;
  const light = { ...STUDIO.light, page: r.tint === 'none' ? STUDIO.light.page : TINTS[r.tint].hex };
  const syntax = (rules: string[][], prefix: string) =>
    rules
      .map(([scope, color]) => {
        const classes = HLJS_SCOPES[scope];
        return classes ? classes.map((c) => `${prefix}.studio .hljs-${c}{color:${color}}`).join('') : '';
      })
      .join('');
  const mono = '"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
  return `:root{${vars(light)}}[data-theme=dark]{${vars(STUDIO.dark)}}
.studio .avatar{display:none}
.studio .who{font-family:${mono};text-transform:uppercase;letter-spacing:.06em;font-size:.74em;font-weight:500;color:var(--ink);gap:.9rem}
.studio .who .name{font-family:inherit;font-weight:500}.studio .user .who{color:var(--muted)}
.studio .who time,.studio .tag{font-family:inherit;text-transform:none;letter-spacing:0}
.studio .user .body{border:1px solid var(--border);border-radius:8px}
.studio .kicker{font-family:${mono};color:var(--muted);font-weight:500;letter-spacing:.06em}
.studio .doc-head{border-bottom:1px solid var(--border)}
.studio .toc-title{font-family:${mono};font-weight:500}
.studio .code,.studio .document{border-radius:6px}.studio .code-head{font-family:${mono}}
${syntax(STUDIO_SYNTAX.light, '')}${syntax(STUDIO_SYNTAX.dark, '[data-theme=dark] ')}`;
}

/** highlight.js classes for each TextMate scope group in STUDIO_SYNTAX. */
const HLJS_SCOPES: Record<string, string[]> = {
  comment: ['comment', 'quote'],
  'string, string.quoted, punctuation.definition.string': ['string', 'regexp', 'addition'],
  'constant.numeric, constant.language, constant.character, constant.other': ['number', 'literal', 'symbol'],
  'keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier': ['keyword', 'selector-tag', 'built_in', 'doctag'],
  'entity.name.function, support.function, meta.function-call': ['title', 'section'],
  'entity.name.class, entity.name.type, support.class, support.type': ['type'],
  'variable.other.property, support.variable.property, entity.other.attribute-name': ['attr', 'property', 'attribute', 'variable'],
  'entity.name.tag, meta.tag': ['tag', 'name'],
};

function css(r: ReadingOptions, opts: ExportOptions, accent: string, accentDark: string): string {
  const family = FONTS[r.font].family;
  const stack = `"${family}", ${r.font === 'libertinus' ? 'Georgia, "Times New Roman", serif' : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'}`;
  // Inter Tight for titles and names; reading-comfort fonts keep their own shapes everywhere.
  const display = r.font === 'inter' ? `"Inter Tight", ${stack}` : stack;
  const size = Math.round(16 * r.size * (r.font === 'opendyslexic' ? 0.94 : 1) * 10) / 10;
  const page = TINTS[r.tint].hex;
  return `
:root{--font:${stack};--display:${display};--size:${size}px;--lh:${r.lineHeight};--ls:${r.letterSpacing}em;--ws:${((r.wordSpacing - 100) / 100) * 0.25}em;
--measure:${r.shortLines ? '36em' : '46em'};--page:${page};--ink:${r.highContrast ? '#000' : '#1f2328'};--muted:${r.highContrast ? '#262626' : '#57606a'};
--border:${r.highContrast ? '#4a4a4a' : '#d0d7de'};--subtle:rgba(0,0,0,.04);--user:rgba(47,111,223,.08);--code:rgba(0,0,0,.035);--link:${r.highContrast ? '#0033cc' : '#0a5fd0'};
--accent:${r.minimal ? 'var(--ink)' : accent};--user-accent:${r.minimal ? 'var(--ink)' : '#2f6fdf'}}
[data-theme=dark]{--page:${r.highContrast ? '#000' : '#17181c'};--ink:${r.highContrast ? '#fff' : '#e6e7eb'};--muted:${r.highContrast ? '#e0e0e0' : '#a0a3ad'};
--border:${r.highContrast ? '#9a9a9a' : '#30333b'};--subtle:rgba(255,255,255,.05);--user:rgba(126,168,255,.12);--code:rgba(255,255,255,.05);--link:${r.highContrast ? '#9cc3ff' : '#7ea8ff'};
--accent:${r.minimal ? 'var(--ink)' : accentDark};--user-accent:${r.minimal ? 'var(--ink)' : '#7ea8ff'}}
*{box-sizing:border-box}
html{background:var(--page);color:var(--ink);font:var(--size)/var(--lh) var(--font);letter-spacing:var(--ls);word-spacing:var(--ws);-webkit-text-size-adjust:100%;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;font-feature-settings:"cv11","calt"}
body{margin:0}
a{color:var(--link)}
.hc a{text-decoration:underline}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:var(--page);padding:6px 10px;z-index:9}
.layout{display:grid;grid-template-columns:minmax(0,15rem) minmax(0,1fr);gap:2.5rem;max-width:calc(var(--measure) + 20rem);margin:0 auto;padding:2rem 1.25rem 4rem}
.toc{position:sticky;top:1.5rem;align-self:start;max-height:calc(100vh - 3rem);overflow:auto;font-size:.84em;line-height:1.4;letter-spacing:0;word-spacing:0}
.toc-title{font-weight:700;color:var(--muted);margin:0 0 .5rem;text-transform:uppercase;font-size:.78em;letter-spacing:.06em}
.toc ol{margin:0;padding-left:1.3em;color:var(--muted)}.toc li{margin:.35em 0}.toc a{color:var(--ink);text-decoration:none}.toc a:hover{text-decoration:underline}
main{max-width:var(--measure);min-width:0}
.doc-head{position:relative;border-bottom:2px solid var(--accent);padding-bottom:1rem;margin-bottom:1.5rem}
.kicker{display:flex;align-items:center;gap:.5em;margin:0;color:var(--accent);font-weight:600;font-size:.78em;text-transform:uppercase;letter-spacing:.1em}
.kicker .logo{width:1.6em;height:1.6em}
h1{font-family:var(--display);font-size:2.1em;line-height:1.12;letter-spacing:-.01em;margin:.35em 2.5rem .35em 0}
[data-theme=dark] img[data-mono=true]{filter:invert(1) brightness(1.6)}
.meta{margin:0;color:var(--muted);font-size:.85em}
.theme{position:absolute;top:0;right:0;width:2.2rem;height:2.2rem;border-radius:50%;border:1px solid var(--border);background:transparent;color:var(--ink);font-size:1.1rem;cursor:pointer}
.turn{margin:0 0 1.4rem;scroll-margin-top:1rem}
.separate .turn{padding-bottom:1.4rem;border-bottom:1px solid var(--border);margin-bottom:1.8rem}
.who{display:flex;align-items:center;gap:.6rem;font-size:.95em;margin:0 0 .5rem;color:var(--accent);letter-spacing:0}
.who .name{font-family:var(--display);font-weight:600}
.avatar{display:grid;place-items:center;width:1.9em;height:1.9em;border-radius:.55em;border:1px solid var(--border);background:var(--page);flex:none}
.avatar img{width:1.15em;height:1.15em;border-radius:0}
.user .avatar{border-radius:50%;border:0;background:var(--user)}
.user .avatar img{width:1em;height:1em}
.user .who{color:var(--user-accent)}
.who time,.tag{font-weight:400;color:var(--muted);font-size:.85em}
.tag{border:1px solid var(--border);border-radius:99px;padding:0 .5em;font-size:.9em}
.anchor{margin-left:auto;color:var(--muted);text-decoration:none;opacity:0}.turn:hover .anchor,.anchor:focus{opacity:1}
.user .body{background:var(--user);border-radius:12px;padding:.7rem 1rem}
.minimal .user .body{background:transparent;border-left:3px solid var(--border);border-radius:0}
.body>*:first-child,.md>*:first-child{margin-top:0}.body>*:last-child,.md>*:last-child{margin-bottom:0}
.plain{white-space:normal;overflow-wrap:anywhere}
h3,h4,h5,h6{font-family:var(--display);line-height:1.25;margin:1.3em 0 .5em}
.md h3,.md h4{font-family:var(--display);line-height:1.2}
.md h3{font-size:1.2em}.md h4{font-size:1.08em}.md h5,.md h6{font-size:1em}
p,ul,ol,blockquote,table,figure,.code,details{margin:.75em 0}
li>p{margin:.25em 0}
blockquote{border-left:3px solid var(--border);margin-left:0;padding-left:1em;color:var(--muted)}
.bold-emph em{font-style:normal;font-weight:700}
b.wa{font-weight:700}
code{font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86em;letter-spacing:0;word-spacing:0}
:not(pre)>code{background:var(--code);border-radius:4px;padding:.1em .3em}
.code{border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--code);break-inside:avoid}
.code-head{display:flex;align-items:center;gap:.5em;font-size:.75em;font-weight:600;color:var(--muted);padding:.35rem .5rem .35rem .75rem;border-bottom:1px solid var(--border);background:var(--subtle);letter-spacing:0;word-spacing:0}
.code-head img.lang{width:1.25em;height:1.25em;border-radius:0}
.code-head .title{font-weight:400;opacity:.85}
.code-head .copy{margin-left:auto}
.copy{font:inherit;color:inherit;background:transparent;border:1px solid var(--border);border-radius:6px;padding:.1em .6em;cursor:pointer}
pre{margin:0;padding:.75rem;overflow:auto;line-height:1.5}
table{border-collapse:collapse;display:block;overflow:auto;max-width:100%;font-size:.92em}
th,td{border:1px solid var(--border);padding:.35em .7em;text-align:left;vertical-align:top}th{background:var(--subtle)}
img{max-width:100%;height:auto;border-radius:6px}
figure{margin:1em 0;text-align:center}figcaption{color:var(--muted);font-size:.85em;margin-top:.4em}
.diagram img{background:#fff;padding:.75rem;border:1px solid var(--border)}
.diagram details{text-align:left}
math[display=block]{overflow-x:auto;overflow-y:hidden;margin:.8em 0}
.reasoning{border:1px solid var(--border);border-radius:8px;padding:.5rem .9rem;background:var(--subtle);color:var(--muted)}
.reasoning summary,.diagram summary{cursor:pointer;font-weight:600;font-size:.88em}
.document{border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:8px;padding:.25rem 1rem .75rem}
.sources{font-size:.88em}.sources h3{font-size:.9em;color:var(--muted);margin:.8em 0 .3em}.sources ol{padding-left:1.4em;margin:0}
.notice{color:var(--muted);font-style:italic;font-size:.9em}
.attachment{display:inline-block;border:1px solid var(--border);border-radius:8px;padding:.3em .7em;font-size:.9em}
.muted{color:var(--muted)}
.missing{border:1px dashed var(--border);border-radius:6px;padding:.6em;color:var(--muted)}
.doc-foot{margin-top:3rem;color:var(--muted);font-size:.78em}
${opts.reading.minimal ? '' : HLJS}${studioApplies(opts) ? studioCss(opts.reading) : ''}
.copy{transition:transform ${SPRINGS.bouncy.duration}s ${springEasing(SPRINGS.bouncy)}}.copy.done{transform:scale(1.08)}
@media (prefers-reduced-motion:reduce){.copy{transition:none}}
@media (max-width:52rem){.layout{grid-template-columns:1fr;gap:0}.toc{display:none}}
@media print{.toc,.theme,.copy,.anchor,.skip{display:none!important}.layout{display:block;padding:0;max-width:none}
html{background:var(--page);-webkit-print-color-adjust:exact;print-color-adjust:exact}details{display:block}details>summary{list-style:none}
details:not([open])>*:not(summary){display:block}.turn{break-inside:auto}.who{break-after:avoid}a{text-decoration:none}}
`;
}

/**
 * Collapsible sections (reasoning, diagram source) open and close with Rune's REFLOW spring
 * (0.4 s, no bounce: x(t) = (1 + ωt)·e^(−ωt)), continuing from wherever an interrupted motion is.
 */
const DETAILS_SPRING = `var W=${((2 * Math.PI) / SPRINGS.smooth.duration).toFixed(4)},still=matchMedia('(prefers-reduced-motion: reduce)');
document.addEventListener('click',function(e){var s=e.target.closest&&e.target.closest('summary');if(!s||still.matches)return;var d=s.parentElement;if(d.tagName!=='DETAILS')return;
e.preventDefault();var opening=!d.dataset.want?!d.open:d.dataset.want!=='open';d.dataset.want=opening?'open':'closed';
var from=d.getBoundingClientRect().height;if(opening)d.open=true;d.style.height='';var cs=getComputedStyle(d),edge=parseFloat(cs.borderTopWidth)+parseFloat(cs.borderBottomWidth);
var to=opening?d.scrollHeight+edge:s.offsetHeight+edge+parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom);
d.style.overflow='hidden';d.style.height=from+'px';var t0=null,id=(d._spring||0)+1;d._spring=id;
requestAnimationFrame(function f(t){if(d._spring!==id)return;if(t0===null)t0=t;var k=W*(t-t0)/1000,x=(1+k)*Math.exp(-k);
d.style.height=(to+(from-to)*x)+'px';if(x>0.002){requestAnimationFrame(f);return}
d.style.height='';d.style.overflow='';if(!opening)d.open=false;delete d.dataset.want})});`;

// One Light / One Dark token colours (as in the PDF).
const HLJS = `.hljs-comment,.hljs-quote{color:#6a737d;font-style:italic}.hljs-keyword,.hljs-selector-tag,.hljs-built_in,.hljs-doctag{color:#a626a4}
.hljs-string,.hljs-regexp,.hljs-addition,.hljs-attribute,.hljs-meta .hljs-string{color:#50a14f}.hljs-number,.hljs-literal,.hljs-symbol,.hljs-bullet{color:#986801}
.hljs-title,.hljs-section,.hljs-title.function_{color:#4078f2}.hljs-type,.hljs-class .hljs-title,.hljs-title.class_{color:#c18401}.hljs-variable,.hljs-template-variable,.hljs-attr,.hljs-property{color:#e45649}
.hljs-meta,.hljs-selector-id,.hljs-selector-class{color:#0184bc}.hljs-deletion{color:#e45649}
[data-theme=dark] .hljs-comment,[data-theme=dark] .hljs-quote{color:#7f848e}[data-theme=dark] .hljs-keyword,[data-theme=dark] .hljs-selector-tag,[data-theme=dark] .hljs-built_in{color:#c678dd}
[data-theme=dark] .hljs-string,[data-theme=dark] .hljs-regexp,[data-theme=dark] .hljs-addition,[data-theme=dark] .hljs-attribute{color:#98c379}[data-theme=dark] .hljs-number,[data-theme=dark] .hljs-literal{color:#d19a66}
[data-theme=dark] .hljs-title,[data-theme=dark] .hljs-section{color:#61afef}[data-theme=dark] .hljs-type,[data-theme=dark] .hljs-title.class_{color:#e5c07b}[data-theme=dark] .hljs-variable,[data-theme=dark] .hljs-attr,[data-theme=dark] .hljs-property{color:#e06c75}`;

const SCRIPT = `(function(){var d=document.documentElement;
document.querySelector('.theme').addEventListener('click',function(){d.dataset.theme=d.dataset.theme==='dark'?'light':'dark'});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.copy');if(!b)return;
var code=b.closest('.code').querySelector('code').innerText;navigator.clipboard.writeText(code).then(function(){b.textContent='Copied';b.classList.add('done');setTimeout(function(){b.textContent='Copy';b.classList.remove('done')},1500)})});
${DETAILS_SPRING}
window.addEventListener('beforeprint',function(){document.querySelectorAll('details').forEach(function(x){x.dataset.wasOpen=x.open;x.open=true})});
window.addEventListener('afterprint',function(){document.querySelectorAll('details').forEach(function(x){x.open=x.dataset.wasOpen==='true'})});})();`;

// ---------- helpers ----------

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function safeUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url);
}

function base64(data: Uint8Array): string {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

function dataUrl(data: Uint8Array, mimeType: string): string {
  const info = sniffImage(data);
  const type =
    info.format === 'svg'
      ? 'image/svg+xml'
      : info.format !== 'unknown'
        ? `image/${info.format === 'jpg' ? 'jpeg' : info.format}`
        : mimeType || 'application/octet-stream';
  return `data:${type};base64,${base64(data)}`;
}

function sniffFont(data: Uint8Array): string {
  return data[0] === 0x4f && data[1] === 0x54 ? 'font/otf' : 'font/ttf';
}
