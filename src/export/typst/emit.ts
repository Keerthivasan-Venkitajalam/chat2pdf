import type { PhrasingContent, RootContent, Table } from 'mdast';
import { tex2typst } from 'tex2typst';
import { nestHeadings, parseMarkdown } from '../../markdown/parse';
import { diagramAsset, documentLang, formatBytes, formatDate, formatTime, hostname, messageCount, messagePreview } from '../../model/filter';
import { FONTS, measurePt, TINTS, wordAnchorRuns, type ReadingOptions } from '../../model/reading';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from '../../model/types';
import { langIcon, siteIcon, userIcon } from '../../brand';
import { STUDIO, studioApplies } from '../../model/looks';
import { DARK_TM_THEME, monoTmTheme, studioTmTheme, TEMPLATE } from './template';

/** An image ready to embed: its path in the compiler's virtual file system and pixel size. */
export interface PreparedImage {
  path: string;
  width?: number;
  height?: number;
}

/**
 * Fragments that can fail to compile (math converted from LaTeX, decoded
 * images) are emitted one per line into /frags.typ, each with a fallback.
 * When the compiler reports an error on a fragment's line we switch that
 * fragment to its fallback and compile again.
 */
export interface HealState {
  badFrags: Set<number>;
  /** Messages re-rendered as plain text after an error we couldn't attribute. */
  plainMessages: Set<number>;
}

export interface Emitted {
  files: Record<string, string>;
  binaries: Record<string, Uint8Array>;
  fragCount: number;
  /** Line (0-based) of fragment 0 in /frags.typ. */
  fragLine0: number;
  /** Inclusive 0-based line ranges of each message in /main.typ. */
  messageLines: Array<[number, number]>;
}

export const newHealState = (): HealState => ({ badFrags: new Set(), plainMessages: new Set() });

/** A Typst string literal. All chat text reaches Typst this way, so it is never parsed as markup. */
export function tstr(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\t') out += '\\t';
    else if (c < 0x20 || c === 0x7f) continue;
    else if (c >= 0xd800 && c <= 0xdfff) out += '�';
    else out += ch;
  }
  return `${out}"`;
}

const arr = (items: string[]) => (items.length === 1 ? `(${items[0]},)` : `(${items.join(', ')})`);
const opt = (s: string | undefined | null) => (s ? tstr(s) : 'none');

export function emitTypst(
  conv: Conversation,
  opts: ExportOptions,
  images: Record<string, PreparedImage>,
  heal: HealState,
  extraFontFamilies: string[] = [],
): Emitted {
  const dark = opts.theme === 'dark';
  const ink = dark ? (opts.reading.highContrast ? '#ffffff' : '#e6e7eb') : opts.reading.highContrast ? '#000000' : '#1f2328';
  const e = new Emitter(images, opts.reading.wordAnchors, (lang) => langIcon(lang, dark ? '#c9ccd3' : '#3b3f46', opts.reading.minimal));
  if (opts.renderDiagrams) e.diagramFor = (lang, code) => diagramAsset(conv, lang, code)?.id;
  const main: string[] = ['#import "/template.typ": *', '#import "/frags.typ": *', '#show: doc', ''];
  const messageLines: Array<[number, number]> = [];

  let questions = 0;
  conv.messages.forEach((m, i) => {
    // "New page for each question": every question after the first starts a page.
    if (opts.pageBreaks && m.role === 'user' && questions++ > 0) main.push('#pagebreak(weak: true)');
    const start = main.length;
    main.push(...e.turn(m, conv, opts, heal.plainMessages.has(i)).split('\n'));
    messageLines.push([start, main.length - 1]);
    main.push('');
  });

  const fragLine0 = 1;
  const frags = ['#import "/template.typ": *', ...e.frags.map((f, i) => `#let f${i} = ${heal.badFrags.has(i) ? f.fallback : f.expr}`)];

  const exported = new Date();
  const site = SOURCES[conv.source];
  const meta = [
    site.name,
    conv.model,
    messageCount(conv),
    conv.createdAt && `Started ${formatDate(new Date(conv.createdAt))}`,
    `Exported ${formatDate(exported)}`,
  ]
    .filter(Boolean)
    // Lines break between the facts, never inside one ("Exported 21 / Dec 2026").
    .map((fact) => String(fact).replace(/ /g, '\u00a0'))
    .join('  ·  ');
  const title = conv.title.replace(/\s+/g, ' ').trim();
  const config = `#let cfg = (
  theme: ${tstr(opts.theme)},
  paper: ${tstr(opts.paper)},
  title: ${tstr(title)},
  title-short: ${tstr(title.length > 80 ? `${title.slice(0, 79)}…` : title)},
  source-label: ${tstr(site.name)},
  accent: rgb(${tstr(opts.theme === 'dark' ? site.accentDark : site.accent)}),
  meta: ${tstr(meta)},
  url: ${opt(conv.url)},
  site-icon: "/icons/site.svg",
  user-icon: "/icons/user.svg",
  lang: ${tstr(documentLang(conv))},
  contents: ${opts.contents && conv.messages.filter((m) => m.role === 'user').length > 1},
  extra-fonts: ${extraFontFamilies.length ? arr(extraFontFamilies.map(tstr)) : '()'},
  reading: ${readingConfig(opts.reading, opts)},
  studio: ${studioConfig(opts)},
)
`;

  const enc = new TextEncoder();
  const binaries: Record<string, Uint8Array> = {
    '/themes/dark.tmTheme': enc.encode(DARK_TM_THEME),
    '/themes/mono.tmTheme': enc.encode(monoTmTheme(opts.theme === 'dark')),
    '/themes/studio.tmTheme': enc.encode(studioTmTheme(opts.theme === 'dark')),
    '/icons/site.svg': enc.encode(siteIcon(conv.source, ink)),
    '/icons/user.svg': enc.encode(userIcon(opts.reading.minimal ? ink : dark ? '#7ea8ff' : '#2f6fdf')),
    ...Object.fromEntries(Object.entries(e.icons).map(([slug, svg]) => [`/icons/lang-${slug}.svg`, enc.encode(svg)])),
  };
  return {
    files: {
      '/main.typ': main.join('\n'),
      '/frags.typ': frags.join('\n'),
      '/template.typ': TEMPLATE,
      '/config.typ': config,
    },
    binaries,
    fragCount: e.frags.length,
    fragLine0,
    messageLines,
  };
}

