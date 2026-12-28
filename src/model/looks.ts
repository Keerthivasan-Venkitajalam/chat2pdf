// The "Studio" look for exported documents: the design language of Anomaly's Rune toolkit and
// its OpenCode theme (themes/opencode/assets/theme.json in github.com/anomalyco/rune, read
// December 2026), adapted for reading and print:
//
//  - Rune's neutral greys, interactive blue and syntax colours, and its small radii;
//  - names, times and labels in small monospace capitals, as OpenCode shows them;
//  - body text stays proportional (Inter, as in Rune, or the reading-comfort font), because
//    readers read proportional text faster than monospace;
//  - Rune pairs Inter with IBM Plex Mono; Chat2PDF uses the JetBrains Mono it already bundles.
//
// High contrast and the minimal design override it, so reading-comfort settings always win.

// The Academic, Editorial and Terminal looks further down are Chat2PDF's own. Each is a page of
// its own (type, margins, headings, tables, code), described here once and drawn by the PDF, Word
// and web page writers. They work together with the reading settings: see themeFor().

import type { ReadingOptions } from './reading';

export type Look = 'classic' | 'studio' | 'academic' | 'editorial' | 'terminal';

export const LOOKS: Record<Look, { label: string; description: string }> = {
  classic: { label: 'Classic', description: 'Clean and friendly: Inter, with the colours of the assistant.' },
  studio: { label: 'Studio', description: 'Neutral greys, small monospace labels and calm syntax colours.' },
  academic: { label: 'Academic', description: 'Like a journal article: a centred title, numbered questions, justified serif text and ruled tables.' },
  editorial: { label: 'Editorial', description: 'Like a magazine interview: large questions, names in the margin and one accent colour.' },
  terminal: { label: 'Terminal', description: 'One monospace font, titled frames and terminal colours. Try it dark.' },
};

export const isLook = (v: unknown): v is Look => typeof v === 'string' && Object.hasOwn(LOOKS, v);

export interface StudioPalette {
  page: string;
  ink: string;
  muted: string;
  faint: string;
  border: string;
  raised: string;
  inset: string;
  accent: string;
  link: string;
}

export const STUDIO: Record<'light' | 'dark', StudioPalette> = {
  // text-strong, text-base, text-weak, border-weak-base, surface-raised-base, surface-inset-base,
  // icon-interactive-base, markdown-link; the page is background-stronger.
  light: {
    page: '#fcfcfc',
    ink: '#171717',
    muted: '#6f6f6f',
    faint: '#8f8f8f',
    border: '#dbdbdb',
    raised: '#f3f3f3',
    inset: '#ebebeb',
    accent: '#054dfd',
    link: '#0040df',
  },
  dark: {
    page: '#121212',
    ink: '#ededed',
    muted: '#a0a0a0',
    faint: '#707070',
    border: '#282828',
    raised: '#1b1b1b',
    inset: '#202020',
    accent: '#5b8bff',
    link: '#c0d4fb',
  },
};

/** Rune's syntax colours (syntax-* tokens), as TextMate scopes. */
export const STUDIO_SYNTAX: Record<'light' | 'dark', string[][]> = {
  light: [
    ['comment', '#5c5c5c', 'italic'],
    ['string, string.quoted, punctuation.definition.string', '#198b43'],
    ['constant.numeric, constant.language, constant.character, constant.other', '#007b80'],
    ['keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier', '#c83d8b'],
    ['entity.name.function, support.function, meta.function-call', '#5230c2'],
    ['entity.name.class, entity.name.type, support.class, support.type', '#5230c2'],
    ['variable.other.property, support.variable.property, entity.other.attribute-name', '#d16427'],
    ['entity.name.tag, meta.tag', '#c83d8b'],
    ['punctuation, keyword.operator', '#6f6f6f'],
    ['markup.heading', '#171717', 'bold'],
  ],
  dark: [
    ['comment', '#aeaeae', 'italic'],
    ['string, string.quoted, punctuation.definition.string', '#96e3a6'],
    ['constant.numeric, constant.language, constant.character, constant.other', '#93e9f6'],
    ['keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier', '#f799c6'],
    ['entity.name.function, support.function, meta.function-call', '#9e99f7'],
    ['entity.name.class, entity.name.type, support.class, support.type', '#9e99f7'],
    ['variable.other.property, support.variable.property, entity.other.attribute-name', '#ffc1a4'],
    ['entity.name.tag, meta.tag', '#f799c6'],
    ['punctuation, keyword.operator', '#a0a0a0'],
    ['markup.heading', '#ededed', 'bold'],
  ],
};

