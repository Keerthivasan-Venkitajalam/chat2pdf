// Reading-comfort settings for neurodivergent and low-vision readers.
//
// Presets follow published guidance rather than guesswork:
//  - British Dyslexia Association, Dyslexia Style Guide (2023): plain
//    sans-serif type at 12–14 pt, letter spacing ~35% of average letter width,
//    word spacing at least 3.5× letter spacing, line spacing 1.5, cream or soft
//    pastel backgrounds instead of white, bold (not italics or underline) for
//    emphasis, left-aligned text, lines of 60–70 characters.
//  - WCAG 2.2 SC 1.4.8 (Visual Presentation) and 1.4.12 (Text Spacing): line
//    height ≥ 1.5, paragraph spacing ≥ 2× font size, letter spacing ≥ 0.12 em,
//    word spacing ≥ 0.16 em, lines ≤ 80 characters, selectable colours.
//  - W3C Making Content Usable for People with Cognitive and Learning
//    Disabilities (COGA): clear structure, fewer distractions, consistent layout.
// Every setting can be changed individually; presets are starting points.

export type Profile = 'standard' | 'dyslexia' | 'adhd' | 'low-vision' | 'visual-stress' | 'calm' | 'custom';
export type ReadingFont = 'inter' | 'libertinus' | 'lexend' | 'atkinson' | 'opendyslexic';
export type Tint = 'none' | 'cream' | 'blue' | 'mint' | 'peach' | 'lilac' | 'grey';

export interface ReadingOptions {
  profile: Profile;
  font: ReadingFont;
  /** Text size multiplier (1 ≈ 10.5 pt body text). */
  size: number;
  /** Baseline-to-baseline line height, as a multiple of the font size. */
  lineHeight: number;
  /** Extra space between letters, in em. */
  letterSpacing: number;
  /** Space between words, % of the font's normal space. */
  wordSpacing: number;
  /** Page background colour (light theme). */
  tint: Tint;
  /** Show emphasis in bold instead of italics. */
  boldEmphasis: boolean;
  /** Limit lines to about 65 characters. */
  shortLines: boolean;
  /** Black text, darker lines, underlined links. */
  highContrast: boolean;
  /** Bold the first part of each word in prose. Some readers find it helps them keep their place; studies have not shown a general speed benefit. */
  wordAnchors: boolean;
  /** Fewer colours and decorations: plain role labels, no syntax colouring. */
  minimal: boolean;
  /** Extra space and a divider between messages. */
  separateTurns: boolean;
}

const STANDARD: ReadingOptions = {
  profile: 'standard',
  font: 'inter',
  size: 1,
  lineHeight: 1.45,
  letterSpacing: 0,
  wordSpacing: 100,
  tint: 'none',
  boldEmphasis: false,
  shortLines: false,
  highContrast: false,
  wordAnchors: false,
  minimal: false,
  separateTurns: false,
};

export const PROFILES: Record<Exclude<Profile, 'custom'>, { label: string; description: string; options: ReadingOptions }> = {
  standard: { label: 'Standard', description: 'The default layout.', options: STANDARD },
  dyslexia: {
    label: 'Dyslexia-friendly',
    description: 'Lexend at a larger size, wider letter and word spacing, 1.6 line spacing, cream page, bold instead of italics, shorter lines.',
    options: {
      ...STANDARD,
      profile: 'dyslexia',
      font: 'lexend',
      size: 1.15,
      lineHeight: 1.6,
      letterSpacing: 0.04,
      wordSpacing: 135,
      tint: 'cream',
      boldEmphasis: true,
      shortLines: true,
      separateTurns: true,
    },
  },
  adhd: {
    label: 'ADHD focus',
    description: 'Fewer distractions, clear breaks between messages, shorter lines and bold word starts to help keep your place.',
    options: {
      ...STANDARD,
      profile: 'adhd',
      size: 1.08,
      lineHeight: 1.55,
      wordSpacing: 110,
      shortLines: true,
      wordAnchors: true,
      minimal: true,
      separateTurns: true,
    },
  },
  'low-vision': {
    label: 'Low vision',
    description: 'Atkinson Hyperlegible at 150%, high contrast, underlined links, bold instead of italics.',
    options: {
      ...STANDARD,
      profile: 'low-vision',
      font: 'atkinson',
      size: 1.5,
      lineHeight: 1.5,
      letterSpacing: 0.02,
      wordSpacing: 115,
      boldEmphasis: true,
      highContrast: true,
      separateTurns: true,
    },
  },
  'visual-stress': {
    label: 'Visual stress',
    description: 'Soft blue page, softer contrast, extra line and letter spacing. Try other tints too: the best colour varies by person.',
    options: {
      ...STANDARD,
      profile: 'visual-stress',
      font: 'atkinson',
      size: 1.1,
      lineHeight: 1.65,
      letterSpacing: 0.03,
      wordSpacing: 120,
      tint: 'blue',
      boldEmphasis: true,
      shortLines: true,
    },
  },
  calm: {
    label: 'Calm & minimal',
    description: 'Predictable, low-stimulation layout: muted colours, no syntax colouring, plain labels, clear separation.',
    options: { ...STANDARD, profile: 'calm', size: 1.05, lineHeight: 1.55, tint: 'grey', minimal: true, separateTurns: true },
  },
};