/** The Studio palette as a Typst dictionary, or none for the classic look. */
function studioConfig(opts: ExportOptions): string {
  if (!studioApplies(opts)) return 'none';
  const p = STUDIO[opts.theme === 'dark' ? 'dark' : 'light'];
  return `(${Object.entries(p)
    .map(([k, v]) => `${k}: rgb(${tstr(v)})`)
    .join(', ')})`;
}

/** Body size in points at 100% for each font (OpenDyslexic's letters run large). */
const BASE_PT: Record<ReadingOptions['font'], number> = { inter: 10.2, libertinus: 11, lexend: 10.2, atkinson: 10.6, opendyslexic: 9.6 };
const PAGE_WIDTH_PT = { a4: 595.28, 'us-letter': 612 };
const DEFAULT_MARGIN_PT = 56.69; // 2 cm

/** Reading-comfort settings as a Typst dictionary (see src/model/reading.ts for the rationale). */
function readingConfig(r: ReadingOptions, opts: ExportOptions): string {
  const sizePt = BASE_PT[r.font] * r.size;
  const measure = measurePt(r, sizePt, PAGE_WIDTH_PT[opts.paper], DEFAULT_MARGIN_PT);
  const marginX = measure === null ? DEFAULT_MARGIN_PT : (PAGE_WIDTH_PT[opts.paper] - measure) / 2;
  const num = (n: number) => Number(n.toFixed(3));
  return `(
    family: ${tstr(FONTS[r.font].family)},
    size: ${num(sizePt)}pt,
    // Typst's leading is the gap between lines; ~0.72em of a line is the letters themselves.
    leading: ${num(Math.max(0.3, r.lineHeight - 0.72))}em,
    par-spacing: ${num(Math.max(0.9, 1.05 + (r.lineHeight - 1.45) * 2))}em,
    tracking: ${num(r.letterSpacing)}em,
    spacing: ${Math.round(r.wordSpacing)}%,
    page-fill: rgb(${tstr(TINTS[r.tint].hex)}),
    margin-x: ${num(marginX)}pt,
    bold-emph: ${r.boldEmphasis},
    high-contrast: ${r.highContrast},
    minimal: ${r.minimal},
    separate-turns: ${r.separateTurns},
  )`;
}

class Emitter {
  frags: Array<{ expr: string; fallback: string }> = [];
  /** The drawn diagram (asset id) for a Mermaid code block, if any. */
  diagramFor?: (lang: string, code: string) => string | undefined;
  private footnotes = new Map<string, number>();

  /** Language logos used so far: slug → SVG. */
  icons: Record<string, string> = {};

