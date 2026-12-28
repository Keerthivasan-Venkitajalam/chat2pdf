import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { DICTIONARIES, locale, pickLocale, setLocale, t, tm, translatePage } from '../src/i18n';
import { MESSAGES, NOTES } from '../src/i18n/messages';
import { LOOKS } from '../src/model/looks';
import { PROFILES } from '../src/model/reading';
import { ROOT } from './helpers';

/** The text and labels of a page's HTML. */
function pageStrings(name: string): Set<string> {
  const html = readFileSync(join(ROOT, 'src/entrypoints', name, 'index.html'), 'utf8');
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
  return out;
}

/** Every string the popup, the data export page and the exported documents show. */
function shownStrings(): string[] {
  const out = new Set([...pageStrings('popup'), ...pageStrings('archive')]);
  // The two links the web version adds to the data export page (scripts/build-site.mjs).
  out.add('About Chat2PDF');
  for (const file of [
    'src/entrypoints/popup/main.ts',
    'src/entrypoints/archive/main.ts',
    'src/model/filter.ts',
    ...globSync('src/export/**/*.ts', { cwd: ROOT }),
  ]) {
    const js = readFileSync(join(ROOT, file), 'utf8');
    // t('…') and a choice between two: t(one ? '…' : '…').
    for (const m of js.matchAll(/\bt\(\s*(?:[\w.]+ \? )?(['"])((?:\\.|(?!\1).)*)\1(?: : (['"])((?:\\.|(?!\3).)*)\3)?/g))
      for (const s of [m[2], m[4]]) if (s) out.add(s.replace(/\\'/g, "'"));
  }
  for (const look of Object.values(LOOKS)) out.add(look.description);
  for (const p of Object.values(PROFILES)) out.add(p.description);
  out.add('Your own settings.');
  for (const f of ['PDF', 'Word', 'Web Page', 'Markdown', 'JSON', 'Text']) out.add(f);
  for (const m of [...MESSAGES, ...NOTES]) out.add(m);
  return [...out].sort();
}

const SAME = new Set(['A4', 'Chat2PDF', 'Inter', 'JSON', 'Lexend', 'Markdown', 'OpenDyslexic', 'PDF', 'Atkinson Hyperlegible', 'Libertinus Serif']);
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  const keys = shownStrings();

  it('cover every string the popup, the data export page and the documents show, with the same placeholders', () => {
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
    expect(pickLocale(['sw-KE', 'de-DE'])).toBe('de');
    expect(pickLocale(['ta-IN'])).toBe('ta');
    expect(pickLocale(['sw'])).toBeUndefined();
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

  it('translate messages from the engine, with their numbers, names and notes', () => {
    setLocale('es');
    expect(tm('Reading conversation…')).toBe('Leyendo la conversación…');
    expect(tm('Downloading images (3/12)…')).toBe('Descargando imágenes (3/12)…');
    expect(tm('Chat 2 of 5: Writing Markdown…')).toBe('Chat 2 de 5: Escribiendo Markdown…');
    expect(tm('Saved Plan (2).pdf (2 passwords or keys hidden; 1 image could not be loaded)')).toBe(
      'Guardado: Plan (2).pdf (2 contraseñas o claves ocultas; No se pudo cargar 1 imagen)',
    );
    expect(tm('Claude refused the request. Are you signed in to claude.ai in this tab?')).toBe(
      'Claude rechazó la solicitud. ¿Has iniciado sesión en claude.ai en esta pestaña?',
    );
    expect(tm('Something nobody translated')).toBe('Something nobody translated');
    setLocale(undefined);
    expect(tm('Reading conversation…')).toBe('Reading conversation…');
  });
});
