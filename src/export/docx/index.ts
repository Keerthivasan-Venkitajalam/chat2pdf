import { studioApplies } from '../../model/looks';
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
  TableRow,
  TextRun,
  WidthType,
  type IParagraphOptions,
  type ParagraphChild,
} from 'docx';
import type { PhrasingContent, RootContent, Table as MdTable } from 'mdast';
import { langIcon, siteIcon, userIcon } from '../../brand';
import { codeLanguages } from '../../engine/diagrams';
import { sniffImage } from '../../engine/images';
import { nestHeadings, parseMarkdown } from '../../markdown/parse';
import { diagramAsset, formatBytes, formatDate, formatTime, hostname } from '../../model/filter';
import { FONTS, TINTS, wordAnchorRuns } from '../../model/reading';
import { SOURCES, type Block, type Conversation, type ExportOptions, type Message } from '../../model/types';
import { latexToOmml } from './omml';

// Word export: native headings (navigation pane), real tables and lists,
// editable equations (OMML), embedded images, clickable links.

const MONO = 'JetBrains Mono';
const CODE_FILL = 'F6F8FA';
const USER_FILL = 'EEF3FA';

/** Colours that change with the high-contrast setting. */
interface Palette {
  grey: string;
  faint: string;
  border: string;
  ink: string;
}
const NORMAL: Palette = { grey: '59636E', faint: '8C959F', border: 'D0D7DE', ink: '1F2328' };
const HIGH_CONTRAST: Palette = { grey: '262626', faint: '3A3A3A', border: '4A4A4A', ink: '000000' };
/** The Studio look: Rune's OpenCode greys (see src/model/looks.ts). */
const STUDIO_PAL: Palette = { grey: '6F6F6F', faint: '8F8F8F', border: 'DBDBDB', ink: '171717' };
const PAGE = { a4: { width: 11906, height: 16838 }, 'us-letter': { width: 12240, height: 15840 } }; // twips
const BODY_WIDTH_PX = 600; // ~6.25 in at 96 dpi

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
}

