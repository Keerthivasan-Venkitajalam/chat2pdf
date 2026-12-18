import { de } from './de';
import { es } from './es';
import { fr } from './fr';
import { ja } from './ja';
import { ko } from './ko';
import { ptBR } from './pt-BR';
import { zhCN } from './zh-CN';
import { zhTW } from './zh-TW';

// The popup in the browser's language. Dictionaries are keyed by the English text, so a string
// missing from one simply stays in English, and placeholders such as {n} are filled in by t().

export type Dictionary = Record<string, string>;

export const DICTIONARIES: Record<string, Dictionary> = { es, de, fr, 'pt-BR': ptBR, ja, ko, 'zh-CN': zhCN, 'zh-TW': zhTW };

/** The best available language for a browser's preferred languages, or undefined for English. */
export function pickLocale(preferred: readonly string[]): string | undefined {
  for (const raw of preferred) {
    const tag = raw.toLowerCase();
    if (tag.startsWith('en')) return undefined;
    if (tag.startsWith('zh')) return /hant|tw|hk|mo/.test(tag) ? 'zh-TW' : 'zh-CN';
    if (tag.startsWith('pt')) return 'pt-BR';
    const base = tag.split('-')[0];
    if (DICTIONARIES[base]) return base;
  }
  return undefined;
}

let current: Dictionary = {};
let currentLocale: string | undefined;

export function setLocale(locale: string | undefined): void {
  currentLocale = locale;
  current = (locale && DICTIONARIES[locale]) || {};
}

export const locale = () => currentLocale ?? 'en';

/** The text in the current language, with {name} placeholders filled in. */
export function t(english: string, vars: Record<string, string | number> = {}): string {
  const text = current[english] ?? english;
  return text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

const ATTRIBUTES = ['title', 'aria-label', 'placeholder'];

/** Translates a page's text and labels in place: every text node and label that has a translation. */
export function translatePage(root: Element): void {
  if (!currentLocale) return;
  // 4 is NodeFilter.SHOW_TEXT (spelled out so it also runs where NodeFilter is not a global).
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? '';
    const key = raw.replace(/\s+/g, ' ').trim();
    const tr = key && current[key];
    if (tr) n.nodeValue = raw.replace(raw.trim(), tr);
  }
  for (const el of root.querySelectorAll('*'))
    for (const a of ATTRIBUTES) {
      const v = el.getAttribute(a);
      if (v && current[v]) el.setAttribute(a, current[v]);
    }
}
