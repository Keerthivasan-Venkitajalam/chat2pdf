import { type Theme, themeFor } from './looks';
import { AVG_CHAR_EM, measurePt, type ReadingFont, type ReadingOptions } from './reading';
import type { ExportOptions, Paper } from './types';

// The page of a PDF or Word file: its size, its margins and the size of its text. All in points.

/** The phone page is 90 × 180 mm: at the width of a phone's screen, its text is as large as on a web page. */
export const PAPERS: Record<Paper, { width: number; height: number }> = {
  a4: { width: 595.28, height: 841.89 },
  'us-letter': { width: 612, height: 792 },
  phone: { width: 255.12, height: 510.24 },
};

/** Body size in points at 100% for each reading font (OpenDyslexic's letters run large). */
const BASE_PT: Record<ReadingFont, number> = { inter: 10.2, libertinus: 11, lexend: 10.2, atkinson: 10.6, opendyslexic: 9.6 };
/** Height of the capitals in em: the part of a line that is letters, whatever fonts are mixed in it. */
const CAP: Record<ReadingFont, number> = { inter: 0.727, libertinus: 0.658, lexend: 0.7, atkinson: 0.668, opendyslexic: 0.698 };

export interface PageLayout {
  width: number;
  height: number;
  /** Margin on the side where lines start (left, or right for Arabic and Hebrew) and where they end. */
  start: number;
  end: number;
  top: number;
  bottom: number;
  /** Width of the column of names beside the text (Editorial), inside the start margin; 0 when there is none. */
  aside: number;
  /** Body text size. */
  size: number;
  cap: number;
  lineHeight: number;
  /** Size of code in a sentence and of code blocks, as a share of the text size. */
  codeInline: number;
  codeBlock: number;
  /** Average width of a character of running text, in em. */
  charWidth: number;
}

/** Code next to each font: its small letters come out about as tall as the text's. */
const CODE: Record<ReadingFont, { inline: number; block: number }> = {
  inter: { inline: 0.88, block: 0.8 },
  libertinus: { inline: 0.8, block: 0.75 },
  lexend: { inline: 0.88, block: 0.8 },
  atkinson: { inline: 0.86, block: 0.8 },
  opendyslexic: { inline: 0.92, block: 0.86 },
};
const LOOK_CODE: Record<Theme['look'], { inline: number; block: number }> = {
  academic: { inline: 0.79, block: 0.74 },
  editorial: { inline: 0.85, block: 0.78 },
  terminal: { inline: 1, block: 0.94 },
};

/** The standard line height: the look's own fits its font better. */
const STANDARD_LINE_HEIGHT = 1.45;

export function pageLayout(opts: Pick<ExportOptions, 'look' | 'theme' | 'paper' | 'reading'>): PageLayout {
  const r: ReadingOptions = opts.reading;
  const theme = themeFor(opts);
  const { width, height } = PAPERS[opts.paper];
  const phone = opts.paper === 'phone';
  const own = theme?.ownFonts ? theme : undefined;
  const size = (own?.basePt ?? BASE_PT[r.font]) * r.size;
  const charWidth = own ? (own.look === 'terminal' ? 0.6 : 0.45) : AVG_CHAR_EM[r.font];
  const side = margins(theme, phone, r.size);
  const free = width - side.start - side.end;
  const measure = measurePt(r, size, free, charWidth);
  const spare = measure === null ? 0 : free - measure;
  // Shorter lines: the text stays centred, or keeps its place beside the names.
  const start = side.aside ? side.start : side.start + spare / 2;
  const code = own ? LOOK_CODE[own.look] : CODE[r.font];
  return {
    width,
    height,
    start,
    end: width - start - (free - spare),
    top: phone ? 34 : theme?.look === 'editorial' ? 62 : 65.2,
    bottom: phone ? 34 : 62.36,
    aside: side.aside,
    size,
    cap: own?.cap ?? CAP[r.font],
    lineHeight: own && r.lineHeight === STANDARD_LINE_HEIGHT ? own.lineHeight : r.lineHeight,
    codeInline: code.inline,
    codeBlock: code.block,
    charWidth,
  };
}

function margins(theme: Theme | undefined, phone: boolean, scale: number): { start: number; end: number; aside: number } {
  if (phone) return { start: 17, end: 17, aside: 0 };
  switch (theme?.look) {
    case 'academic':
      return { start: 90, end: 90, aside: 0 };
    case 'editorial':
      // Large text needs the whole page, so the names move above it.
      return scale > 1.3 ? { start: 62, end: 62, aside: 0 } : { start: 158, end: 52, aside: 92 };
    case 'terminal':
      return { start: 58, end: 58, aside: 0 };
    default:
      return { start: 56.69, end: 56.69, aside: 0 }; // 2 cm
  }
}
