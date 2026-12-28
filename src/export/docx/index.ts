import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  ImportedXmlComponent,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  type IParagraphOptions,
  type IRunOptions,
  type ITableBordersOptions,
  type ParagraphChild,
} from 'docx';
import type { PhrasingContent, RootContent, Table as MdTable } from 'mdast';
import { langIcon, siteIcon, userIcon } from '../../brand';
import { codeLanguages } from '../../engine/diagrams';
import { sniffImage } from '../../engine/images';
import { type Translator, translator } from '../../i18n';
import { nestHeadings, parseMarkdown, plainText } from '../../markdown/parse';
import {
  coverFacts,
  diagramAsset,
  documentLang,
  documentText,
  formatBytes,
  formatTime,
  hostname,
  isBrief,
  isRtl,
  RAGGED_LANGS,
  speaker,
} from '../../model/filter';
import { TINTS, wordAnchorRuns } from '../../model/reading';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from '../../model/types';
import { columnWidths } from '../columns';
import { MONO, type WordLook, wordLook } from './look';
import { latexToOmml } from './omml';

// Word export: native headings (navigation pane), real tables and lists,
// editable equations (OMML), embedded images, clickable links.

/** Emoji and check boxes: in a run of their own, or Word sets the words beside them in the emoji's font too. */
const EMOJI = /((?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f|[\u2610-\u2612])(?:\p{Emoji_Modifier}|\ufe0f|\u200d\p{Extended_Pictographic})*)/u;