  constructor(
    private images: Record<string, PreparedImage>,
    private anchors = false,
    private iconFor: (lang: string) => { slug: string; name: string; svg: string } | undefined = () => undefined,
  ) {}

  /** Prose as a Typst expression: a plain string, or with word anchors bolded. */
  private prose(s: string): string {
    if (!this.anchors) return tstr(s);
    const runs = wordAnchorRuns(s);
    if (runs.length === 1 && !runs[0].anchor) return tstr(s);
    return `{${runs.map((r) => (r.anchor ? `strong(${tstr(r.text)})` : tstr(r.text))).join('; ')}}`;
  }

  turn(m: Message, conv: Conversation, opts: ExportOptions, plain: boolean): string {
    const user = m.role === 'user';
    const label = user ? 'You' : SOURCES[conv.source].assistant;
    const model = !user && m.model && m.model !== conv.model ? m.model : undefined;
    const time = opts.includeTimestamps ? formatTime(m.createdAt) : undefined;
    const body = m.blocks.map((b) => (plain ? this.plainBlock(b) : this.block(b))).join('\n');
    return [
      `#turn(role: ${tstr(m.role)}, label: ${tstr(label)}, bookmark: ${tstr(`${label}: ${messagePreview(m)}`)}, time: ${opt(time)}, model: ${opt(model)}, {`,
      body || '""',
      '})',
    ].join('\n');
  }

  private block(b: Block): string {
    switch (b.type) {
      case 'markdown':
        return this.markdown(b.text);
      case 'text':
        return this.anchors
          ? `plain-lines(${b.text
              .split('\n')
              .map((l) => this.prose(l))
              .join(', ')})`
          : `plain-text(${tstr(b.text)})`;
      case 'code':
        return this.code(b.language, b.code, b.title);
      case 'output':
        return `output-block(${opt(b.title)}, ${tstr(b.text)})`;
      case 'image': {
        const img = this.images[b.assetId];
        if (!img) return `missing-image(${tstr(b.alt || 'image')})`;
        const f = this.frag(
          `(..args) => image(${tstr(img.path)}, alt: ${tstr(b.alt || 'image')}, ..args)`,
          `(..args) => missing-image(${tstr(b.alt || 'image')})`,
        );
        // A display width from the chat (logos) scales the picture down, keeping its shape.
        const w = b.width && img.width ? Math.min(b.width, img.width) : img.width;
        const h = b.width && img.width && img.height ? Math.round((img.height * (w ?? img.width)) / img.width) : img.height;
        const small = b.width !== undefined && b.width <= 160;
        return `img-block(${f}, ${w ?? 'none'}, ${h ?? 'none'}, caption: ${opt(b.caption)}${small ? ', small: true' : ''})`;
      }
      case 'attachment':
        return `attachment(${tstr(b.name)}, ${tstr([b.mimeType && friendlyType(b.mimeType), formatBytes(b.size)].filter(Boolean).join(' · '))})`;
      case 'reasoning':
        return `reasoning-block(${opt(b.title)}, {\n${this.markdown(b.text)}\n})`;
      case 'document': {
        // Canvas documents usually repeat their name as a leading heading.
        const content = b.content.replace(new RegExp(`^\\s*#{1,3}\\s+${escapeRegex(b.title.trim())}\\s*\\n`, 'i'), '');
        const body = b.language ? this.code(b.language, b.content) : this.markdown(content);
        return `document-block(${tstr(b.title)}, {\n${body}\n})`;
      }
      case 'sources':
        return `sources-list(${arr(b.items.map((s) => `(${tstr(s.title)}, ${tstr(s.url)}, ${tstr(hostname(s.url))})`))})`;
      case 'notice':
        return `notice(${tstr(b.text)})`;
    }
  }

  /** Fallback rendering used when a message keeps failing to compile. */
  private plainBlock(b: Block): string {
    switch (b.type) {
      case 'markdown':
      case 'text':
      case 'reasoning':
        return `plain-text(${tstr(b.text)})`;
      case 'document':
        return `plain-text(${tstr(`${b.title}\n\n${b.content}`)})`;
      case 'image':
        return `notice(${tstr(`[Image: ${b.alt || 'image'}]`)})`;
      default:
        return this.block(b);
    }
  }

