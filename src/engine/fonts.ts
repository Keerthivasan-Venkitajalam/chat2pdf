/** Web fonts embedded in exported web pages (public/fonts/web), Latin only. */
export const WEB_FONTS = [
  { file: 'inter-latin-400-normal.woff2', family: 'Inter', weight: 400, style: 'normal' },
  { file: 'inter-latin-400-italic.woff2', family: 'Inter', weight: 400, style: 'italic' },
  { file: 'inter-latin-600-normal.woff2', family: 'Inter', weight: 600, style: 'normal' },
  { file: 'inter-latin-700-normal.woff2', family: 'Inter', weight: 700, style: 'normal' },
  { file: 'inter-tight-latin-600-normal.woff2', family: 'Inter Tight', weight: 600, style: 'normal' },
  { file: 'inter-tight-latin-700-normal.woff2', family: 'Inter Tight', weight: 700, style: 'normal' },
  { file: 'jetbrains-mono-latin-400-normal.woff2', family: 'JetBrains Mono', weight: 400, style: 'normal' },
] as const;

/** Fonts bundled with the extension (public/fonts). */
export const BUNDLED_FONTS = [
  'Inter-Regular.ttf',
  'Inter-Medium.ttf',
  'InterTight-SemiBold.ttf',
  'InterTight-Bold.ttf',
  'Inter-Italic.ttf',
  'Inter-SemiBold.ttf',
  'Inter-SemiBoldItalic.ttf',
  'Inter-Bold.ttf',
  'Inter-BoldItalic.ttf',
  'JetBrainsMono-Regular.ttf',
  'JetBrainsMono-Italic.ttf',
  'JetBrainsMono-Bold.ttf',
  'LibertinusSerif-Regular.otf',
  'LibertinusSerif-Italic.otf',
  'LibertinusSerif-Bold.otf',
  'LibertinusSerif-BoldItalic.otf',
  'NewCMMath-Regular.otf',
  'NewCMMath-Bold.otf',
  'TwitterColorEmoji.ttf',
  // Reading-comfort fonts (see src/model/reading.ts).
  'AtkinsonHyperlegible-Regular.ttf',
  'AtkinsonHyperlegible-Italic.ttf',
  'AtkinsonHyperlegible-Bold.ttf',
  'AtkinsonHyperlegible-BoldItalic.ttf',
  'Lexend-Regular.ttf',
  'Lexend-SemiBold.ttf',
  'Lexend-Bold.ttf',
  'OpenDyslexic-Regular.otf',
  'OpenDyslexic-Bold.otf',
  'OpenDyslexic-Italic.otf',
  'OpenDyslexic-Bold-Italic.otf',
];

interface ScriptFont {
  script: string;
  test: RegExp;
  /** Fontsource package id and subset name. */
  id: string;
  subset: string;
  family: string;
  weights: number[];
}