/** A word too long for the end of most lines, such as a path or an address. */
const LONG_WORD = /[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{28}/u;

/** Letters of the scripts written from right to left. */
const HAS_RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

type Doc = Array<Paragraph | Table>;
interface Style {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  code?: boolean;
  superScript?: boolean;
  subScript?: boolean;
  color?: string;
  /** Block quote: left rule and indent on paragraphs. */
  quote?: boolean;
  /** Extra left indent (twips) for continuation paragraphs inside list items. */
  indent?: number;
  /** Size in half-points, when it differs from the text around it. */
  size?: number;
}

export interface DocxOptions {
  /** Re-encodes images Word can't embed (WebP, SVG without fallback…) as PNG. */
  convertImage?: (data: Uint8Array, mimeType: string) => Promise<Uint8Array>;
  /** Files of the body font (the look's, or the chosen reading font), embedded so the document looks the same on any computer. */
  fontFiles?: FontFiles;
  /** Files of the font for names and labels, when the look has another one for them. */
  labelFiles?: FontFiles;
  /** JetBrains Mono, embedded for code. */
  monoFiles?: FontFiles;
  /** Rasterises a logo (SVG) to PNG at the given pixel size, as the fallback Word needs for SVG images. */
  rasterise?: (svg: string, px: number) => Promise<Uint8Array>;
}

type FontFiles = { regular: Uint8Array; bold?: Uint8Array; italic?: Uint8Array; boldItalic?: Uint8Array };

/** A logo ready for Word: SVG with a PNG fallback. */
interface Logo {
  svg: Uint8Array;
  png: Uint8Array;
}

export async function renderDocx(
  conv: Conversation,
  opts: ExportOptions,
  { convertImage, fontFiles, labelFiles, monoFiles, rasterise }: DocxOptions = {},
): Promise<{ bytes: Uint8Array; fallbacks: { math: number; images: number } }> {
  const site = SOURCES[conv.source];
  const images = await prepareImages(conv, convertImage);
  const r = opts.reading;
  const tr = translator(opts.locale);
  const lang = documentLang(conv);
  const rtl = isRtl(lang);
  const look = wordLook(opts, conv.source, !!fontFiles);
  if (RAGGED_LANGS.has(lang)) look.justify = false;
  const themed = look.name !== 'classic' && look.name !== 'studio';
  const w = new Writer(images, look, r, tr, rtl);
  if (opts.renderDiagrams) w.diagramFor = (lang, code) => diagramAsset(conv, lang, code)?.id;
  if (rasterise && (look.logos || themed) && !r.minimal) {
    const enc = new TextEncoder();
    const logo = async (svg: string, px = 96): Promise<Logo | undefined> => {
      try {
        return { svg: enc.encode(svg), png: await rasterise(svg, px) };
      } catch {
        return undefined;
      }
    };
    w.logos.site = await logo(siteIcon(conv.source, `#${look.ink}`), themed ? 160 : 96);
    if (look.logos) {
      if (!themed) w.logos.user = await logo(userIcon('#2F6FDF'));
      for (const lang of codeLanguages(conv)) {
        const icon = langIcon(lang, '#3B3F46');
        if (icon && !w.logos[`lang:${icon.slug}`]) w.logos[`lang:${icon.slug}`] = await logo(icon.svg);
      }
    }
  }
  const { font, page } = look;
  const sz = (halfPoints: number) => Math.round(halfPoints * r.size);

  const children: Doc = [...w.cover(conv)];
  if (!r.separateTurns && !themed) children.push(rule(look.border));

  let questions = 0;
  for (const m of conv.messages) {
    const question = m.role === 'user' ? ++questions : undefined;
    children.push(...w.turn(m, conv, opts, question, opts.pageBreaks && !!question && question > 1));
  }

  const start = AlignmentType.LEFT;
  const marker = look.name === 'editorial' || look.name === 'terminal' ? { color: look.accent } : {};
  const heading = (n: 1 | 2 | 3 | 4, before: number, after: number, extra: object = {}) => ({
    id: `Heading${n}`,
    name: `Heading ${n}`,
    basedOn: 'Normal',
    next: 'Normal',
    quickFormat: true,
    run: { size: sz(look.headings[n - 1]), bold: true, ...extra },
    paragraph: { spacing: { before, after }, keepNext: true, alignment: start, indent: { firstLine: 0 } },
  });
  const doc = new Document({
    ...(r.tint !== 'none' ? { background: { color: TINTS[r.tint].hex.slice(1).toUpperCase() } } : {}),
    fonts: [
      ...(fontFiles
        ? [
            {
              name: font,
              data: fontFiles.regular as any,
              bold: fontFiles.bold as any,
              italic: fontFiles.italic as any,
              boldItalic: fontFiles.boldItalic as any,
            },
          ]
        : []),
      ...(labelFiles && look.label !== font ? [{ name: look.label, data: labelFiles.regular as any, bold: labelFiles.bold as any }] : []),
      ...(monoFiles && font !== MONO ? [{ name: MONO, data: monoFiles.regular as any, bold: monoFiles.bold as any, italic: monoFiles.italic as any }] : []),
    ],
    creator: 'Chat2PDF',
    title: conv.title,
    description: `${site.name} conversation exported by Chat2PDF`,
    styles: {
      default: {
        document: {
          run: { font, size: sz(look.body), color: look.ink, characterSpacing: Math.round(r.letterSpacing * (look.body / 2) * r.size * 20) },
          paragraph: {
            // Word's "single" (240) is about 1.2× the font size.
            spacing: { after: Math.round(120 * Math.max(0.8, 1 + (r.lineHeight - 1.45) * 2)), line: Math.round((240 * look.lineHeight) / 1.2) },
            ...(look.justify ? { alignment: AlignmentType.JUSTIFIED } : {}),
          },
        },
        hyperlink: { run: { color: look.link, underline: r.highContrast ? {} : { type: 'none' as const } } },
      },
      paragraphStyles: [
        {
          id: 'Title',
          name: 'Title',
          basedOn: 'Normal',
          run: { size: sz(look.title.size), bold: look.title.bold },
          paragraph: { spacing: { after: 160, line: 240 }, alignment: look.title.centred ? AlignmentType.CENTER : start },
        },
        // Messages are Heading 1, so the navigation pane lists them.
        heading(1, themed ? 400 : 320, 120, look.name === 'academic' ? { bold: false } : {}),
        heading(2, 280, 90),
        heading(3, 220, 70),
        heading(4, 170, 50, look.name === 'academic' && !r.boldEmphasis ? { bold: false, italics: true } : {}),
        {
          id: 'Code',
          name: 'Code',
          basedOn: 'Normal',
          run: { font: MONO, size: sz(look.code), characterSpacing: 0 },
          paragraph: { spacing: { before: 0, after: 0, line: 240 }, alignment: start },
        },
      ],
    },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: LevelFormat.BULLET,
            text: (look.name === 'editorial' ? ['–', '–', '–', '–'] : look.name === 'terminal' ? ['-', '-', '-', '-'] : ['•', '◦', '▪', '•'])[level],
            alignment: AlignmentType.LEFT,
            style: { run: marker, paragraph: { indent: { left: 360 * (level + 1), hanging: 260 } } },
          })),
        },
        {
          reference: 'numbers',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN, LevelFormat.DECIMAL][level],
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { run: marker, paragraph: { indent: { left: 360 * (level + 1), hanging: look.name === 'terminal' ? 360 : 300 } } },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: themed,
          page: {
            size: { width: page.width, height: page.height },
            margin: { top: page.top, bottom: page.bottom, left: page.left, right: page.right, ...(opts.paper === 'phone' ? { header: 300, footer: 300 } : {}) },
          },
        },
        headers: { default: new Header({ children: [w.runningHead(conv.title, site.name)] }), first: new Header({ children: [new Paragraph({})] }) },
        footers: { default: new Footer({ children: [w.pageNumber()] }), first: new Footer({ children: [w.pageNumber()] }) },
        children,
      },
    ],
  });
  const bytes = new Uint8Array(await Packer.toArrayBuffer(doc));
  return { bytes, fallbacks: { math: w.mathFallbacks, images: Object.values(conv.assets).filter((a) => a.data && !images[a.id]).length } };
}

interface PreparedImage {
  data: Uint8Array;
  type: 'png' | 'jpg' | 'gif';
  width: number;
  height: number;
}

