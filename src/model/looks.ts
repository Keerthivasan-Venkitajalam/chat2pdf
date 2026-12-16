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

export type Look = 'classic' | 'studio';

export const LOOKS: Record<Look, string> = { classic: 'Classic', studio: 'Studio' };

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
