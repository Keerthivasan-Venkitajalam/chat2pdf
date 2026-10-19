import type { Source } from '../model/types';
import { LANG_ALIASES, LANG_ICONS, SITE_ICONS } from './icons';

// Logos for chat sites and code languages, as standalone SVG documents.
// Monochrome marks (OpenAI, Grok, Rust, Markdown…) take the colour passed in.

/** A person glyph for the user's messages (Lucide "user", ISC licence). */
const USER_SVG =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';

const paint = (svg: string, color: string) => svg.replace(/currentColor/g, color);

/** The site's logo; `color` paints monochrome marks. */
export function siteIcon(source: Source, color: string): string {
  return paint(SITE_ICONS[source], color);
}

export function userIcon(color: string): string {
  return paint(USER_SVG, color);
}

/** The logo slug for a code-fence language, if there is one. */
export function langSlug(lang: string | null | undefined): string | undefined {
  const key = (lang ?? '').trim().toLowerCase();
  return key ? LANG_ALIASES[key] : undefined;
}

/** Display name for a code-fence language ("py" → "Python"); the raw name when unknown. */
export function langName(lang: string): string {
  const slug = langSlug(lang);
  return slug ? LANG_ICONS[slug].name : lang;
}

/**
 * The language's logo in its brand colour; `mono` paints it (and dark brand
 * marks) in one colour instead, for minimal or dark layouts.
 */
export function langIcon(lang: string | null | undefined, monoColor: string, mono = false): { slug: string; name: string; svg: string } | undefined {
  const slug = langSlug(lang);
  if (!slug) return undefined;
  const icon = LANG_ICONS[slug];
  const svg = mono ? icon.svg.replace(/fill="#[0-9a-fA-F]{6}"/g, 'fill="currentColor"') : icon.svg;
  return { slug, name: icon.name, svg: paint(svg, monoColor) };
}

/** An SVG as a data: URL (for HTML pages). */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
