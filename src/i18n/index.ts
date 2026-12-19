import { ar } from './ar';
import { de } from './de';
import { es } from './es';
import { fr } from './fr';
import { hi } from './hi';
import { id } from './id';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { ptBR } from './pt-BR';
import { ru } from './ru';
import { ta } from './ta';
import { tr } from './tr';
import { zhCN } from './zh-CN';
import { zhTW } from './zh-TW';

// The popup in the browser's language. Dictionaries are keyed by the English text, so a string
// missing from one simply stays in English, and placeholders such as {n} are filled in by t().

export type Dictionary = Record<string, string>;

export const DICTIONARIES: Record<string, Dictionary> = {
  es,
  de,
  fr,
  'pt-BR': ptBR,
  ja,
  ko,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  hi,
  ta,
  ar,
  id,
  tr,
  ru,
  it,
};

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
  buildPatterns();
}

export const locale = () => currentLocale ?? 'en';

/** The text in the current language, with {name} placeholders filled in. */
export function t(english: string, vars: Record<string, string | number> = {}): string {
  const text = current[english] ?? english;
  return text.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

const NUMERIC = new Set(['n', 'i', 'done', 'total', 's', 'tokens', 'max']);

/** Patterns for the keys with placeholders, most specific first. */
let patterns: Array<{ re: RegExp; names: string[]; text: string }> = [];

function buildPatterns() {
  patterns = Object.entries(current)
    .filter(([k]) => k.includes('{'))
    .map(([k, text]) => {
      const names: string[] = [];
      const source = k
        .split(/(\{\w+\})/)
        .map((part) => {
          const m = /^\{(\w+)\}$/.exec(part);
          if (m) {
            names.push(m[1]);
            // Counts only take digits; names and messages take anything (the longest fit).
            return NUMERIC.has(m[1]) ? '([\\d.,\\s]+?)' : '(.+)';
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        })
        .join('');
      return { re: new RegExp(`^${source}$`, 's'), names, text, literal: k.replace(/\{\w+\}/g, '').length };
    })
    .sort((a, b) => b.literal - a.literal);
}

/**
 * A message from the engine or a site reader in the current language: by its exact text, else by
 * a pattern, with the parts the pattern captured translated in turn (a batch line carries a
 * message, a saved line its notes). Unknown messages stay as they are.
 */
export function tm(message: string, depth = 0): string {
  if (!currentLocale || depth > 4) return message;
  const exact = current[message];
  if (exact) return exact;
  // A list of notes: each one on its own.
  if (message.includes('; ')) {
    const parts = message.split('; ');
    const done = parts.map((part) => tm(part, depth + 1));
    if (done.every((d, k) => d !== parts[k])) return done.join('; ');
  }
  for (const p of patterns) {
    const m = p.re.exec(message);
    if (!m) continue;
    const vars: Record<string, string> = {};
    p.names.forEach((name, k) => {
      vars[name] = tm(m[k + 1], depth + 1);
    });
    return p.text.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
  }
  return message;
}

/** Right-to-left languages, for the page direction. */
export const RTL = new Set(['ar']);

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