async function prepareImages(conv: Conversation, convert?: DocxOptions['convertImage']): Promise<Record<string, PreparedImage>> {
  const out: Record<string, PreparedImage> = {};
  for (const a of Object.values(conv.assets)) {
    if (!a.data?.length) continue;
    let data = a.data;
    let info = sniffImage(data);
    // Vector images are rasterised at 2×; keep their natural display size.
    const natural = info.format === 'svg' ? info : undefined;
    if (!['png', 'jpg', 'gif'].includes(info.format)) {
      if (!convert) continue;
      try {
        data = await convert(data, info.format === 'svg' ? 'image/svg+xml' : a.mimeType);
        info = sniffImage(data);
      } catch {
        continue;
      }
    }
    if (!['png', 'jpg', 'gif'].includes(info.format)) continue;
    const size = natural?.width && natural.height ? natural : info;
    out[a.id] = { data, type: info.format as PreparedImage['type'], width: size.width ?? a.width ?? 600, height: size.height ?? a.height ?? 400 };
  }
  return out;
}

/** Raw OMML as a paragraph child. fromXmlString wraps the fragment in a nameless root; unwrap it. */
function omml(xml: string): ParagraphChild {
  const root = ImportedXmlComponent.fromXmlString(xml) as unknown as { root: unknown[] };
  return root.root[0] as ParagraphChild;
}

const single = (color: string, size: number, space = 0) => ({ style: BorderStyle.SINGLE, size, color, space });
const none = { style: BorderStyle.NONE, size: 0, color: 'auto' } as const;

const rule = (color: string) => new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color, space: 4 } }, spacing: { after: 160 } });

class Writer {
  mathFallbacks = 0;
  /** Site, user and language logos (SVG with PNG fallback). */
  logos: Record<string, Logo | undefined> = {};
  /** The drawn diagram (asset id) for a Mermaid code block, if any. */
  diagramFor?: (lang: string, code: string) => string | undefined;
  private listInstance = 0;
  private footnotes = new Map<string, number>();

  constructor(
    private images: Record<string, PreparedImage>,
    private look: WordLook,
    private reading: ExportOptions['reading'],
    private tr: Translator,
    /** The document is in Arabic or Hebrew: paragraphs start on the right. */
    private rtl: boolean,
  ) {}

  private get themed(): boolean {
    return this.look.name !== 'classic' && this.look.name !== 'studio';
  }

  /** A size in half-points, scaled with the reading settings. */
  private sz = (halfPoints: number) => Math.round(halfPoints * this.reading.size);

  /** Text width of the page in pixels, for images. */
  private get widthPx(): number {
    const { width, left, right } = this.look.page;
    return Math.round(((width - left - right) / 20) * (96 / 72));
  }

  /** Text in the page's own words: names, dates, titles of parts. */
  private label(text: string, extra: IRunOptions = {}): TextRun {
    return new TextRun({ text, font: this.look.label, ...(HAS_RTL.test(text) ? { rightToLeft: true } : {}), ...extra });
  }

  private paragraph(options: IParagraphOptions): Paragraph {
    return new Paragraph({ ...(this.rtl ? { bidirectional: true } : {}), ...options });
  }

  /** Where lines start: the docx library swaps left and right in right-to-left paragraphs, so name the side of the page. */
  private get start() {
    return this.rtl ? AlignmentType.RIGHT : AlignmentType.LEFT;
  }

  /** A gap in the direction of the page, so it stays between its neighbours in a right-to-left line. */
  private gap(text = '  '): TextRun {
    return new TextRun({ text, ...(this.rtl ? { rightToLeft: true } : {}) });
  }

  /** The line beside a quotation or question, on the side where lines start. */
  private sideLine(color: string, size: number): IParagraphOptions {
    const line = single(color, size, 8);
    return { border: this.rtl ? { right: line } : { left: line } };
  }

  // ---------- page parts ----------

  cover(conv: Conversation): Doc {
    const { look, sz } = this;
    const facts = coverFacts(conv, this.tr);
    const url = conv.url
      ? [
          this.paragraph({
            alignment: look.title.centred ? AlignmentType.CENTER : this.start,
            children: [this.link(conv.url, [new TextRun({ text: conv.url, style: 'Hyperlink', font: look.label, size: sz(17) })])],
          }),
        ]
      : [];
    const title = this.paragraph({ heading: HeadingLevel.TITLE, children: this.prose(conv.title, {}, false) });
    const line = (text: string, extra: IRunOptions = {}, paragraph: IParagraphOptions = {}) =>
      this.paragraph({
        spacing: { after: 60 },
        alignment: this.start,
        ...paragraph,
        children: [this.label(text, { color: look.grey, size: sz(18), ...extra })],
      });
    const mark = (px: number) => this.logo('site', px, false);
    switch (look.name) {
      case 'academic': {
        const centred = { alignment: AlignmentType.CENTER };
        const n = conv.model ? 2 : 1;
        return [
          ...(this.logos.site ? [this.paragraph({ ...centred, spacing: { before: 240, after: 200 }, children: mark(34) })] : []),
          title,
          line(facts.slice(0, n).join('  ·  '), { size: sz(24), smallCaps: true, characterSpacing: 10, color: look.ink }, centred),
          line(facts.slice(n).join('  ·  '), { size: sz(20) }, centred),
          ...url,
        ];
      }
      case 'editorial':
        return [
          this.paragraph({
            border: { top: single(look.ink, 24, 6) },
            tabStops: [this.endTab()],
            spacing: { after: 560 },
            alignment: this.start,
            children: [
              ...mark(15),
              this.label(facts[0], { bold: true, color: look.accent, size: sz(18) }),
              this.label(`\t${facts.at(-1)}`, { color: look.grey, size: sz(16) }),
            ],
          }),
          title,
          line(facts.slice(1, -1).join('  ·  '), { size: sz(18) }),
          ...url,
        ];
      case 'terminal':
        return [
          ...(this.logos.site ? [this.paragraph({ spacing: { after: 120 }, children: mark(40) })] : []),
          title,
          line(facts[0], { bold: true, color: look.accent }, { border: { top: { style: BorderStyle.DASHED, size: 6, color: look.grey, space: 8 } } }),
          line(facts.slice(1).join('  ·  ')),
          ...url,
        ];
      default:
        return [title, line(facts.join('  ·  ')), ...url];
    }
  }