/** Whether the Studio look applies: reading-comfort's high contrast and minimal design take precedence. */
export function studioApplies(opts: { look?: Look; reading: { highContrast: boolean; minimal: boolean } }): boolean {
  return opts.look === 'studio' && !opts.reading.highContrast && !opts.reading.minimal;
}

// ---------- Academic, Editorial and Terminal ----------

export type ThemedLook = 'academic' | 'editorial' | 'terminal';

/** `accent` marks the assistant and the page's own details; `user` marks the reader's questions. */
export interface ThemePalette extends StudioPalette {
  user: string;
}

export interface FontFiles {
  regular: string;
  bold?: string;
  italic?: string;
  boldItalic?: string;
}

interface ThemeSpec {
  palette: Record<'light' | 'dark', ThemePalette>;
  syntax: Record<'light' | 'dark', string[][]>;
  fonts: {
    text: string;
    /** Titles, large questions and headings. */
    display: string;
    /** Names, times and other small labels. */
    label: string;
    math: string;
  };
  /** Files of the text font, embedded in Word files. */
  files: FontFiles;
  /** Files of the display font, when it is another one. */
  displayFiles?: FontFiles;
  /** Body size at 100%, in points, and the height of its capitals in em. */
  basePt: number;
  cap: number;
  /** Baseline-to-baseline distance that suits the font, used unless the reader chose another. */
  lineHeight: number;
  /** Both edges straight, with hyphenation (never together with wider letter or word spacing). */
  justify: boolean;
  /** Fonts for other scripts should have serifs too. */
  serif: boolean;
}

/** Syntax colours in the scopes the Studio look uses, from one colour (and style) per kind. */
function syntax(
  c: Record<'comment' | 'string' | 'constant' | 'keyword' | 'function' | 'type' | 'property' | 'tag' | 'punctuation' | 'heading', string>,
): string[][] {
  const rule = (scope: string, value: string) => [scope, ...value.split(' ')];
  return [
    rule('comment', c.comment),
    rule('string, string.quoted, punctuation.definition.string', c.string),
    rule('constant.numeric, constant.language, constant.character, constant.other', c.constant),
    rule('keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier', c.keyword),
    rule('entity.name.function, support.function, meta.function-call', c.function),
    rule('entity.name.class, entity.name.type, support.class, support.type', c.type),
    rule('variable.other.property, support.variable.property, entity.other.attribute-name', c.property),
    rule('entity.name.tag, meta.tag', c.tag),
    rule('punctuation, keyword.operator', c.punctuation),
    rule('markup.heading', c.heading),
  ];
}