export const DEFAULT_READING: ReadingOptions = STANDARD;

export const FONTS: Record<ReadingFont, { label: string; family: string; files: { regular: string; bold?: string; italic?: string; boldItalic?: string } }> = {
  inter: {
    label: 'Inter (sans)',
    family: 'Inter',
    files: { regular: 'Inter-Regular.ttf', bold: 'Inter-Bold.ttf', italic: 'Inter-Italic.ttf', boldItalic: 'Inter-BoldItalic.ttf' },
  },
  libertinus: {
    label: 'Libertinus (serif)',
    family: 'Libertinus Serif',
    files: {
      regular: 'LibertinusSerif-Regular.otf',
      bold: 'LibertinusSerif-Bold.otf',
      italic: 'LibertinusSerif-Italic.otf',
      boldItalic: 'LibertinusSerif-BoldItalic.otf',
    },
  },
  lexend: { label: 'Lexend', family: 'Lexend', files: { regular: 'Lexend-Regular.ttf', bold: 'Lexend-Bold.ttf' } },
  atkinson: {
    label: 'Atkinson Hyperlegible',
    family: 'Atkinson Hyperlegible',
    files: {
      regular: 'AtkinsonHyperlegible-Regular.ttf',
      bold: 'AtkinsonHyperlegible-Bold.ttf',
      italic: 'AtkinsonHyperlegible-Italic.ttf',
      boldItalic: 'AtkinsonHyperlegible-BoldItalic.ttf',
    },
  },
  opendyslexic: {
    label: 'OpenDyslexic',
    family: 'OpenDyslexic',
    files: {
      regular: 'OpenDyslexic-Regular.otf',
      bold: 'OpenDyslexic-Bold.otf',
      italic: 'OpenDyslexic-Italic.otf',
      boldItalic: 'OpenDyslexic-Bold-Italic.otf',
    },
  },
};

export const TINTS: Record<Tint, { label: string; hex: string }> = {
  none: { label: 'White', hex: '#ffffff' },
  cream: { label: 'Cream', hex: '#fbf5e6' },
  blue: { label: 'Soft blue', hex: '#e7f0fa' },
  mint: { label: 'Mint', hex: '#e8f5ec' },
  peach: { label: 'Peach', hex: '#fdeee4' },
  lilac: { label: 'Lilac', hex: '#f1ecf8' },
  grey: { label: 'Soft grey', hex: '#f3f3f1' },
};

/** Keeps stored or user-entered values within safe ranges. */
export function normaliseReading(r: Partial<ReadingOptions> | undefined): ReadingOptions {
  const o = { ...STANDARD, ...(r ?? {}) };
  const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    ...o,
    font: o.font in FONTS ? o.font : 'inter',
    tint: o.tint in TINTS ? o.tint : 'none',
    size: clamp(o.size, 0.8, 2, 1),
    lineHeight: clamp(o.lineHeight, 1.2, 2.4, 1.45),
    letterSpacing: clamp(o.letterSpacing, 0, 0.15, 0),
    wordSpacing: clamp(o.wordSpacing, 80, 200, 100),
  };
}

/**
 * Splits prose into runs, marking the first part of each word for bold
 * "word anchors". Only words in scripts written with spaces are anchored.
 */
export function wordAnchorRuns(text: string): Array<{ text: string; anchor: boolean }> {
  const out: Array<{ text: string; anchor: boolean }> = [];
  const push = (t: string, anchor: boolean) => {
    if (!t) return;
    const last = out.at(-1);
    if (last && last.anchor === anchor) last.text += t;
    else out.push({ text: t, anchor });
  };
  const re = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}][\p{L}\p{M}'’]*/gu;
  let i = 0;
  for (const m of text.matchAll(re)) {
    push(text.slice(i, m.index), false);
    const chars = [...m[0]];
    const n = chars.length <= 3 ? 1 : Math.ceil(chars.length * 0.45);
    push(chars.slice(0, n).join(''), true);
    push(chars.slice(n).join(''), false);
    i = m.index! + m[0].length;
  }
  push(text.slice(i), false);
  return out;
}

/** Average width of a character in running text, in em. */
export const AVG_CHAR_EM: Record<ReadingFont, number> = { inter: 0.5, libertinus: 0.45, lexend: 0.5, atkinson: 0.5, opendyslexic: 0.62 };

/** Text-block width that keeps lines near 65 characters, in points (null = the whole width there is). */
export function measurePt(r: ReadingOptions, bodyPt: number, availablePt: number, avgCharEm = AVG_CHAR_EM[r.font]): number | null {
  if (!r.shortLines) return null;
  const width = 65 * avgCharEm * bodyPt * (1 + r.letterSpacing * 2) * ((r.wordSpacing / 100) * 0.15 + 0.85);
  return Math.min(availablePt, Math.max(260, width));
}
