import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { DICTIONARIES, locale, pickLocale, setLocale, t, translatePage } from '../src/i18n';
import { PROFILES } from '../src/model/reading';
import { ROOT } from './helpers';

/** Every string the popup shows: its page's text and labels, t() calls, and the reading profiles' descriptions. */
function popupStrings(): string[] {
  const html = readFileSync(join(ROOT, 'src/entrypoints/popup/index.html'), 'utf8');
  const { document } = parseHTML(html);
  const out = new Set<string>();
  // A browser keeps "Calm &amp; minimal" as one text node; join neighbouring text nodes the same way.
  const walk = (n: Node) => {
    let run = '';
    const flush = () => {
      const s = run.replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]/.test(s)) out.add(s);
      run = '';
    };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) run += c.nodeValue ?? '';
      else {
        flush();
        if (!['SCRIPT', 'STYLE'].includes((c as Element).tagName)) walk(c);
      }
    }
    flush();
  };
  walk(document.body);
  for (const el of document.querySelectorAll('[title], [aria-label], [placeholder]'))
    for (const a of ['title', 'aria-label', 'placeholder']) {
      const v = el.getAttribute(a);
      if (v) out.add(v);
    }
  const js = readFileSync(join(ROOT, 'src/entrypoints/popup/main.ts'), 'utf8');
  for (const m of js.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) out.add(m[2].replace(/\\'/g, "'"));
  for (const p of Object.values(PROFILES)) out.add(p.description);
  out.add('Your own settings.');
  for (const f of ['PDF', 'Word', 'Web Page', 'Markdown', 'JSON', 'Text']) out.add(f);
  return [...out].sort();
}

const SAME = new Set(['A4', 'Chat2PDF', 'Inter', 'JSON', 'Lexend', 'Markdown', 'OpenDyslexic', 'PDF', 'Atkinson Hyperlegible', 'Libertinus Serif']);
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  const keys = popupStrings();

  it('cover every string the popup shows, with the same placeholders', () => {
    if (process.env.PRINT_KEYS) console.log(JSON.stringify(keys, null, 1));
    for (const [lang, dict] of Object.entries(DICTIONARIES)) {
      // Names stay as they are in every language.
      const missing = keys.filter((k) => !(k in dict) && !SAME.has(k));
      expect(missing, `${lang} is missing`).toEqual([]);
      for (const k of keys) if (dict[k]) expect(placeholders(dict[k]), `${lang}: ${k}`).toEqual(placeholders(k));
      const extra = Object.keys(dict).filter((k) => !keys.includes(k));
      expect(extra, `${lang} has unused`).toEqual([]);
    }
  });

  it('pick the browser language, falling back to English', () => {
    expect(pickLocale(['en-US', 'es'])).toBeUndefined();
    expect(pickLocale(['es-MX'])).toBe('es');
    expect(pickLocale(['pt-PT'])).toBe('pt-BR');
    expect(pickLocale(['zh-HK'])).toBe('zh-TW');
    expect(pickLocale(['zh'])).toBe('zh-CN');
    expect(pickLocale(['ta-IN', 'de-DE'])).toBe('de');
    expect(pickLocale(['ta-IN'])).toBeUndefined();
  });

  it('fill in placeholders', () => {
    setLocale('de');
    expect(t('Export {n} Chats', { n: 3 })).toMatch(/3/);
    setLocale(undefined);
    expect(t('Export {n} Chats', { n: 3 })).toBe('Export 3 Chats');
  });

  it('translate a page in place: text, labels and placeholders', () => {
    const { document } = parseHTML(
      '<html><body><p> Reading comfort </p><button title="Copy the chat to paste into Google Docs, Notion, Word or an email">Copy</button><input placeholder="Search titles"><span>Untranslated words</span></body></html>',
    );
    setLocale('fr');
    expect(locale()).toBe('fr');
    translatePage(document.body as unknown as Element);
    expect(document.querySelector('p')?.textContent).toBe(' Confort de lecture ');
    expect(document.querySelector('button')?.textContent).toBe('Copier');
    expect(document.querySelector('button')?.getAttribute('title')).toContain('Google Docs');
    expect(document.querySelector('input')?.getAttribute('placeholder')).toBe('Rechercher des titres');
    expect(document.querySelector('span')?.textContent).toBe('Untranslated words');
    setLocale(undefined);
    expect(locale()).toBe('en');
  });
});