export const THEMES: Record<ThemedLook, ThemeSpec> = {
  academic: {
    // Ink on white paper, with one navy for links and numbers, as a journal prints them.
    palette: {
      light: {
        page: '#ffffff',
        ink: '#17181a',
        muted: '#4c5157',
        faint: '#676c73',
        border: '#b9bdc3',
        raised: '#f5f5f3',
        inset: '#ecece9',
        accent: '#1d3a66',
        user: '#17181a',
        link: '#1d3a66',
      },
      dark: {
        page: '#15171b',
        ink: '#e9e6de',
        muted: '#b0ada5',
        faint: '#8f8d87',
        border: '#4a4c51',
        raised: '#1e2126',
        inset: '#272a30',
        accent: '#a9c3ee',
        user: '#e9e6de',
        link: '#a9c3ee',
      },
    },
    syntax: {
      light: syntax({
        comment: '#5f6670 italic',
        string: '#7a3320',
        constant: '#7a3320',
        keyword: '#17181a bold',
        function: '#1d3a66',
        type: '#1d3a66',
        property: '#17181a',
        tag: '#1d3a66',
        punctuation: '#4c5157',
        heading: '#17181a bold',
      }),
      dark: syntax({
        comment: '#9a978f italic',
        string: '#e0b18f',
        constant: '#e0b18f',
        keyword: '#e9e6de bold',
        function: '#a9c3ee',
        type: '#a9c3ee',
        property: '#e9e6de',
        tag: '#a9c3ee',
        punctuation: '#b0ada5',
        heading: '#e9e6de bold',
      }),
    },
    fonts: { text: 'Libertinus Serif', display: 'Libertinus Serif', label: 'Libertinus Serif', math: 'Libertinus Math' },
    files: {
      regular: 'LibertinusSerif-Regular.otf',
      bold: 'LibertinusSerif-Bold.otf',
      italic: 'LibertinusSerif-Italic.otf',
      boldItalic: 'LibertinusSerif-BoldItalic.otf',
    },
    basePt: 11,
    cap: 0.658,
    lineHeight: 1.36,
    justify: true,
    serif: true,
  },
  editorial: {
    // Black, warm greys and one vermilion.
    palette: {
      light: {
        page: '#ffffff',
        ink: '#1a1715',
        muted: '#5d5650',
        faint: '#756d66',
        border: '#d9d3cc',
        raised: '#f7f4f0',
        inset: '#eee9e3',
        accent: '#bf3115',
        user: '#1a1715',
        link: '#a32a12',
      },
      dark: {
        page: '#171412',
        ink: '#f0eae2',
        muted: '#b8aea4',
        faint: '#968c83',
        border: '#423b35',
        raised: '#211d1a',
        inset: '#2c2723',
        accent: '#ff8d70',
        user: '#f0eae2',
        link: '#ffa68e',
      },
    },
    syntax: {
      light: syntax({
        comment: '#746b63 italic',
        string: '#2c6350',
        constant: '#8a5200',
        keyword: '#bf3115',
        function: '#274b7a',
        type: '#274b7a',
        property: '#1a1715',
        tag: '#bf3115',
        punctuation: '#5d5650',
        heading: '#1a1715 bold',
      }),
      dark: syntax({
        comment: '#a0958b italic',
        string: '#94cbb3',
        constant: '#e9b872',
        keyword: '#ff8d70',
        function: '#a5c4ec',
        type: '#a5c4ec',
        property: '#f0eae2',
        tag: '#ff8d70',
        punctuation: '#b8aea4',
        heading: '#f0eae2 bold',
      }),
    },
    fonts: { text: 'Source Serif 4', display: 'Source Serif 4 Display', label: 'Inter', math: 'Libertinus Math' },
    files: {
      regular: 'SourceSerif4-Regular.ttf',
      bold: 'SourceSerif4-Bold.ttf',
      italic: 'SourceSerif4-Italic.ttf',
      boldItalic: 'SourceSerif4-BoldItalic.ttf',
    },
    displayFiles: { regular: 'SourceSerif4Display-Semibold.otf', italic: 'SourceSerif4Display-Italic.otf' },
    basePt: 10.6,
    cap: 0.67,
    lineHeight: 1.45,
    justify: false,
    serif: true,
  },
  terminal: {
    palette: {
      light: {
        page: '#ffffff',
        ink: '#1b201d',
        muted: '#56605a',
        faint: '#6b756f',
        border: '#c3cbc6',
        raised: '#f3f6f4',
        inset: '#e6ebe8',
        accent: '#0b6e3c',
        user: '#8a4b00',
        link: '#1a56b0',
      },
      dark: {
        page: '#0c100e',
        ink: '#d6dfd9',
        muted: '#97a39c',
        faint: '#7d8982',
        border: '#34403a',
        raised: '#141a17',
        inset: '#1e2622',
        accent: '#63e6a0',
        user: '#f5bd6a',
        link: '#82c7ff',
      },
    },
    syntax: {
      light: syntax({
        comment: '#5f6963 italic',
        string: '#0b6e3c',
        constant: '#8a4b00',
        keyword: '#8b2fa0',
        function: '#1a56b0',
        type: '#0a6a78',
        property: '#1b201d',
        tag: '#8b2fa0',
        punctuation: '#56605a',
        heading: '#0b6e3c bold',
      }),
      dark: syntax({
        comment: '#8a968f italic',
        string: '#63e6a0',
        constant: '#f5bd6a',
        keyword: '#dd9cf0',
        function: '#82c7ff',
        type: '#7fdce6',
        property: '#d6dfd9',
        tag: '#dd9cf0',
        punctuation: '#97a39c',
        heading: '#63e6a0 bold',
      }),
    },
    fonts: { text: 'JetBrains Mono', display: 'JetBrains Mono', label: 'JetBrains Mono', math: 'New Computer Modern Math' },
    files: { regular: 'JetBrainsMono-Regular.ttf', bold: 'JetBrainsMono-Bold.ttf', italic: 'JetBrainsMono-Italic.ttf' },
    basePt: 9.2,
    cap: 0.73,
    lineHeight: 1.5,
    justify: false,
    serif: false,
  },
};

