import type { Source } from '../model/types';

// Which sites Chat2PDF reads, and which of them it asks for only when first used. Kept apart from
// the adapters so the background and the build config can read it without loading them.

/** The sites Chat2PDF asks for at install: its content script is declared for these. */
export const CORE_MATCHES = ['https://chatgpt.com/*', 'https://claude.ai/*'];

/**
 * The sites asked for the first time they are used (optional host permissions), with the hosts
 * their images come from. The content script is registered for each once it is allowed.
 */
export const OPTIONAL_SITES: Partial<Record<Source, { pages: string[]; assets: string[] }>> = {
  gemini: { pages: ['https://gemini.google.com/*'], assets: ['https://*.googleusercontent.com/*'] },
  perplexity: { pages: ['https://www.perplexity.ai/*', 'https://perplexity.ai/*'], assets: [] },
  grok: { pages: ['https://grok.com/*'], assets: ['https://assets.grok.com/*'] },
  deepseek: { pages: ['https://chat.deepseek.com/*'], assets: [] },
  notebook: { pages: ['https://notebook.google.com/*', 'https://notebooklm.google.com/*'], assets: [] },
};

export const OPTIONAL_MATCHES = Object.values(OPTIONAL_SITES).flatMap((s) => s!.pages);
export const OPTIONAL_ASSET_HOSTS = Object.values(OPTIONAL_SITES).flatMap((s) => s!.assets);

/** Content-script match patterns for every supported site. */
export const MATCHES = [...CORE_MATCHES, ...OPTIONAL_MATCHES];

/** The origins to ask for before reading a site, or nothing when it is asked for at install. */
export function originsFor(source: Source): string[] {
  const s = OPTIONAL_SITES[source];
  return s ? [...s.pages, ...s.assets] : [];
}