export interface DocxOptions {
  /** Re-encodes images Word can't embed (WebP, SVG without fallback…) as PNG. */
  convertImage?: (data: Uint8Array, mimeType: string) => Promise<Uint8Array>;
  /** Files of the body font (Inter or the chosen reading font), embedded so the document looks the same on any computer. */
  fontFiles?: FontFiles;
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
  { convertImage, fontFiles, monoFiles, rasterise }: DocxOptions = {},
): Promise<{ bytes: Uint8Array; fallbacks: { math: number; images: number } }> {
  const site = SOURCES[conv.source];
  const images = await prepareImages(conv, convertImage);
  const r = opts.reading;
  const studio = studioApplies(opts);
  const pal = r.highContrast ? HIGH_CONTRAST : studio ? STUDIO_PAL : NORMAL;
  const w = new Writer(images, studio ? STUDIO_PAL.ink : site.accent.slice(1), pal, r, studio);
  if (opts.renderDiagrams) w.diagramFor = (lang, code) => diagramAsset(conv, lang, code)?.id;
  if (rasterise && !r.minimal && !studio) {
    const enc = new TextEncoder();
    const logo = async (svg: string): Promise<Logo | undefined> => {
      try {
        return { svg: enc.encode(svg), png: await rasterise(svg, 96) };
      } catch {
        return undefined;
      }
    };
    w.logos.site = await logo(siteIcon(conv.source, `#${pal.ink}`));
    w.logos.user = await logo(userIcon('#2F6FDF'));
    for (const lang of codeLanguages(conv)) {
      const icon = langIcon(lang, '#3B3F46');
      if (icon && !w.logos[`lang:${icon.slug}`]) w.logos[`lang:${icon.slug}`] = await logo(icon.svg);
    }
  }
  // The body font is embedded (Inter, or the reading font); without the files Word would substitute Calibri.
  const font = r.font === 'inter' ? (fontFiles ? 'Inter' : 'Calibri') : FONTS[r.font].family;
  const sz = (halfPoints: number) => Math.round(halfPoints * r.size);
  const page = PAGE[opts.paper];
  const textWidth = r.shortLines ? Math.round(65 * 0.5 * 11 * r.size * 20 * (1 + r.letterSpacing * 2)) : Infinity;
  const marginX = Math.max(1134, Math.round((page.width - Math.min(textWidth, page.width - 2268)) / 2));

  const children: Doc = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(conv.title)] }),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: [
            site.name,
            conv.model,
            `${conv.messages.length} messages`,
            conv.createdAt && `Started ${formatDate(new Date(conv.createdAt))}`,
            `Exported ${formatDate(new Date())}`,
          ]
            .filter(Boolean)
            .join('  ·  '),
          color: pal.grey,
          size: 18,
        }),
      ],
    }),
  ];
  if (conv.url)
    children.push(
      new Paragraph({ children: [new ExternalHyperlink({ link: conv.url, children: [new TextRun({ text: conv.url, style: 'Hyperlink', size: 17 })] })] }),
    );
  if (!r.separateTurns) children.push(rule(pal.border));

  let questions = 0;
  for (const m of conv.messages) children.push(...w.turn(m, conv, opts, opts.pageBreaks && m.role === 'user' && questions++ > 0));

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
      ...(monoFiles ? [{ name: MONO, data: monoFiles.regular as any, bold: monoFiles.bold as any, italic: monoFiles.italic as any }] : []),
    ],
    creator: 'Chat2PDF',
    title: conv.title,
    description: `${site.name} conversation exported by Chat2PDF`,
    styles: {
      default: {
        document: {
          run: { font, size: sz(22), color: pal.ink, characterSpacing: Math.round(r.letterSpacing * 11 * r.size * 20) },
          // Word's "single" (240) is about 1.2× the font size.
          paragraph: { spacing: { after: Math.round(120 * Math.max(0.8, 1 + (r.lineHeight - 1.45) * 2)), line: Math.round((240 * r.lineHeight) / 1.2) } },
        },
      },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', run: { size: sz(44), bold: true }, paragraph: { spacing: { after: 80 } } },
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { size: sz(24), bold: true },
          paragraph: { spacing: { before: 320, after: 120 }, keepNext: true },
        },
        {
          id: 'Heading2',
          name: 'Heading 2',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { size: sz(28), bold: true },
          paragraph: { spacing: { before: 240, after: 80 }, keepNext: true },
        },
        {
          id: 'Heading3',
          name: 'Heading 3',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { size: sz(25), bold: true },
          paragraph: { spacing: { before: 200, after: 60 }, keepNext: true },
        },
        {
          id: 'Heading4',
          name: 'Heading 4',
          basedOn: 'Normal',
          next: 'Normal',
          run: { size: sz(23), bold: true },
          paragraph: { spacing: { before: 160, after: 40 }, keepNext: true },
        },
        {
          id: 'Code',
          name: 'Code',
          basedOn: 'Normal',
          run: { font: MONO, size: sz(18), characterSpacing: 0 },
          paragraph: { spacing: { before: 0, after: 0, line: 240 } },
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
            text: ['•', '◦', '▪', '•'][level],
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 260 } } },
          })),
        },
        {
          reference: 'numbers',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN, LevelFormat.DECIMAL][level],
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 300 } } },
          })),
        },
      ],
    },
    sections: [
      {
        properties: { page: { size: page, margin: { top: 1300, bottom: 1250, left: marginX, right: marginX } } },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: `${conv.title.slice(0, 90)}  ·  ${site.name}`, color: pal.faint, size: sz(15) })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], color: pal.faint, size: sz(15) })],
              }),
            ],
          }),
        },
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
    private accent: string,
    private pal: Palette,
    private reading: ExportOptions['reading'],
    /** Studio look: names in small monospace capitals, no avatars. */
    private studio = false,
  ) {}

  /** Prose runs, with bold word anchors when that setting is on. */
  private prose(text: string, style: Style): TextRun[] {
    if (!this.reading.wordAnchors || style.code) return [new TextRun({ text, ...runStyle(style) })];
    return wordAnchorRuns(text).map((r) => new TextRun({ text: r.text, ...runStyle(r.anchor ? { ...style, bold: true } : style) }));
  }

  turn(m: Message, conv: Conversation, opts: ExportOptions, newPage = false): Doc {
    const user = m.role === 'user';
    const label = user ? 'You' : SOURCES[conv.source].assistant;
    const meta = [!user && m.model && m.model !== conv.model ? m.model : undefined, opts.includeTimestamps ? formatTime(m.createdAt) : undefined]
      .filter(Boolean)
      .join('  ·  ');
    const color = this.reading.minimal ? this.pal.ink : user ? '2F6FDF' : this.accent;
    const heading = this.studio
      ? new Paragraph({
          heading: HeadingLevel.HEADING_1,
          pageBreakBefore: newPage,
          children: [
            new TextRun({ text: label.toUpperCase(), font: MONO, size: 16, bold: false, characterSpacing: 20, color: user ? this.pal.grey : this.pal.ink }),
            ...(meta ? [new TextRun({ text: `   ${meta}`, font: MONO, color: this.pal.faint, size: 15, bold: false })] : []),
          ],
        })
      : new Paragraph({
          heading: HeadingLevel.HEADING_1,
          pageBreakBefore: newPage,
          children: [
            ...this.logo(user ? 'user' : 'site', 20),
            new TextRun({ text: this.reading.minimal ? `${label}:` : label, color }),
            ...(meta ? [new TextRun({ text: `   ${meta}`, color: this.pal.faint, size: 16, bold: false })] : []),
          ],
        });
    return [...(this.reading.separateTurns ? [rule(this.pal.border)] : []), heading, ...m.blocks.flatMap((b) => this.block(b))];
  }

  /** A small inline logo followed by a space, or nothing when there is none. */
  private logo(key: string, px: number): ParagraphChild[] {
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
      new TextRun({ text: '  ' }),
    ];
  }

  private para(children: ParagraphChild[], extra: IParagraphOptions = {}, style: Style = {}): Paragraph {
    const quote = style.quote ? { border: { left: { style: BorderStyle.SINGLE, size: 18, color: this.pal.border, space: 8 } } } : {};
    const left = (style.quote ? 300 : 0) + (style.indent ?? 0);
    return new Paragraph({ ...quote, ...(left ? { indent: { left } } : {}), ...extra, children });
  }

  block(b: Block): Doc {
    switch (b.type) {
      case 'markdown':
        return this.markdown(b.text);
      case 'text':
        return b.text.split(/\n{2,}/).map((chunk) =>
          this.para(
            chunk.split('\n').flatMap((line, i) => [...(i ? [new TextRun({ break: 1 })] : []), ...this.prose(line, {})]),
            {
              // Studio: a neutral card, as Rune draws a raised surface; classic: a blue-tinted quote.
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: this.studio ? 'F3F3F3' : USER_FILL },
              border: { left: { style: BorderStyle.SINGLE, size: this.studio ? 6 : 18, color: this.studio ? 'DBDBDB' : '2F6FDF', space: 8 } },
            },
          ),
        );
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
              color: this.pal.grey,
            }),
          ]),
        ];
      case 'reasoning':
        return [
          this.para([new TextRun({ text: b.title ?? 'Reasoning', bold: true, color: this.pal.grey, size: 18 })], { spacing: { after: 40 } }),
          ...this.markdown(b.text, { italics: !this.reading.boldEmphasis, color: this.pal.grey, quote: true }),
        ];
      case 'document':
        return [
          this.para([new TextRun({ text: b.title, bold: true })], {
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: CODE_FILL },
            border: { top: { style: BorderStyle.SINGLE, size: 4, color: this.pal.border, space: 2 } },
            spacing: { before: 160, after: 60 },
          }),
          ...(b.language ? this.code(b.content, b.language) : this.markdown(b.content)),
        ];
      case 'sources':
        return [
          this.para([new TextRun({ text: 'SOURCES', bold: true, color: this.pal.grey, size: 16 })], { spacing: { before: 120, after: 40 } }),
          ...b.items.map((s, i) =>
            this.para(
              [
                new TextRun({ text: `${i + 1}. `, size: 18 }),
                new ExternalHyperlink({ link: s.url, children: [new TextRun({ text: s.title, style: 'Hyperlink', size: 18 })] }),
                new TextRun({ text: `  ${hostname(s.url)}`, color: this.pal.faint, size: 16 }),
              ],
              { spacing: { after: 20 } },
            ),
          ),
        ];
      case 'notice':
        return [this.para([new TextRun({ text: b.text, italics: true, color: this.pal.grey, size: 18 })])];
    }
  }

  private code(code: string, lang: string, title?: string): Doc {
    const diagram = this.diagramFor?.(lang, code);
    if (diagram && this.images[diagram]) return this.image(diagram, 'Diagram');
    const shade = { type: ShadingType.CLEAR, color: 'auto', fill: CODE_FILL } as const;
    const icon = langIcon(lang, '#3B3F46');
    const label = [icon?.name ?? lang, title].filter(Boolean).join('  ·  ');
    const lines = code.replace(/\n$/, '').split('\n');
    const labelFont = this.reading.font === 'inter' ? undefined : FONTS[this.reading.font].family;
    return [
      ...(label
        ? [
            this.para(
              [...(icon ? this.logo(`lang:${icon.slug}`, 13) : []), new TextRun({ text: label, bold: true, color: this.pal.grey, size: 15, font: labelFont })],
              { style: 'Code', shading: shade, spacing: { before: 120 } },
            ),
          ]
        : []),
      ...lines.map((line, i) =>
        this.para([new TextRun({ text: line || ' ', font: MONO })], {
          style: 'Code',
          shading: shade,
          spacing: { before: !label && i === 0 ? 120 : 0, after: i === lines.length - 1 ? 160 : 0 },
          keepLines: true,
        }),
      ),
    ];
  }

  private image(assetId: string, alt?: string, caption?: string, display?: number): Doc {
    const img = this.images[assetId];
    if (!img) return [this.para([new TextRun({ text: `[Image not available: ${alt ?? 'image'}]`, italics: true, color: this.pal.grey })])];
    const scale = Math.min(1, BODY_WIDTH_PX / img.width, 520 / img.height, display ? display / img.width : 1);
    return [
      this.para(
        [
          new ImageRun({
            type: img.type,
            data: img.data,
            transformation: { width: Math.round(img.width * scale), height: Math.round(img.height * scale) },
            altText: { name: alt ?? 'image', description: alt ?? '', title: alt ?? '' },
          }),
        ],
        { alignment: display && display <= 160 ? AlignmentType.LEFT : AlignmentType.CENTER },
      ),
      ...(caption ? [this.para([new TextRun({ text: caption, color: this.pal.grey, size: 16 })], { alignment: AlignmentType.CENTER })] : []),
    ];
  }

  // ---------- Markdown ----------

  markdown(text: string, style: Style = {}): Doc {
    return this.blocks(nestHeadings(parseMarkdown(text)).children, style, 0);
  }

  private blocks(nodes: RootContent[], style: Style, depth: number, list?: { ordered: boolean; instance: number; level: number }): Doc {
    return nodes.flatMap((n) => this.mdBlock(n, style, depth, list));
  }

  private mdBlock(n: RootContent, style: Style, depth: number, list?: { ordered: boolean; instance: number; level: number }): Doc {
    switch (n.type) {
      case 'paragraph':
        return [this.para(this.inline(n.children, style), list ? this.listProps(list) : {}, style)];
      case 'heading':
        return [
          new Paragraph({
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
        return this.blocks(n.children, { ...style, color: this.pal.grey, quote: true }, depth);
      case 'list': {
        const instance = ++this.listInstance;
        return n.children.flatMap((item) => {
          const level = list ? list.level + 1 : 0;
          const ctx = { ordered: !!n.ordered, instance, level: Math.min(level, 3) };
          const [first, ...rest] = item.children;
          const out: Doc = [];
          if (first?.type === 'paragraph') {
            const prefix = typeof item.checked === 'boolean' ? [new TextRun({ text: item.checked ? '☑ ' : '☐ ', ...runStyle(style) })] : [];
            out.push(this.para([...prefix, ...this.inline(first.children, style)], this.listProps(ctx), style));
          } else if (first) out.push(...this.mdBlock(first, style, depth + 1, ctx));
          for (const child of rest) {
            if (child.type === 'list') out.push(...this.mdBlock(child, style, depth + 1, ctx));
            else out.push(...this.mdBlock(child, { ...style, indent: 360 * (ctx.level + 1) }, depth + 1));
          }
          return out;
        });
      }
      case 'table':
        return [this.table(n, style)];
      case 'thematicBreak':
        return [rule(this.pal.border)];
      case 'html':
        return [this.para([new TextRun({ text: n.value, ...runStyle(style) })])];
      case 'footnoteDefinition':
        return [
          this.para([
            new TextRun({ text: `${this.footnote(n.identifier)} `, superScript: true }),
            ...n.children.flatMap((c) => (c.type === 'paragraph' ? this.inline(c.children, { ...style, color: this.pal.grey }) : [])),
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
    const cols = Math.max(1, ...t.children.map((r) => r.children.length));
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: t.children.map(
        (r, ri) =>
          new TableRow({
            tableHeader: ri === 0,
            children: Array.from({ length: cols }, (_, ci) => {
              const cell = r.children[ci];
              const align = t.align?.[ci] === 'center' ? AlignmentType.CENTER : t.align?.[ci] === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
              return new TableCell({
                shading: ri === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: CODE_FILL } : undefined,
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    alignment: align,
                    spacing: { after: 0 },
                    children: cell ? this.inline(cell.children, { ...style, bold: ri === 0 || style.bold }) : [],
                  }),
                ],
              });
            }),
          }),
      ),
    });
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
        return [new TextRun({ text: n.value, ...runStyle({ ...style, code: true }) })];
      case 'inlineMath': {
        const xml = latexToOmml(n.value, false);
        if (!xml) {
          this.mathFallbacks++;
          return [new TextRun({ text: n.value, ...runStyle({ ...style, code: true }) })];
        }
        return [omml(xml)];
      }
      case 'break':
        return [new TextRun({ break: 1 })];
      case 'link':
        return /^(https?:|mailto:)/i.test(n.url)
          ? [new ExternalHyperlink({ link: n.url, children: this.inline(n.children, style) })]
          : this.inline(n.children, style);
      case 'image':
        return /^https?:/i.test(n.url)
          ? [new ExternalHyperlink({ link: n.url, children: [new TextRun({ text: `[Image: ${n.alt || 'image'}]`, style: 'Hyperlink' })] })]
          : [new TextRun(n.alt ?? '')];
      case 'footnoteReference':
        return [new TextRun({ text: String(this.footnote(n.identifier)), superScript: true })];
      case 'html':
        return /^<br\s*\/?>$/i.test(n.value.trim()) ? [new TextRun({ break: 1 })] : [];
      default:
        return 'children' in n
          ? this.inline((n as any).children, style)
          : 'value' in n
            ? [new TextRun({ text: String((n as any).value), ...runStyle(style) })]
            : [];
    }
  }

  private footnote(id: string): number {
    if (!this.footnotes.has(id)) this.footnotes.set(id, this.footnotes.size + 1);
    return this.footnotes.get(id)!;
  }
}

function runStyle(s: Style) {
  return {
    bold: s.bold,
    italics: s.italics,
    strike: s.strike,
    superScript: s.superScript,
    subScript: s.subScript,
    color: s.color,
    ...(s.code ? { font: MONO, size: 19, shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EFF1F3' } } : {}),
  };
}