  runningHead(title: string, site: string): Paragraph {
    const { look, sz } = this;
    const max = Math.floor((this.widthPx * 0.72) / (sz(15) * 0.35));
    const short = title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title;
    if (!this.themed) {
      return this.paragraph({
        alignment: this.rtl ? AlignmentType.LEFT : AlignmentType.RIGHT,
        children: [this.label(`${short}  ·  ${site}`, { font: look.font, color: look.faint, size: sz(15) })],
      });
    }
    const size = look.name === 'academic' ? 19 : 16;
    return this.paragraph({
      tabStops: [this.endTab()],
      alignment: this.start,
      border: { bottom: single(look.border, 4, 4) },
      children: [
        this.label(short, { color: look.grey, size: sz(size), italics: look.name === 'academic' && !this.reading.boldEmphasis }),
        new TextRun({ children: ['\t', ...(look.name === 'academic' ? [PageNumber.CURRENT] : [site])], font: look.label, color: look.grey, size: sz(size) }),
      ],
    });
  }

  pageNumber(): Paragraph {
    const { look, sz } = this;
    return new Paragraph({
      alignment: look.name !== 'editorial' ? AlignmentType.CENTER : this.rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [
        new TextRun({
          children: this.themed ? [PageNumber.CURRENT] : [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES],
          font: look.label,
          color: look.name === 'editorial' ? look.ink : look.faint,
          bold: look.name === 'editorial',
          size: sz(look.name === 'academic' ? 19 : 15),
        }),
      ],
    });
  }

  private endTab = () => ({ type: TabStopType.RIGHT, position: this.look.page.width - this.look.page.left - this.look.page.right });

  private link(url: string, children: ParagraphChild[]): ExternalHyperlink {
    return new ExternalHyperlink({ link: url, children });
  }

  /** Prose runs, with bold word anchors when that setting is on. */
  private prose(text: string, style: Style, anchors = this.reading.wordAnchors): TextRun[] {
    const run = (part: string, s: Style) => new TextRun({ text: part, ...this.runStyle(s), ...(HAS_RTL.test(part) ? { rightToLeft: true } : {}) });
    if (style.code) return [run(text, style)];
    return text.split(EMOJI).flatMap((part, i) => {
      if (i % 2)
        return [
          new TextRun({
            text: part,
            ...this.runStyle(style),
            bold: false,
            italics: false,
            font: /[\u2610-\u2612]/.test(part) ? 'Segoe UI Symbol' : 'Segoe UI Emoji',
          }),
        ];
      if (!part) return [];
      return anchors ? wordAnchorRuns(part).map((r) => run(r.text, r.anchor ? { ...style, bold: true } : style)) : [run(part, style)];
    });
  }

