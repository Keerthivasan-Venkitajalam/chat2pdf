import type { PhrasingContent, RootContent, Table } from 'mdast';
import { tex2typst } from 'tex2typst';
import { isPullQuote, nestHeadings, parseMarkdown, plainText } from '../../markdown/parse';
import { type Translator, translator } from '../../i18n';
import { coverFacts, diagramAsset, documentLang, formatBytes, formatTime, hostname, isBrief, isRtl, messagePreview, RAGGED_LANGS, speaker, visualLength } from '../../model/filter';
import { type PageLayout, pageLayout } from '../../model/page';
import { FONTS, TINTS, wordAnchorRuns, type ReadingOptions } from '../../model/reading';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from '../../model/types';
import { langIcon, siteIcon, userIcon } from '../../brand';
import { STUDIO, STUDIO_SYNTAX, studioApplies, themeFor } from '../../model/looks';
import { DARK_TM_THEME, lookTmTheme, monoTmTheme, TEMPLATE } from './template';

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
const num = (n: number) => Number(n.toFixed(3));
const colours = (palette: object) =>
  `(${Object.entries(palette)
    .map(([k, v]) => `${k}: rgb(${tstr(v)})`)
    .join(', ')})`;

export function emitTypst(
  conv: Conversation,
  opts: ExportOptions,
  images: Record<string, PreparedImage>,
  heal: HealState,
  extraFontFamilies: string[] = [],
): Emitted {
  const dark = opts.theme === 'dark';
  const theme = themeFor(opts);
  const layout = pageLayout(opts);
  const tr = translator(opts.locale);
  const ink = theme?.palette.ink ?? (dark ? (opts.reading.highContrast ? '#ffffff' : '#e6e7eb') : opts.reading.highContrast ? '#000000' : '#1f2328');
  const e = new Emitter(images, layout, tr, opts.reading.wordAnchors, (lang) => langIcon(lang, dark ? '#c9ccd3' : '#3b3f46', opts.reading.minimal));
  if (opts.renderDiagrams) e.diagramFor = (lang, code) => diagramAsset(conv, lang, code)?.id;
  const main: string[] = ['#import "/template.typ": *', '#import "/frags.typ": *', '#show: doc', ''];
  const messageLines: Array<[number, number]> = [];

  let questions = 0;
  conv.messages.forEach((m, i) => {
    const question = m.role === 'user' ? ++questions : undefined;
    // "New page for each question": every question after the first starts a page.
    if (opts.pageBreaks && question && question > 1) main.push('#pagebreak(weak: true)');
    const start = main.length;
    main.push(...e.turn(m, conv, opts, heal.plainMessages.has(i), question).split('\n'));
    messageLines.push([start, main.length - 1]);
    main.push('');
  });

  const fragLine0 = 1;
  const frags = ['#import "/template.typ": *', ...e.frags.map((f, i) => `#let f${i} = ${heal.badFrags.has(i) ? f.fallback : f.expr}`)];

  const site = SOURCES[conv.source];
  // Lines break between the facts, never inside one ("Exported 21 / Dec 2026").
  const facts = coverFacts(conv, tr).map((fact) => fact.replace(/ /g, '\u00a0'));
  const title = conv.title.replace(/\s+/g, ' ').trim();
  const lang = documentLang(conv);
  const reading = FONTS[opts.reading.font].family;
  const fonts = theme?.ownFonts
    ? theme.fonts
    : {
        text: reading,
        // Inter Tight is the display cut of Inter; Studio keeps Inter, as Rune does.
        display: opts.reading.font === 'inter' && !studioApplies(opts) ? 'Inter Tight' : reading,
        label: reading,
        math: theme?.serif ? theme.fonts.math : 'New Computer Modern Math',
      };
  const syntax = theme ? theme.syntax : studioApplies(opts) ? STUDIO_SYNTAX[opts.theme] : undefined;
  const config = `#let cfg = (
  theme: ${tstr(opts.theme)},
  look: ${tstr(theme?.look ?? (studioApplies(opts) ? 'studio' : 'classic'))},
  title: ${tstr(title)},
  title-short: ${tstr(shorten(title, Math.min(80, Math.floor(((layout.width - layout.start - layout.end) * (theme?.look === 'terminal' ? 0.6 : 0.7)) / (layout.size * 0.8 * Math.max(0.5, layout.charWidth))))))},
  source-label: ${tstr(site.name)},
  accent: rgb(${tstr(dark ? site.accentDark : site.accent)}),
  facts: ${arr(facts.map(tstr))},
  model-facts: ${conv.model ? 1 : 0},
  url: ${opt(conv.url)},
  url-pieces: ${conv.url ? arr(softBreaks(conv.url, 20).map(tstr)) : '()'},
  labels: (questions: ${tstr(tr.t('Questions'))}, sources: ${tstr(tr.t('Sources'))}, reasoning: ${tstr(tr.t('Reasoning'))}, you: ${tstr(tr.t('You'))}),
  site-icon: "/icons/site.svg",
  user-icon: "/icons/user.svg",
  lang: ${tstr(lang)},
  rtl: ${isRtl(lang)},
  rtl-labels: ${isRtl(tr.locale)},
  contents: ${opts.contents && questions > 1},
  extra-fonts: ${extraFontFamilies.length ? arr(extraFontFamilies.map(tstr)) : '()'},
  fonts: (text: ${tstr(fonts.text)}, display: ${tstr(fonts.display)}, label: ${tstr(fonts.label)}, math: ${tstr(fonts.math)}, own: ${theme ? theme.ownFonts : opts.reading.font === 'inter'}),
  page: (${(['width', 'height', 'start', 'end', 'top', 'bottom', 'aside'] as const).map((k) => `${k}: ${num(layout[k])}pt`).join(', ')}, gutter: ${GUTTER}pt),
  justify: ${!!theme?.justify && !RAGGED_LANGS.has(lang)},
  reading: ${readingConfig(opts.reading, layout)},
  studio: ${studioApplies(opts) ? colours(STUDIO[opts.theme]) : 'none'},
  palette: ${theme ? colours(theme.palette) : 'none'},
  syntax: ${!!syntax},
)
`;

  const enc = new TextEncoder();
  const binaries: Record<string, Uint8Array> = {
    '/themes/dark.tmTheme': enc.encode(DARK_TM_THEME),
    '/themes/mono.tmTheme': enc.encode(monoTmTheme(opts.theme === 'dark')),
    '/themes/look.tmTheme': enc.encode(lookTmTheme(theme?.palette ?? STUDIO[opts.theme], syntax ?? [])),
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

/** Reading-comfort settings as a Typst dictionary (see src/model/reading.ts for the rationale). */
function readingConfig(r: ReadingOptions, layout: PageLayout): string {
  return `(
    size: ${num(layout.size)}pt,
    cap: ${layout.cap}em,
    code-inline: ${layout.codeInline},
    code-block: ${layout.codeBlock},
    // Typst's leading is the gap between lines; the rest of a line is the letters themselves.
    leading: ${num(Math.max(0.3, layout.lineHeight - layout.cap))}em,
    par-spacing: ${num(Math.max(0.9, 1.05 + (r.lineHeight - 1.45) * 2))}em,
    tracking: ${num(r.letterSpacing)}em,
    spacing: ${Math.round(r.wordSpacing)}%,
    page-fill: rgb(${tstr(TINTS[r.tint].hex)}),
    bold-emph: ${r.boldEmphasis},
    high-contrast: ${r.highContrast},
    minimal: ${r.minimal},
    separate-turns: ${r.separateTurns},
  )`;
}

/**
 * A long word, path or key in pieces, so a line can end between them: after punctuation where
 * there is some, else every few characters. Shorter words come back whole.
 */
export function softBreaks(s: string, longest: number): string[] {
  if (!new RegExp(`[^\\s\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}]{${longest + 1}}`, 'u').test(s)) return [s];
  const out: string[] = [];
  // Words and the spaces around them stay together; only the long ones are taken apart.
  for (const word of s.split(/(?<=\s)(?=\S)/)) {
    if ([...word].length <= longest) {
      if (out.length) out[out.length - 1] += word;
      else out.push(word);
      continue;
    }
    const parts = word.match(/[^/\\._?&=:,;|+\s-]{1,10}[/\\._?&=:,;|+\s-]*|[/\\._?&=:,;|+\s-]+/gu) ?? [word];
    if (out.length) out[out.length - 1] += parts.shift() ?? '';
    out.push(...parts);
  }
  return out;
}

class Emitter {
  frags: Array<{ expr: string; fallback: string }> = [];
  /** The drawn diagram (asset id) for a Mermaid code block, if any. */
  diagramFor?: (lang: string, code: string) => string | undefined;
  private footnotes = new Map<string, number>();

  /** Language logos used so far: slug → SVG. */
  icons: Record<string, string> = {};

  /** Longest word that fits where text is being set; shorter in table cells. */
  private longest: number;
  /** Characters of code that fit on a line. */
  private codeColumns: number;
  /** Code of up to this many lines stays on one page (a fifth of its height). */
  private keepLines: number;

  private size: number;
  private width: number;
  /** The column of names, which wide tables may use as well. */
  private margin: number;
  /** Average width of a character in em. */
  private charWidth: number;

  constructor(
    private images: Record<string, PreparedImage>,
    layout: PageLayout,
    private tr: Translator = translator(),
    private anchors = false,
    private iconFor: (lang: string) => { slug: string; name: string; svg: string } | undefined = () => undefined,
  ) {
    const width = layout.width - layout.start - layout.end;
    this.width = width;
    this.size = layout.size;
    this.margin = layout.aside ? layout.aside + GUTTER : 0;
    this.charWidth = layout.charWidth;
    this.longest = Math.max(12, Math.min(40, Math.floor((width / layout.size) * 0.9)));
    // JetBrains Mono is 0.6 em wide, and the block around the code has edges.
    this.keepLines = Math.floor(layout.height / 5 / (layout.size * layout.codeBlock * 1.33));
    this.codeColumns = Math.floor((width - 24) / (layout.size * layout.codeBlock * 0.6));
  }

  /** Prose as a Typst expression: a plain string, or with word anchors bolded and long words breakable. */
  private prose(s: string): string {
    const text = (part: string) => {
      const pieces = softBreaks(part, this.longest);
      return pieces.length === 1 ? tstr(part) : `pieces(${pieces.map(tstr).join(', ')})`;
    };
    if (!this.anchors) return text(s);
    const runs = wordAnchorRuns(s);
    if (runs.length === 1 && !runs[0].anchor) return text(s);
    return `{${runs.map((r) => (r.anchor ? `strong(${tstr(r.text)})` : text(r.text))).join('; ')}}`;
  }

  turn(m: Message, conv: Conversation, opts: ExportOptions, plain: boolean, question?: number): string {
    const user = m.role === 'user';
    const label = speaker(m, conv, this.tr);
    const model = !user && m.model && m.model !== conv.model ? m.model : undefined;
    const time = opts.includeTimestamps ? formatTime(m.createdAt, this.tr.locale) : undefined;
    const brief = user && !plain && isBrief(m);
    const body = m.blocks
      .map((b) => {
        const drawn = plain ? this.plainBlock(b) : this.block(b);
        return brief && (b.type === 'text' || b.type === 'markdown') ? `brief-question({\n${drawn}\n})` : drawn;
      })
      .join('\n');
    return [
      `#turn(role: ${tstr(m.role)}, label: ${tstr(label)}, bookmark: ${tstr(`${label}: ${messagePreview(m, 70, this.tr)}`)}, time: ${opt(time)}, model: ${opt(model)}, n: ${question ?? 'none'}, clear: ${this.opensWide(m)}, {`,
      body || '""',
      '})',
    ].join('\n');
  }

  /** Whether a message opens with something that may use the margin its name stands in. */
  private opensWide(m: Message): boolean {
    const first = m.blocks[0];
    if (first?.type === 'code') return this.wraps(first.code);
    if (first?.type === 'output') return this.wraps(first.text);
    const text = first?.type === 'markdown' ? first.text.trimStart() : '';
    if (/^(```|~~~)/.test(text)) return this.wraps(text.split(/\n(?:```|~~~)/)[0]);
    return text.startsWith('|') && (text.split('\n')[0].match(/\|/g) ?? []).length > DENSE_COLUMNS;
  }

  /** How a block of code sits on the page: long lines wrap with an indent, a short block is not split. */
  private fit(code: string): string {
    return `${this.wraps(code) ? ', wraps: true' : ''}${code.split('\n').length <= this.keepLines ? ', keep: true' : ''}`;
  }

  private wraps(code: string): boolean {
    return code.split('\n').some((line) => visualLength(line) > this.codeColumns);
  }

  private block(b: Block): string {
    switch (b.type) {
      case 'markdown':
        return this.markdown(b.text);
      case 'text':
        // An empty line starts a paragraph, with the space every other paragraph has.
        return b.text
          .trim()
          .split(/\n[ \t]*\n\s*/)
          .map((paragraph) => {
            const lines = `plain-lines(${paragraph
              .split('\n')
              .map((l) => this.prose(l))
              .join(', ')})`;
            return this.isRagged(paragraph) ? `ragged(${lines})` : lines;
          })
          .join('\n');
      case 'code':
        return this.code(b.language, b.code, b.title);
      case 'output':
        return `output-block(${opt(b.title && this.tr.tm(b.title))}, ${tstr(b.text)}${this.fit(b.text)})`;
      case 'image': {
        const img = this.images[b.assetId];
        if (!img) return `missing-image(${tstr(this.missing(b.alt))})`;
        const f = this.frag(
          `(..args) => image(${tstr(img.path)}, alt: ${tstr(b.alt || this.tr.t('Image'))}, ..args)`,
          `(..args) => missing-image(${tstr(this.missing(b.alt))})`,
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
        return `reasoning-block(${opt(b.title && this.tr.tm(b.title))}, {\n${this.markdown(b.text)}\n})`;
      case 'document': {
        // Canvas documents usually repeat their name as a leading heading.
        const content = b.content.replace(new RegExp(`^\\s*#{1,3}\\s+${escapeRegex(b.title.trim())}\\s*\\n`, 'i'), '');
        const body = b.language ? this.code(b.language, b.content) : this.markdown(content);
        return `document-block(${tstr(this.tr.tm(b.title))}, {\n${body}\n})`;
      }
      case 'sources':
        return `sources-list(${arr(b.items.map((s) => `(${tstr(s.title)}, ${tstr(s.url)}, ${tstr(hostname(s.url))})`))})`;
      case 'notice':
        return `notice(${tstr(this.tr.tm(b.text))})`;
    }
  }

  private missing = (alt?: string) => this.tr.t('Image not available: {name}', { name: alt || this.tr.t('Image') });
  private imageNote = (alt?: string | null) => `[${alt ? this.tr.t('Image: {name}', { name: alt }) : this.tr.t('Image')}]`;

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
        return `notice(${tstr(this.imageNote(b.alt))})`;
      default:
        return this.block(b);
    }
  }

  /** A code block, or the drawn diagram for Mermaid source (falling back to the source if it can't be drawn). */
  private code(lang: string, code: string, title?: string): string {
    const icon = this.iconFor(lang);
    if (icon) this.icons[icon.slug] = icon.svg;
    const named = icon ? `, name: ${tstr(icon.name)}, icon: ${tstr(`/icons/lang-${icon.slug}.svg`)}` : '';
    const source = `codeblock(${tstr(lang)}, ${tstr(code)}, title: ${opt(title && this.tr.tm(title))}${named}${this.fit(code)})`;
    const id = this.diagramFor?.(lang, code);
    const img = id ? this.images[id] : undefined;
    if (!img) return source;
    const f = this.frag(`(..args) => image(${tstr(img.path)}, alt: ${tstr(this.tr.t('Diagram'))}, ..args)`, `(..args) => ${source}`);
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
      .map((n, i) => this.mdBlock(n, tight, nodes[i + 1]))
      .filter(Boolean)
      .join('\n');
  }

  /** Whether some word is too long for one line, so stretching the lines around it would leave holes. */
  private isRagged(text: string): boolean {
    return softBreaks(text, this.longest).length > 1;
  }

  private mdBlock(n: RootContent, tight: boolean, next?: RootContent): string {
    switch (n.type) {
      case 'paragraph': {
        const ragged = this.isRagged(plainText(n));
        const inline = `{\n${this.inline(n.children)}\n${tight ? '' : 'parbreak()\n'}}`;
        const body = ragged ? `ragged(${inline})` : inline;
        if (tight) return body;
        // A short line that opens in bold is a title, and one that ends in a colon announces a table,
        // a list or code: it stays with what it introduces.
        const short = plainText(n).length < 300 && !n.children.some((c) => c.type === 'break');
        const announces = !!next && next.type !== 'paragraph' && next.type !== 'thematicBreak' && /[:：]\s*$/.test(plainText(n));
        return short && (n.children[0]?.type === 'strong' || announces) ? `md-lead(${body})` : body;
      }
      case 'heading':
        return `md-heading(${Math.min(n.depth + 1, 6)}, {\n${this.inline(n.children)}\n})`;
      case 'code':
        return this.code(normalizeLang(n.lang), n.value);
      case 'math':
        return `math-block(${this.mathFrag(n.value, true)})`;
      case 'blockquote':
        return `md-quote({\n${this.blocks(n.children, false) || '""'}\n}${isPullQuote(n) ? ', brief: true' : ''})`;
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
    const aligns = Array.from({ length: cols }, (_, i) => t.align?.[i] ?? 'auto');
    const dense = cols > DENSE_COLUMNS;
    const cells = t.children.map((r) => Array.from({ length: cols }, (_, i) => (r.children[i] ? plainText(r.children[i]) : '')));
    const outside = this.longest;
    const widths = this.columnWidths(cells, dense);
    const [head, ...body] = t.children;
    if (widths === null && head && body.length) {
      this.longest = Math.floor(outside * 0.6);
      const record = (r: Table['children'][number]) =>
        arr(Array.from({ length: cols }, (_, i) => (r.children[i]?.children.length ? `{\n${this.inline(r.children[i].children)}\n}` : '""')));
      const records = `md-records(${record(head)}, ${arr(body.map(record))})`;
      this.longest = outside;
      return records;
    }
    const row = (r: Table['children'][number]) =>
      Array.from({ length: cols }, (_, i) => {
        const cell = r.children[i];
        if (!cell) return '""';
        if (widths) this.longest = Math.max(4, Math.floor(widths[i]));
        return `{\n${this.inline(cell.children)}\n}`;
      });
    const options = [
      widths ? `, columns: (${widths.map((w) => `${num(w + CELL_EDGES)}fr`).join(', ')}${cols === 1 ? ',' : ''})` : '',
      dense ? ', dense: true' : '',
      // Rows stay in one piece unless one is long enough to need a page of its own.
      cells.some((r) => r.some((c) => c.length > 700)) ? ', split: true' : '',
    ].join('');
    const out = head ? `md-table(${arr(aligns)}, ${arr(row(head))}, ${body.length ? arr(body.map((r) => arr(row(r)))) : '()'}${options})` : '';
    this.longest = outside;
    return out;
  }

  /**
   * Column widths in characters for a table too wide for the page, shared out as browsers do: each
   * column gets its longest word, and what is left goes to the columns with the most text. A table
   * that fits has none and takes its natural size; null means not even the longest words fit.
   */
  private columnWidths(cells: string[][], dense: boolean): number[] | undefined | null {
    const cols = cells[0]?.length ?? 0;
    const room = (this.width + (dense ? this.margin : 0)) / (this.size * (dense ? 0.8 : 0.9) * this.charWidth) - cols * CELL_EDGES;
    // The header row is bold, so wider.
    const column = (i: number, measure: (cell: string) => number) => Math.max(1, ...cells.map((r, row) => measure(r[i]) * (row ? 1 : 1.15)));
    const widest = Array.from({ length: cols }, (_, i) => Math.min(120, column(i, visualLength)));
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    if (sum(widest) <= room) return undefined;
    const least = Array.from({ length: cols }, (_, i) => Math.min(16, column(i, (cell) => Math.max(0, ...cell.split(/\s+|(?<=[-/_])/).map(visualLength)))));
    const spare = room - sum(least);
    if (spare < 0) return null;
    const wish = widest.map((w, i) => Math.max(0, w - least[i]));
    return least.map((w, i) => w + (spare * wish[i]) / Math.max(1, sum(wish)));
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
        // Short code stays whole; a long path or command runs on to the next line.
        return visualLength(n.value) <= this.longest ? `icode(${tstr(n.value)})` : `icode-long(${softBreaks(n.value, 12).map(tstr).join(', ')})`;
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
        return safeUrl(n.url) ? `md-image-link(${tstr(n.url)}, ${tstr(this.imageNote(n.alt))})` : tstr(n.alt ?? '');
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

/** A running title that stays on one line. */
function shorten(title: string, max: number): string {
  if (visualLength(title) <= max) return title;
  const chars = [...title];
  while (visualLength(chars.join('')) >= max) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** Space between the column of names and the text (Editorial), in points. */
const GUTTER = 14;

/** Space at both sides of a table cell, in characters. */
const CELL_EDGES = 2.6;

/** Tables with more columns than this are set smaller, and may use the margin. */
const DENSE_COLUMNS = 5;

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