  /** A code block, or the drawn diagram for Mermaid source (falling back to the source if it can't be drawn). */
  private code(lang: string, code: string, title?: string): string {
    const icon = this.iconFor(lang);
    if (icon) this.icons[icon.slug] = icon.svg;
    const named = icon ? `, name: ${tstr(icon.name)}, icon: ${tstr(`/icons/lang-${icon.slug}.svg`)}` : '';
    const source = `codeblock(${tstr(lang)}, ${tstr(code)}, title: ${opt(title)}${named})`;
    const id = this.diagramFor?.(lang, code);
    const img = id ? this.images[id] : undefined;
    if (!img) return source;
    const f = this.frag(`(..args) => image(${tstr(img.path)}, alt: "Diagram", ..args)`, `(..args) => ${source}`);
    return `img-block(${f}, ${img.width ?? 'none'}, ${img.height ?? 'none'}, fill: white)`;
  }

  private frag(expr: string, fallback: string): string {
    const i = this.frags.length;
    this.frags.push({ expr: expr.replace(/\s*\n\s*/g, ' '), fallback });
    return `f${i}`;
  }

  private mathFrag(latex: string, display: boolean): string {
    const fallback = `math-fallback(${tstr(latex)}, display: ${display})`;
    const typ = latexToTypst(latex);
    if (typ === null) return this.frag(fallback, fallback);
    // The LaTeX source is the equation's alternative text for screen readers (PDF/UA).
    return this.frag(
      display ? `math.equation(block: true, alt: ${tstr(latex)}, $ ${typ} $.body)` : `math.equation(alt: ${tstr(latex)}, $${typ}$.body)`,
      fallback,
    );
  }

  // ---------- Markdown (mdast) → Typst code ----------

  markdown(text: string): string {
    return this.blocks(nestHeadings(parseMarkdown(text)).children, false) || '""';
  }

  private blocks(nodes: RootContent[], tight: boolean): string {
    return nodes
      .map((n) => this.mdBlock(n, tight))
      .filter(Boolean)
      .join('\n');
  }

  private mdBlock(n: RootContent, tight: boolean): string {
    switch (n.type) {
      case 'paragraph': {
        if (tight) return `{\n${this.inline(n.children)}\n}`;
        const body = `{\n${this.inline(n.children)}\nparbreak()\n}`;
        // A short line that opens in bold is a title: it stays with what it introduces.
        const lead = n.children[0]?.type === 'strong' && JSON.stringify(n.children).length < 600 && !n.children.some((c) => c.type === 'break');
        return lead ? `md-lead(${body})` : body;
      }
      case 'heading':
        return `md-heading(${Math.min(n.depth + 1, 6)}, {\n${this.inline(n.children)}\n})`;
      case 'code':
        return this.code(normalizeLang(n.lang), n.value);
      case 'math':
        return `math-block(${this.mathFrag(n.value, true)})`;
      case 'blockquote':
        return `md-quote({\n${this.blocks(n.children, false) || '""'}\n})`;
      case 'list': {
        const tightList = n.spread !== true && !n.children.some((c) => c.spread);
        const items = n.children.map((item) => {
          const body = `{\n${this.blocks(item.children, tightList) || '""'}\n}`;
          return typeof item.checked === 'boolean' ? `task-item(${item.checked}, ${body})` : body;
        });
        if (!items.length) return '';
        const tasks = n.children.every((item) => typeof item.checked === 'boolean');
        return `md-list(ordered: ${!!n.ordered}, start: ${n.start ?? 1}, tight: ${tightList}, tasks: ${tasks}, ${arr(items)})`;
      }
      case 'table':
        return this.table(n);
      case 'thematicBreak':
        return 'md-rule()';
      case 'html':
        return `plain-text(${tstr(n.value)})`;
      case 'footnoteDefinition':
        return `md-footnote(${tstr(String(this.footnoteNumber(n.identifier)))}, {\n${this.blocks(n.children, true) || '""'}\n})`;
      case 'definition':
        return '';
      default:
        // Phrasing content at block level (rare): render inline.
        return 'children' in n ? `{\n${this.inline((n as any).children)}\nparbreak()\n}` : '';
    }
  }

  private table(t: Table): string {
    const cols = Math.max(1, ...t.children.map((r) => r.children.length));
    const aligns = Array.from({ length: cols }, (_, i) => t.align?.[i] ?? 'left');
    const row = (r: Table['children'][number]) =>
      Array.from({ length: cols }, (_, i) => {
        const cell = r.children[i];
        return cell ? `{\n${this.inline(cell.children)}\n}` : '""';
      });
    const [head, ...body] = t.children;
    if (!head) return '';
    return `md-table(${arr(aligns)}, ${arr(row(head))}, ${body.length ? arr(body.map((r) => arr(row(r)))) : '()'})`;
  }