  turn(m: Message, conv: Conversation, opts: ExportOptions, question?: number, newPage = false): Doc {
    const { look, sz } = this;
    const user = m.role === 'user';
    const label = speaker(m, conv, this.tr);
    const facts = [
      !user && m.model && m.model !== conv.model ? m.model : undefined,
      opts.includeTimestamps ? formatTime(m.createdAt, this.tr.locale) : undefined,
    ]
      .filter(Boolean)
      .join('  ·  ');
    const color = user ? look.user : look.accent;
    const meta = (extra: IRunOptions, gap = '   ') => (facts ? [this.label(`${gap}${facts}`, { color: look.faint, size: sz(16), bold: false, ...extra })] : []);
    const heading = (children: ParagraphChild[], extra: IParagraphOptions = {}) =>
      this.paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: newPage, ...extra, children });
    const minimal = this.reading.minimal;
    let head: Paragraph;
    if (minimal) head = heading([this.label(`${label}:`, { color: look.ink, bold: true }), ...meta({})]);
    else if (look.name === 'studio') {
      head = heading([this.label(label.toUpperCase(), { size: sz(16), bold: false, characterSpacing: 20, color }), ...meta({ size: sz(15) })]);
    } else if (look.name === 'academic') {
      head = heading(
        [
          ...(question ? [this.label(String(question), { bold: true, size: sz(22) }), this.gap()] : []),
          this.label(label, { smallCaps: true, characterSpacing: 10, size: sz(24), color: look.ink }),
          ...meta({ italics: !this.reading.boldEmphasis, size: sz(18) }, '\t'),
        ],
        { tabStops: [this.endTab()], ...(user && !this.reading.separateTurns ? { border: { top: single(look.border, 4, 7) } } : {}) },
      );
    } else if (look.name === 'editorial') {
      head = heading([...(user ? [] : this.logo('site', 14)), this.label(label, { color, bold: true, size: sz(18) }), ...meta({ size: sz(16) })], {
        ...(user && !this.reading.separateTurns ? { border: { top: single(look.ink, 6, 7) } } : {}),
      });
    } else if (look.name === 'terminal') {
      head = heading([this.label(label, { color, bold: true }), ...meta({ size: sz(17) }, '\t')], {
        tabStops: [this.endTab()],
        border: { bottom: single(user ? color : look.border, 6, 3) },
      });
    } else head = heading([...this.logo(user ? 'user' : 'site', 20), this.label(label, { color }), ...meta({})]);
    const brief = user && this.themed && !minimal && isBrief(m);
    const style: Style =
      brief && look.name === 'editorial'
        ? { size: sz(30), bold: true }
        : brief && look.name === 'academic' && !this.reading.boldEmphasis
          ? { italics: true }
          : {};
    return [...(this.reading.separateTurns ? [rule(look.border)] : []), head, ...m.blocks.flatMap((b) => this.block(b, user, style))];
  }

  /** A small inline logo followed by a space, or nothing when there is none. */
  private logo(key: string, px: number, spaced = true): ParagraphChild[] {
    const l = this.logos[key];
    if (!l) return [];
    return [
      new ImageRun({
        type: 'svg',
        data: l.svg,
        fallback: { type: 'png', data: l.png },
        transformation: { width: px, height: px },
        altText: { name: '', description: '', title: '' },
      }),
      ...(spaced || px < 20 ? [this.gap()] : []),
    ];
  }

  private para(children: ParagraphChild[], extra: IParagraphOptions = {}, style: Style = {}): Paragraph {
    const { look } = this;
    // Academic sets quotations in from both sides; the others draw a line beside them.
    const inset = style.quote && look.name === 'academic';
    const line = style.quote && !inset ? this.sideLine(this.themed ? look.accent : look.border, this.themed ? 12 : 18) : {};
    const left = (style.quote ? (inset ? 440 : 300) : 0) + (style.indent ?? 0);
    return this.paragraph({ ...line, ...(left ? { indent: { left, ...(inset ? { right: 440 } : {}) } } : {}), ...extra, children });
  }

  block(b: Block, user = false, style: Style = {}): Doc {
    const { look, sz, tr } = this;
    switch (b.type) {
      case 'markdown':
        return this.markdown(b.text, style);
      case 'text':
        return b.text
          .trim()
          .split(/\n[ \t]*\n\s*/)
          .map((chunk) => {
            const runs = chunk.split('\n').flatMap((line, i) => [...(i ? [new TextRun({ break: 1 })] : []), ...this.prose(line, style)]);
            const brief = !!style.size;
            if (this.themed || !user) {
              const indent = user && look.name !== 'editorial' && !this.reading.minimal ? { indent: { left: 360, right: 360 } } : {};
              return this.para(runs, {
                ...indent,
                ...this.edge(chunk),
                ...(brief ? { alignment: this.start, spacing: { after: 140, line: 276 } } : {}),
              });
            }
            // Classic: a blue-tinted quote; Studio: a neutral card, as Rune draws a raised surface.
            return this.para(runs, {
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: look.userFill },
              ...this.sideLine(look.userLine, look.name === 'studio' ? 6 : 18),
            });
          });
      case 'code':
        return this.code(b.code, b.language, b.title);
      case 'output':
        return this.code(b.text, '', b.title ?? 'Output');
      case 'image':
        return this.image(b.assetId, b.alt, b.caption, b.width);
      case 'attachment':
        return [
          this.para([
            new TextRun('📎 '),
            new TextRun({ text: b.name, bold: true }),
            new TextRun({
              text: [b.mimeType?.split('/').pop()?.toUpperCase(), formatBytes(b.size)]
                .filter(Boolean)
                .map((s) => `  ·  ${s}`)
                .join(''),
              color: look.grey,
            }),
          ]),
        ];
      case 'reasoning':
        return [
          this.para([this.label(tr.tm(b.title ?? 'Reasoning'), { bold: true, color: look.grey, size: sz(18) })], { spacing: { after: 40 }, keepNext: true }),
          ...this.markdown(b.text, { italics: !this.themed && !this.reading.boldEmphasis, color: look.grey, quote: true }),
        ];
      case 'document':
        return [
          this.para([new TextRun({ text: tr.tm(b.title), bold: true, ...(this.themed ? { size: sz(look.headings[2]) } : {}) })], {
            ...(this.themed ? {} : { shading: { type: ShadingType.CLEAR, color: 'auto', fill: look.fill } }),
            border: { top: this.themed ? single(look.ink, 12, 5) : single(look.border, 4, 2) },
            spacing: { before: 200, after: 80 },
            keepNext: true,
          }),
          ...(b.language ? this.code(b.content, b.language) : this.markdown(documentText(b))),
        ];
      case 'sources':
        return [
          this.para(
            [
              this.label(this.themed ? tr.t('Sources') : tr.t('Sources').toUpperCase(), {
                bold: true,
                color: look.name === 'terminal' ? look.accent : this.themed ? look.ink : look.grey,
                size: sz(this.themed ? 18 : 16),
              }),
            ],
            { spacing: { before: 200, after: 60 }, keepNext: true },
          ),
          ...b.items.map((s, i) =>
            this.para(
              [
                this.label(look.name === 'academic' ? `[${i + 1}]\t` : `${i + 1}.\t`, { size: sz(18) }),
                this.link(s.url, [new TextRun({ text: s.title, style: 'Hyperlink', font: look.label, size: sz(18) })]),
                this.label(`  ${hostname(s.url)}`, { color: look.faint, size: sz(16) }),
              ],
              { spacing: { after: 30 }, indent: { left: 420, hanging: 420 }, alignment: this.start },
            ),
          ),
        ];
      case 'notice':
        return [this.para([new TextRun({ text: tr.tm(b.text), italics: !this.reading.boldEmphasis, color: look.grey, size: sz(18) })])];
    }
  }

  private code(code: string, lang: string, title?: string): Doc {
    const { look, sz, tr } = this;
    const diagram = this.diagramFor?.(lang, code);
    if (diagram && this.images[diagram]) return this.image(diagram, tr.t('Diagram'));
    const { name } = look;
    // Academic: hairlines above and below. Terminal: a thin box. The others: a shaded block.
    const edge = single(name === 'terminal' ? look.grey : look.border, 4, name === 'terminal' ? 6 : 4);
    const box = (first: boolean, last: boolean): IParagraphOptions =>
      name === 'academic'
        ? { border: { ...(first ? { top: edge } : {}), ...(last ? { bottom: edge } : {}) } }
        : name === 'terminal'
          ? { border: { left: edge, right: edge, ...(first ? { top: edge } : {}), ...(last ? { bottom: edge } : {}) }, indent: { left: 130, right: 130 } }
          : { shading: { type: ShadingType.CLEAR, color: 'auto', fill: look.fill } };
    const icon = langIcon(lang, '#3B3F46');
    const label = [icon?.name ?? lang, title && tr.tm(title)].filter(Boolean).join('  ·  ');
    const lines = code.replace(/\n$/, '').split('\n');
    // A short block is not split over two pages.
    const keep = lines.length <= 14;
    return [
      ...(label
        ? [
            new Paragraph({
              children: [
                ...(icon ? this.logo(`lang:${icon.slug}`, 13) : []),
                this.label(label, {
                  font: name === 'studio' ? MONO : look.label,
                  bold: name !== 'academic',
                  color: look.grey,
                  size: sz(name === 'academic' ? 17 : 15),
                }),
              ],
              style: 'Code',
              ...box(true, false),
              spacing: { before: 160 },
              keepNext: true,
            }),
          ]
        : []),
      ...lines.map(
        (line, i) =>
          new Paragraph({
            children: [new TextRun({ text: line || ' ', font: MONO })],
            style: 'Code',
            ...box(!label && i === 0, i === lines.length - 1),
            spacing: { before: !label && i === 0 ? 160 : 0, after: i === lines.length - 1 ? 200 : 0 },
            keepLines: true,
            keepNext: keep && i < lines.length - 1,
          }),
      ),
    ];
  }

  private image(assetId: string, alt?: string, caption?: string, display?: number): Doc {
    const img = this.images[assetId];
    if (!img)
      return [
        this.para([this.label(`[${this.tr.t('Image not available: {name}', { name: alt || this.tr.t('Image') })}]`, { italics: true, color: this.look.grey })]),
      ];
    const height = (this.look.page.height / 20) * (96 / 72) * 0.46;
    const scale = Math.min(1, this.widthPx / img.width, height / img.height, display ? display / img.width : 1);
    return [
      this.para(
        [
          new ImageRun({
            type: img.type,
            data: img.data,
            transformation: { width: Math.round(img.width * scale), height: Math.round(img.height * scale) },
            altText: { name: alt || this.tr.t('Image'), description: alt ?? '', title: alt ?? '' },
          }),
        ],
        { alignment: display && display <= 160 ? this.start : AlignmentType.CENTER },
      ),
      ...(caption ? [this.para([this.label(caption, { color: this.look.grey, size: this.sz(16) })], { alignment: AlignmentType.CENTER })] : []),
    ];
  }

  // ---------- Markdown ----------

  markdown(text: string, style: Style = {}): Doc {
    return this.blocks(nestHeadings(parseMarkdown(text)).children, style, 0);
  }

  private blocks(nodes: RootContent[], style: Style, depth: number, list?: { ordered: boolean; instance: number; level: number }): Doc {
    return nodes.flatMap((n, i) => {
      // Justified pages indent a paragraph that follows another, instead of leaving space between them.
      if (this.look.justify && !list && !style.quote && depth === 0 && n.type === 'paragraph') {
        const indent = nodes[i - 1]?.type === 'paragraph' ? { indent: { firstLine: 280 } } : {};
        return [
          this.para(
            this.inline(n.children, style),
            { ...indent, ...this.edge(plainText(n)), spacing: { after: nodes[i + 1]?.type === 'paragraph' ? 0 : 120 } },
            style,
          ),
        ];
      }
      return this.mdBlock(n, style, depth, list);
    });
  }

  /** Word stretches the line before a line break or a very long word in justified text, so such paragraphs stay ragged. */
  private edge(text: string): IParagraphOptions {
    return this.look.justify && (text.includes('\n') || LONG_WORD.test(text)) ? { alignment: this.start } : {};
  }

  private mdBlock(n: RootContent, style: Style, depth: number, list?: { ordered: boolean; instance: number; level: number }): Doc {
    switch (n.type) {
      case 'paragraph':
        return [this.para(this.inline(n.children, style), { ...(list ? this.listProps(list) : {}), ...this.edge(plainText(n)) }, style)];
      case 'heading':
        return [
          this.paragraph({
            // Messages are Heading 1; an answer's own headings nest below them.
            heading: [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][Math.min(n.depth, 3) - 1],
            children: this.inline(n.children, style),
          }),
        ];
      case 'code':
        return this.code(n.value, n.lang ?? '');
      case 'math': {
        const xml = latexToOmml(n.value, true);
        if (!xml) {
          this.mathFallbacks++;
          return this.code(n.value, 'latex');
        }
        return [new Paragraph({ alignment: AlignmentType.CENTER, children: [omml(xml)] })];
      }
      case 'blockquote':
        return this.blocks(n.children, { ...style, ...(this.look.name === 'academic' ? {} : { color: this.look.grey }), quote: true }, depth);
      case 'list': {
        const instance = ++this.listInstance;
        return n.children.flatMap((item) => {
          const level = list ? list.level + 1 : 0;
          const ctx = { ordered: !!n.ordered, instance, level: Math.min(level, 3) };
          const [first, ...rest] = item.children;
          const out: Doc = [];
          if (first?.type === 'paragraph') {
            const prefix =
              typeof item.checked === 'boolean'
                ? [
                    ...(this.look.name === 'terminal'
                      ? [new TextRun({ text: item.checked ? '[x]' : '[ ]', ...this.runStyle(style) })]
                      : this.prose(item.checked ? '☑' : '☐', style, false)),
                    this.gap(' '),
                  ]
                : [];
            // A checkbox takes the place of the bullet.
            const place = prefix.length ? { indent: { left: 360 * (ctx.level + 1), hanging: 360 }, spacing: { after: 40 } } : this.listProps(ctx);
            out.push(this.para([...prefix, ...this.inline(first.children, style)], { ...place, alignment: this.start }, style));
          } else if (first) out.push(...this.mdBlock(first, style, depth + 1, ctx));
          for (const child of rest) {
            if (child.type === 'list') out.push(...this.mdBlock(child, style, depth + 1, ctx));
            else out.push(...this.mdBlock(child, { ...style, indent: 360 * (ctx.level + 1) }, depth + 1));
          }
          return out;
        });
      }
      case 'table':
        // Word joins a table to whatever follows it; the empty line keeps them apart.
        return [this.table(n, style), new Paragraph({ spacing: { before: 0, after: 0, line: 160 }, children: [] })];
      case 'thematicBreak':
        return [rule(this.look.border)];
      case 'html':
        return [this.para([new TextRun({ text: n.value, ...this.runStyle(style) })])];
      case 'footnoteDefinition':
        return [
          this.para([
            new TextRun({ text: `${this.footnote(n.identifier)} `, superScript: true }),
            ...n.children.flatMap((c) => (c.type === 'paragraph' ? this.inline(c.children, { ...style, color: this.look.grey }) : [])),
          ]),
        ];
      default:
        return [];
    }
  }

  private listProps(list: { ordered: boolean; instance: number; level: number }): IParagraphOptions {
    return { numbering: { reference: list.ordered ? 'numbers' : 'bullets', level: list.level, instance: list.instance }, spacing: { after: 40 } };
  }

  private table(t: MdTable, style: Style): Table {
    const { look } = this;
    const cols = Math.max(1, ...t.children.map((r) => r.children.length));
    const last = t.children.length - 1;
    // Academic: ruled as in a journal. Editorial: a heavy top line and hairlines. Terminal: lines between columns.
    const borders: ITableBordersOptions | undefined = {
      classic: undefined,
      studio: undefined,
      academic: { top: single(look.ink, 8), bottom: single(look.ink, 8), left: none, right: none, insideHorizontal: none, insideVertical: none },
      editorial: {
        top: single(look.ink, 12),
        bottom: single(look.border, 4),
        left: none,
        right: none,
        insideHorizontal: single(look.border, 4),
        insideVertical: none,
      },
      terminal: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: single(look.border, 4) },
    }[look.name];
    // Many columns: smaller text, less space between them, and no column narrower than its longest word.
    const dense = cols > 5;
    const sides = dense ? 50 : 100;
    const total = look.page.width - look.page.left - look.page.right;
    const cells = t.children.map((r) => Array.from({ length: cols }, (_, i) => (r.children[i] ? plainText(r.children[i]) : '')));
    const mono = look.name === 'terminal' && look.font === MONO;
    const share = (size: number) => columnWidths(cells, (total - cols * sides * 2) / (size * 10 * (mono ? 0.6 : 0.52)));
    let small = this.sz(dense ? look.body - 5 : look.body - 2);
    while (small > 13 && share(small).tight) small--;
    const { widths } = share(small);
    const whole = widths?.reduce((a, b) => a + b, 0) ?? 1;
    const twips = widths?.map((w) => Math.round(sides * 2 + ((total - cols * sides * 2) * w) / whole));
    const table = new Table({
      ...(this.rtl ? { visuallyRightToLeft: true } : {}),
      ...(look.name === 'academic' ? { alignment: AlignmentType.CENTER } : {}),
      width: look.name === 'academic' && !twips ? { size: 0, type: WidthType.AUTO } : { size: 100, type: WidthType.PERCENTAGE },
      ...(twips ? { columnWidths: twips, layout: TableLayoutType.FIXED } : {}),
      borders,
      rows: t.children.map(
        (r, ri) =>
          new TableRow({
            tableHeader: ri === 0,
            cantSplit: true,
            children: Array.from({ length: cols }, (_, ci) => {
              const cell = r.children[ci];
              const align = t.align?.[ci] === 'center' ? AlignmentType.CENTER : t.align?.[ci] === 'right' ? AlignmentType.RIGHT : this.start;
              const head = ri === 0;
              return new TableCell({
                shading: head && !this.themed ? { type: ShadingType.CLEAR, color: 'auto', fill: look.fill } : undefined,
                ...(this.themed && head && last > 0 ? { borders: { bottom: single(look.ink, look.name === 'editorial' ? 6 : 4) } } : {}),
                margins: { top: this.themed ? 45 : 60, bottom: this.themed ? 45 : 60, left: sides, right: sides },
                ...(twips ? { width: { size: twips[ci], type: WidthType.DXA } } : {}),
                children: [
                  this.paragraph({
                    alignment: align,
                    spacing: { after: 0, line: 252 },
                    children: cell
                      ? this.inline(cell.children, {
                          ...style,
                          size: small,
                          bold: head || style.bold,
                          ...(head && look.name === 'terminal' ? { color: look.accent } : {}),
                        })
                      : [],
                  }),
                ],
              });
            }),
          }),
      ),
    });
    return table;
  }

  private inline(nodes: PhrasingContent[], style: Style): ParagraphChild[] {
    return nodes.flatMap((n) => this.mdInline(n, style));
  }

  private mdInline(n: PhrasingContent, style: Style): ParagraphChild[] {
    switch (n.type) {
      case 'text':
        return n.value.split('\n').flatMap((line, i) => [...(i ? [new TextRun({ break: 1 })] : []), ...this.prose(line, style)]);
      case 'strong':
        return this.inline(n.children, { ...style, bold: true });
      case 'emphasis':
        // Bold instead of italics when the reader asked for it (italics is harder for many dyslexic readers).
        return this.inline(n.children, this.reading.boldEmphasis ? { ...style, bold: true } : { ...style, italics: !style.italics });
      case 'delete':
        return this.inline(n.children, { ...style, strike: true });
      // @ts-expect-error superscript and subscript come from raw HTML (src/markdown/html.ts)
      case 'superscript':
        return this.inline((n as any).children, { ...style, superScript: true });
      // @ts-expect-error see above
      case 'subscript':
        return this.inline((n as any).children, { ...style, subScript: true });
      case 'inlineCode':
        return [new TextRun({ text: n.value, ...this.runStyle({ ...style, code: true }) })];
      case 'inlineMath': {
        const xml = latexToOmml(n.value, false);
        if (!xml) {
          this.mathFallbacks++;
          return [new TextRun({ text: n.value, ...this.runStyle({ ...style, code: true }) })];
        }
        return [omml(xml)];
      }
      case 'break':
        return [new TextRun({ break: 1 })];
      case 'link':
        return /^(https?:|mailto:)/i.test(n.url)
          ? [this.link(n.url, this.inline(n.children, { ...style, color: this.look.link }))]
          : this.inline(n.children, style);
      case 'image':
        return /^https?:/i.test(n.url)
          ? [
              new ExternalHyperlink({
                link: n.url,
                children: [new TextRun({ text: `[${n.alt ? this.tr.t('Image: {name}', { name: n.alt }) : this.tr.t('Image')}]`, style: 'Hyperlink' })],
              }),
            ]
          : [new TextRun(n.alt ?? '')];
      case 'footnoteReference':
        return [new TextRun({ text: String(this.footnote(n.identifier)), superScript: true })];
      case 'html':
        return /^<br\s*\/?>$/i.test(n.value.trim()) ? [new TextRun({ break: 1 })] : [];
      default:
        return 'children' in n
          ? this.inline((n as any).children, style)
          : 'value' in n
            ? [new TextRun({ text: String((n as any).value), ...this.runStyle(style) })]
            : [];
    }
  }

  private runStyle(s: Style): IRunOptions {
    return {
      bold: s.bold,
      italics: s.italics,
      strike: s.strike,
      superScript: s.superScript,
      subScript: s.subScript,
      color: s.color,
      size: s.size,
      ...(s.code
        ? {
            font: MONO,
            size: Math.round((s.size ?? this.sz(this.look.body)) * 0.86),
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: this.look.inlineFill },
          }
        : {}),
    };
  }

  private footnote(id: string): number {
    if (!this.footnotes.has(id)) this.footnotes.set(id, this.footnotes.size + 1);
    return this.footnotes.get(id)!;
  }
}
