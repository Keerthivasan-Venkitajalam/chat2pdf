import { STUDIO, studioApplies, type ThemedLook, themeFor } from '../../model/looks';
import { pageLayout } from '../../model/page';
import { FONTS } from '../../model/reading';
import type { ExportOptions, Source } from '../../model/types';
import { SOURCES } from '../../model/types';

// What each look means in Word: colours without "#", font names, and sizes in half-points at 100%.
// Word files are always light, since people print and edit them.

export const MONO = 'JetBrains Mono';

export interface WordLook {
  name: 'classic' | 'studio' | ThemedLook;
  ink: string;
  grey: string;
  faint: string;
  border: string;
  link: string;
  /** Behind code, table headers and document titles. */
  fill: string;
  /** Behind inline code. */
  inlineFill: string;
  /** Behind the reader's questions, and the line beside them (Classic and Studio). */
  userFill: string;
  userLine: string;
  /** Names of the assistant and of the reader. */
  accent: string;
  user: string;
  font: string;
  /** Names, times and other small labels. */
  label: string;
  /** The body text, in half-points; the other sizes follow it. */
  body: number;
  title: { size: number; bold: boolean; centred: boolean };
  headings: [number, number, number, number];
  code: number;
  /** Baseline distance as a share of the size. */
  lineHeight: number;
  /** Straight edges and indented paragraphs, as in books. */
  justify: boolean;
  /** A logo beside names and language labels. */
  logos: boolean;
  /** Margins and text width, in twips. */
  page: { width: number; height: number; left: number; right: number; top: number; bottom: number };
}

const hex = (colour: string) => colour.slice(1).toUpperCase();
const twips = (pt: number) => Math.round(pt * 20);

export function wordLook(options: ExportOptions, source: Source, hasFont: boolean): WordLook {
  const opts: ExportOptions = { ...options, theme: 'light' };
  const r = opts.reading;
  const theme = themeFor(opts);
  const studio = studioApplies(opts);
  const layout = pageLayout(opts);
  const phone = opts.paper === 'phone';
  // The column of names needs a page Word can't flow: Editorial keeps its margins, with the names above.
  const side = layout.aside ? Math.round((layout.start - layout.aside / 2 + layout.end) / 2) : undefined;
  const page = {
    width: twips(layout.width),
    height: twips(layout.height),
    left: twips(side ?? layout.start),
    right: twips(side ?? layout.end),
    top: twips(phone ? 34 : 65),
    bottom: twips(phone ? 34 : 62.5),
  };
  // The body font is embedded; without the files Word would put its own in place.
  const reading = r.font === 'inter' ? (hasFont ? 'Inter' : 'Calibri') : FONTS[r.font].family;

  if (theme) {
    const p = theme.palette;
    const font = theme.ownFonts ? theme.fonts.text : reading;
    const base = {
      name: theme.look,
      ink: hex(p.ink),
      grey: hex(p.muted),
      faint: hex(p.faint),
      border: hex(p.border),
      link: hex(p.link),
      fill: hex(p.raised),
      inlineFill: hex(p.raised),
      userFill: hex(p.page),
      userLine: hex(p.border),
      accent: hex(p.accent),
      user: hex(p.user),
      font,
      lineHeight: layout.lineHeight,
      justify: theme.justify && !phone,
      logos: false,
      page,
    };
    const scale = phone ? 0.75 : 1;
    switch (theme.look) {
      case 'academic':
        return { ...base, label: font, body: 22, title: { size: 48 * scale, bold: false, centred: true }, headings: [22, 27, 24, 22], code: 17 };
      case 'editorial':
        return {
          ...base,
          // Inter ships with every export of the page's own labels; other computers fall back to a system sans.
          label: theme.ownFonts ? 'Inter' : font,
          body: 21,
          title: { size: 66 * scale, bold: false, centred: false },
          headings: [18, 32, 25, 21],
          code: 17,
          logos: !r.minimal,
        };
      case 'terminal':
        return { ...base, label: font, body: 19, title: { size: 34 * scale, bold: true, centred: false }, headings: [19, 21, 19, 19], code: 18 };
    }
  }

  const colours = r.highContrast
    ? { ink: '000000', grey: '262626', faint: '3A3A3A', border: '4A4A4A' }
    : studio
      ? { ink: hex(STUDIO.light.ink), grey: hex(STUDIO.light.muted), faint: hex(STUDIO.light.faint), border: hex(STUDIO.light.border) }
      : { ink: '1F2328', grey: '59636E', faint: '6E7781', border: 'D0D7DE' };
  return {
    name: studio ? 'studio' : 'classic',
    ...colours,
    link: r.highContrast ? '0033CC' : studio ? hex(STUDIO.light.link) : '0A5FD0',
    fill: studio ? hex(STUDIO.light.raised) : 'F6F8FA',
    inlineFill: studio ? hex(STUDIO.light.raised) : 'EFF1F3',
    userFill: studio ? hex(STUDIO.light.raised) : 'EEF3FA',
    userLine: studio ? hex(STUDIO.light.border) : '2F6FDF',
    accent: r.minimal ? colours.ink : studio ? colours.ink : hex(SOURCES[source].accent),
    user: r.minimal ? colours.ink : studio ? colours.grey : '2F6FDF',
    font: reading,
    label: studio ? MONO : reading,
    body: 22,
    title: { size: phone ? 34 : 44, bold: true, centred: false },
    headings: [24, 28, 25, 23],
    code: 18,
    lineHeight: r.lineHeight,
    justify: false,
    logos: !r.minimal && !studio,
    page,
  };
}