// Scripts the bundled fonts don't cover. Noto fonts are fetched from the
// Fontsource CDN only when a chat contains the script. Only font files are
// downloaded; nothing about the chat is sent.
export const SCRIPT_FONTS: ScriptFont[] = [
  { script: 'Japanese', test: /[぀-ヿ]/, id: 'noto-sans-jp', subset: 'japanese', family: 'Noto Sans JP', weights: [400, 700] },
  { script: 'Chinese', test: /[㐀-䶿一-鿿＀-￯　-〿]/, id: 'noto-sans-sc', subset: 'chinese-simplified', family: 'Noto Sans SC', weights: [400, 700] },
  { script: 'Korean', test: /[가-힯ᄀ-ᇿ㄰-㆏]/, id: 'noto-sans-kr', subset: 'korean', family: 'Noto Sans KR', weights: [400, 700] },
  { script: 'Arabic', test: /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/, id: 'noto-sans-arabic', subset: 'arabic', family: 'Noto Sans Arabic', weights: [400, 700] },
  { script: 'Hebrew', test: /[֐-׿]/, id: 'noto-sans-hebrew', subset: 'hebrew', family: 'Noto Sans Hebrew', weights: [400, 700] },
  { script: 'Devanagari', test: /[ऀ-ॿ]/, id: 'noto-sans-devanagari', subset: 'devanagari', family: 'Noto Sans Devanagari', weights: [400, 700] },
  { script: 'Bengali', test: /[ঀ-৿]/, id: 'noto-sans-bengali', subset: 'bengali', family: 'Noto Sans Bengali', weights: [400, 700] },
  { script: 'Gurmukhi', test: /[਀-੿]/, id: 'noto-sans-gurmukhi', subset: 'gurmukhi', family: 'Noto Sans Gurmukhi', weights: [400, 700] },
  { script: 'Gujarati', test: /[઀-૿]/, id: 'noto-sans-gujarati', subset: 'gujarati', family: 'Noto Sans Gujarati', weights: [400, 700] },
  { script: 'Tamil', test: /[஀-௿]/, id: 'noto-sans-tamil', subset: 'tamil', family: 'Noto Sans Tamil', weights: [400, 700] },
  { script: 'Telugu', test: /[ఀ-౿]/, id: 'noto-sans-telugu', subset: 'telugu', family: 'Noto Sans Telugu', weights: [400, 700] },
  { script: 'Kannada', test: /[ಀ-೿]/, id: 'noto-sans-kannada', subset: 'kannada', family: 'Noto Sans Kannada', weights: [400, 700] },
  { script: 'Malayalam', test: /[ഀ-ൿ]/, id: 'noto-sans-malayalam', subset: 'malayalam', family: 'Noto Sans Malayalam', weights: [400, 700] },
  { script: 'Thai', test: /[฀-๿]/, id: 'noto-sans-thai', subset: 'thai', family: 'Noto Sans Thai', weights: [400, 700] },
];

export function scriptFontsFor(text: string): ScriptFont[] {
  const found = SCRIPT_FONTS.filter((f) => f.test.test(text));
  // The Japanese font covers kanji too; don't also fetch the Chinese one.
  return found.some((f) => f.script === 'Japanese') ? found.filter((f) => f.script !== 'Chinese') : found;
}

export const fontUrl = (f: ScriptFont, weight: number) => `https://cdn.jsdelivr.net/fontsource/fonts/${f.id}@latest/${f.subset}-${weight}-normal.ttf`;

export interface FontCache {
  get(url: string): Promise<Uint8Array | undefined>;
  put(url: string, bytes: Uint8Array): Promise<void>;
}

export interface LoadedScriptFonts {
  families: string[];
  fonts: Uint8Array[];
  failed: string[];
}

export async function loadScriptFonts(text: string, fetcher: typeof fetch = fetch, cache?: FontCache): Promise<LoadedScriptFonts> {
  const out: LoadedScriptFonts = { families: [], fonts: [], failed: [] };
  for (const f of scriptFontsFor(text)) {
    const files = await Promise.all(
      f.weights.map(async (w) => {
        const url = fontUrl(f, w);
        const cached = await cache?.get(url);
        if (cached) return cached;
        try {
          const res = await fetcher(url);
          if (!res.ok) return undefined;
          const bytes = new Uint8Array(await res.arrayBuffer());
          await cache?.put(url, bytes);
          return bytes;
        } catch {
          return undefined;
        }
      }),
    );
    const ok = files.filter((b): b is Uint8Array => !!b);
    if (ok.length) {
      out.families.push(f.family);
      out.fonts.push(...ok);
    } else out.failed.push(f.script);
  }
  return out;
}

/** Cache Storage–backed font cache for extension pages. */
export function browserFontCache(): FontCache {
  const open = () => caches.open('chat2pdf-fonts-v1');
  return {
    async get(url) {
      const res = await (await open()).match(url);
      return res ? new Uint8Array(await res.arrayBuffer()) : undefined;
    },
    async put(url, bytes) {
      await (await open()).put(url, new Response(bytes as BodyInit));
    },
  };
}