/** Black on white (or the reverse) for the high-contrast setting, whatever the look. */
const HIGH_CONTRAST: Record<'light' | 'dark', ThemePalette> = {
  light: {
    page: '#ffffff',
    ink: '#000000',
    muted: '#262626',
    faint: '#3a3a3a',
    border: '#4a4a4a',
    raised: '#ebebeb',
    inset: '#dedede',
    accent: '#000000',
    user: '#000000',
    link: '#0033cc',
  },
  dark: {
    page: '#000000',
    ink: '#ffffff',
    muted: '#e0e0e0',
    faint: '#cfcfcf',
    border: '#9a9a9a',
    raised: '#1c1c1c',
    inset: '#2a2a2a',
    accent: '#ffffff',
    user: '#ffffff',
    link: '#9cc3ff',
  },
};

/** A look together with the reading settings, ready to draw. */
export interface Theme extends Omit<ThemeSpec, 'palette' | 'syntax'> {
  look: ThemedLook;
  palette: ThemePalette;
  /** Absent when the reading settings ask for code without colours. */
  syntax?: string[][];
  /** The look's own fonts are used; false when the reader chose a reading font. */
  ownFonts: boolean;
}

/**
 * The Academic, Editorial or Terminal look as the reading settings leave it, or undefined for the
 * other looks. The page and its layout stay; whatever the reader chose for comfort wins over the
 * look: a reading font replaces its fonts, high contrast its colours, the minimal design its
 * colours and decoration, and wider spacing its justified lines. "Inter", the font the standard
 * settings name, stands for "no particular font" here, so these looks keep their own.
 */
export function themeFor(opts: { look?: Look; theme: 'light' | 'dark'; reading: ReadingOptions }): Theme | undefined {
  const { look, reading: r } = opts;
  if (look !== 'academic' && look !== 'editorial' && look !== 'terminal') return undefined;
  const spec = THEMES[look];
  const base = (r.highContrast ? HIGH_CONTRAST : spec.palette)[opts.theme];
  return {
    ...spec,
    look,
    palette: r.minimal ? { ...base, accent: base.ink, user: base.ink } : base,
    syntax: r.minimal || r.highContrast ? undefined : spec.syntax[opts.theme],
    ownFonts: r.font === 'inter',
    justify: spec.justify && r.font === 'inter' && r.letterSpacing === 0 && r.wordSpacing === 100 && !r.boldEmphasis && !r.shortLines,
  };
}