  private inline(nodes: PhrasingContent[]): string {
    const out = nodes.map((n) => this.mdInline(n)).filter(Boolean);
    return out.length ? out.join('\n') : '""';
  }

  private mdInline(n: PhrasingContent): string {
    switch (n.type) {
      case 'text':
        // Soft line breaks are kept: chat answers use them for poems, addresses, etc.
        return n.value
          .split('\n')
          .map((s) => this.prose(s))
          .join('\nlinebreak()\n');
      case 'emphasis':
        return `emph({\n${this.inline(n.children)}\n})`;
      case 'strong':
        return `strong({\n${this.inline(n.children)}\n})`;
      case 'delete':
        return `strike({\n${this.inline(n.children)}\n})`;
      // @ts-expect-error superscript and subscript come from raw HTML (src/markdown/html.ts)
      case 'superscript':
        return `super({\n${this.inline((n as any).children)}\n})`;
      // @ts-expect-error see above
      case 'subscript':
        return `sub({\n${this.inline((n as any).children)}\n})`;
      case 'inlineCode':
        return `icode(${tstr(n.value)})`;
      case 'inlineMath':
        return this.mathFrag(n.value, false);
      case 'break':
        return 'linebreak()';
      case 'link': {
        const body = `{\n${this.inline(n.children)}\n}`;
        return safeUrl(n.url) ? `link(${tstr(n.url)}, ${body})` : body;
      }
      case 'linkReference':
        return this.inline(n.children);
      case 'image':
        return safeUrl(n.url) ? `md-image-link(${tstr(n.url)}, ${tstr(n.alt || 'image')})` : tstr(n.alt ?? '');
      case 'imageReference':
        return tstr(n.alt ?? '');
      case 'footnoteReference':
        return `super(${tstr(String(this.footnoteNumber(n.identifier)))})`;
      case 'html':
        return /^<br\s*\/?>$/i.test(n.value.trim()) ? 'linebreak()' : '';
      default:
        return 'children' in n ? this.inline((n as any).children) : 'value' in n ? tstr(String((n as any).value)) : '';
    }
  }

  private footnoteNumber(id: string): number {
    if (!this.footnotes.has(id)) this.footnotes.set(id, this.footnotes.size + 1);
    return this.footnotes.get(id)!;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url);
}

function normalizeLang(lang?: string | null): string {
  const l = (lang ?? '').trim().toLowerCase();
  return l === 'text' || l === 'plaintext' || l === 'txt' ? '' : l;
}

function friendlyType(mime: string): string {
  const map: Record<string, string> = {
    'application/pdf': 'PDF',
    'text/csv': 'CSV',
    'text/plain': 'Text',
    'application/json': 'JSON',
    'application/zip': 'ZIP',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'Word',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'Excel',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PowerPoint',
  };
  return map[mime] ?? mime.split('/').pop()?.toUpperCase() ?? '';
}

/** LaTeX (as chat assistants write it) → Typst math, or null if it can't be converted. */
export function latexToTypst(latex: string): string | null {
  const tex = latex
    .trim()
    .replace(/\\(?:label|tag)\{[^}]*\}/g, '')
    .replace(/\\nonumber|\\notag/g, '')
    .replace(/\\(?:d|t)frac/g, '\\frac')
    .replace(/\\begin\{(align|gather)\*?\}/g, (_m, env) => `\\begin{${env === 'align' ? 'aligned' : 'gathered'}}`)
    .replace(/\\end\{(align|gather)\*?\}/g, (_m, env) => `\\end{${env === 'align' ? 'aligned' : 'gathered'}}`)
    .replace(/\\(?:begin|end)\{equation\*?\}/g, '')
    .trim();
  if (!tex) return null;

  // \boxed{…} around the whole formula is common in worked solutions.
  const boxed = /^\\boxed\{([\s\S]*)\}$/.exec(tex);
  if (boxed && balanced(boxed[1])) {
    const inner = latexToTypst(boxed[1]);
    return inner === null ? null : `#box(stroke: 0.6pt, inset: 4pt, $${inner}$)`;
  }
  try {
    const out = tex2typst(tex)
      .replace(/\s*\n\s*/g, ' ')
      .trim();
    // A '//' would start a Typst comment and swallow the closing '$'.
    return out && !out.includes('//') ? out : null;
  } catch {
    return null;
  }
}

function balanced(s: string): boolean {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth < 0) return false;
  }
  return depth === 0;
}
