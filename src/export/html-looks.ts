import { STUDIO, STUDIO_SYNTAX, studioApplies, type Theme, type ThemePalette, themeFor } from '../model/looks';
import { FONTS, TINTS } from '../model/reading';
import type { ExportOptions } from '../model/types';

// The looks as CSS for exported web pages. The page's own CSS (html.ts) is written in terms of
// custom properties; a look sets those and restyles what it draws differently. Both colour schemes
// are written, because the page has a light/dark button.

const MONO = '"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const SERIF = 'Georgia,"Times New Roman",serif';
const SANS = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

type LookOptions = Pick<ExportOptions, 'look' | 'theme' | 'reading'>;

/** Class names for <body>, which the rules below hang on. */
export function lookClasses(opts: LookOptions): string[] {
  const theme = themeFor(opts);
  return theme ? ['themed', theme.look] : studioApplies(opts) ? ['studio'] : [];
}

export function lookCss(opts: LookOptions): string {
  const light = themeFor({ ...opts, theme: 'light' });
  const dark = themeFor({ ...opts, theme: 'dark' });
  if (light && dark) return themedCss(light, dark, opts);
  return studioApplies(opts) ? studioCss(opts) : '';
}

/** Text of syntax rules for one look: `.studio .hljs-string{…}`. */
function syntaxCss(rules: string[][] | undefined, prefix: string): string {
  return (rules ?? [])
    .flatMap(([scope, colour, style]) =>
      (HLJS_SCOPES[scope] ?? []).map(
        (c) => `${prefix} .hljs-${c}{color:${colour};font-style:${style === 'italic' ? 'italic' : 'normal'};font-weight:${style === 'bold' ? 700 : 400}}`,
      ),
    )
    .join('');
}

/** highlight.js classes for each TextMate scope group in the looks' syntax colours. */
const HLJS_SCOPES: Record<string, string[]> = {
  comment: ['comment', 'quote'],
  'string, string.quoted, punctuation.definition.string': ['string', 'regexp', 'addition'],
  'constant.numeric, constant.language, constant.character, constant.other': ['number', 'literal', 'symbol'],
  'keyword, keyword.control, keyword.operator.word, storage, storage.type, storage.modifier': ['keyword', 'selector-tag', 'built_in', 'doctag'],
  'entity.name.function, support.function, meta.function-call': ['title', 'section'],
  'entity.name.class, entity.name.type, support.class, support.type': ['type'],
  'variable.other.property, support.variable.property, entity.other.attribute-name': ['attr', 'property', 'attribute', 'variable'],
  'entity.name.tag, meta.tag': ['tag', 'name'],
};

/** The Studio look (Rune's OpenCode design): palette, monospace labels and syntax colours. */
function studioCss({ reading: r }: LookOptions): string {
  const vars = (p: (typeof STUDIO)['light']) =>
    `--page:${p.page};--ink:${p.ink};--muted:${p.muted};--border:${p.border};--subtle:${p.raised};--user:${p.raised};--code:${p.raised};--link:${p.link};--accent:${p.ink};--user-accent:${p.muted}${r.font === 'inter' ? ';--display:var(--font)' : ''}`;
  const light = { ...STUDIO.light, page: r.tint === 'none' ? STUDIO.light.page : TINTS[r.tint].hex };
  return `:root{${vars(light)}}[data-theme=dark]{${vars(STUDIO.dark)}}
.studio .avatar{display:none}
.studio .who{font-family:${MONO};text-transform:uppercase;letter-spacing:.06em;font-size:.74em;font-weight:500;color:var(--ink);gap:.9rem}
.studio .who .name{font-family:inherit;font-weight:500}.studio .user .who{color:var(--muted)}
.studio .who time,.studio .tag{font-family:inherit;text-transform:none;letter-spacing:0}
.studio .user .body{border:1px solid var(--border);border-radius:8px}
.studio .kicker{font-family:${MONO};color:var(--muted);font-weight:500;letter-spacing:.06em}
.studio .doc-head{border-bottom:1px solid var(--border)}
.studio .toc-title{font-family:${MONO};font-weight:500}
.studio .code,.studio .document{border-radius:6px}.studio .code-head{font-family:${MONO}}
${syntaxCss(STUDIO_SYNTAX.light, '.studio')}${syntaxCss(STUDIO_SYNTAX.dark, '[data-theme=dark] .studio')}`;
}

function themedCss(light: Theme, dark: Theme, { reading: r }: LookOptions): string {
  const tint = r.tint === 'none' ? undefined : TINTS[r.tint].hex;
  const vars = (p: ThemePalette, page = p.page) =>
    `--page:${page};--ink:${p.ink};--muted:${p.muted};--border:${p.border};--subtle:${page === p.page ? p.raised : 'rgba(0,0,0,.045)'};--user:transparent;--code:${page === p.page ? p.raised : 'rgba(0,0,0,.045)'};--link:${p.link};--accent:${p.accent};--user-accent:${p.user}`;
  const fallback = light.look === 'terminal' ? MONO : SERIF;
  const reading = `"${FONTS[r.font].family}",${r.font === 'libertinus' ? SERIF : SANS}`;
  const font = light.ownFonts ? (light.look === 'terminal' ? MONO : `"${light.fonts.text}",${fallback}`) : reading;
  // The web font holds every optical size: titles get the display cut by their size alone.
  const label = light.ownFonts ? (light.look === 'editorial' ? `"Inter",${SANS}` : font) : reading;
  const scale = light.ownFonts ? { academic: 1.1, editorial: 1.08, terminal: 0.9 }[light.look] : 1;
  const own = light.ownFonts;
  return `:root{${vars(light.palette, tint)};--font:${font};--display:${font};--label:${label};--size:${Math.round(16 * r.size * scale * 10) / 10}px;--lh:${r.lineHeight === 1.45 ? { academic: 1.5, editorial: 1.6, terminal: 1.6 }[light.look] : r.lineHeight};--mono:${light.look === 'terminal' && own ? '.95em' : '.84em'}}
[data-theme=dark]{${vars(dark.palette)}}
.themed .avatar{display:none}
.themed .user .body{padding:0;border:0;border-radius:0;background:none}
.themed h1{text-wrap:balance}
.themed .anchor{width:0;margin:0}
.themed .code,.themed .reasoning,.themed .document,.themed .attachment,.themed img,.themed .missing,.themed .copy,.themed :not(pre)>code{border-radius:0}
.themed code{font-size:var(--mono)}.themed pre code{font-size:var(--mono)}
.themed .toc-title{font-family:var(--label);text-transform:none;letter-spacing:0;font-size:1em;color:var(--ink)}
${LAYOUTS[light.look]}
${syntaxCss(light.syntax, '.themed')}${syntaxCss(dark.syntax, '[data-theme=dark] .themed')}`;
}

const LAYOUTS: Record<Theme['look'], string> = {
  // A journal article: centred title, numbered questions under hairlines, ruled tables.
  academic: `
.academic .doc-head{text-align:center;border-bottom:1px solid var(--border);padding:1.5rem 0 1.6rem}
.academic .kicker{flex-direction:column;gap:.9em;color:var(--ink);font-weight:400;font-size:1.1em;text-transform:none;font-variant:small-caps;letter-spacing:.045em}
.academic .kicker .logo{width:1.9em;height:1.9em}
.academic h1{font-weight:400;font-size:2.35em;margin:.5em auto .5em;letter-spacing:0}
.academic main{counter-reset:q}
.academic .turn.user{counter-increment:q;border-top:1px solid var(--border);padding-top:.8rem;margin-top:2.2rem}
.academic .doc-head+.turn.user{border-top:0;margin-top:0;padding-top:0}
.academic .who{color:var(--ink);align-items:baseline}
.academic .who .name{font-weight:400;font-variant:small-caps;letter-spacing:.045em;font-size:1.12em}
.academic .user .who::before{content:counter(q);font-weight:700}
.academic .who time,.academic .tag{font-style:italic;border:0;padding:0}
.academic .who .name{margin-inline-end:auto}
.academic .user .body{padding-inline:1.6em}.academic:not(.bold-emph) .brief{font-style:italic}
.academic .md>p+p,.academic .plain>p+p{margin-top:-.75em;text-indent:1.3em}
.academic blockquote{border:0;margin-inline:1.8em;padding:0;color:inherit}
.academic hr{border:0;border-top:1px solid var(--border);width:22%;margin:1.6em auto}
.academic table{width:fit-content;margin-inline:auto;border-block:1.5px solid var(--ink)}
.academic th,.academic td{border:0}.academic th{background:none;border-bottom:1px solid var(--ink)}
.academic .code{border-width:1px 0;background:none}.academic .code-head{background:none;border:0;font-weight:400;padding-inline:0;font-size:.82em}.academic pre{padding:.35rem 0 .8rem}
.academic .reasoning{border:0;border-inline-start:1px solid var(--border);background:none;padding:.1rem 1.1em}
.academic .document{border:0;border-block:1.5px solid var(--ink);padding:.3rem 0 .8rem}.academic .document>h3{text-align:center}
.academic .sources h3{color:var(--ink);font-size:1.1em}.academic .sources ol{list-style:none;counter-reset:s;padding:0}
.academic .sources li{counter-increment:s;padding-inline-start:2.2em;text-indent:-2.2em}.academic .sources li::before{content:"[" counter(s) "]";display:inline-block;width:2.2em;text-indent:0}
@media (min-width:52rem){html[lang]:not([data-ragged]) .academic .md>p,html[lang]:not([data-ragged]) .academic .plain>p{text-align:justify;hyphens:auto}}`,
  // A magazine interview: names in the margin, large questions, one accent.
  editorial: `
.editorial .layout{max-width:calc(var(--measure) + 27rem)}.editorial main{max-width:calc(var(--measure) + 8.5rem)}
.editorial .doc-head{border:0;border-top:3px solid var(--ink);padding:.7rem 0 1.4rem;margin-bottom:0}
.editorial .kicker{font-family:var(--label);text-transform:none;letter-spacing:0;font-weight:700;font-size:.86em}
.editorial h1{font-weight:600;font-size:clamp(2.2em,6vw,3.4em);line-height:1.04;letter-spacing:-.018em;margin:.85em 0 .45em}
.editorial .meta,.editorial .doc-foot,.editorial .toc,.editorial .sources,.editorial .attachment,.editorial figcaption{font-family:var(--label)}
.editorial .toc li{border-top:1px solid var(--border);padding:.45em 0;margin:0}.editorial .theme{top:.4rem;border-radius:0;border:0}
.editorial .turn.user{border-top:1px solid var(--ink);padding-top:.9rem;margin-top:2.4rem}
.editorial .who{font-family:var(--label);font-size:.84em}.editorial .who .name{font-family:inherit;font-weight:700}.editorial .tag{border:0;padding:0}
.editorial .brief{font-size:1.5em;line-height:1.2;font-weight:600;letter-spacing:-.008em;text-wrap:pretty}.editorial .brief b.wa{font-weight:inherit}
.editorial .md h3{font-size:1.55em;font-weight:600;letter-spacing:-.008em}.editorial .md h4,.editorial .md h5,.editorial .md h6{font-family:var(--label);font-weight:700}
.editorial ul>li::marker,.editorial ol>li::marker{color:var(--accent)}.editorial .md ul:not(.contains-task-list){list-style:"–  "}
.editorial blockquote{border-inline-start:2px solid var(--accent);padding-inline-start:1.1em}
.editorial blockquote.pull{font-size:1.35em;line-height:1.3;color:var(--ink)}.editorial:not(.bold-emph) blockquote.pull{font-style:italic}
.editorial hr{border:0;border-top:1px solid var(--border);margin:1.6em 0}
.editorial table{border-top:2.5px solid var(--ink)}.editorial th,.editorial td{border:0;border-bottom:1px solid var(--border);padding:.55em .8em}
.editorial th{background:none;font-family:var(--label);font-size:.88em;border-bottom:1px solid var(--ink)}
.editorial .code{border:0}.editorial .code-head{font-family:var(--label);background:none;border:0;padding:.7rem 1rem 0}.editorial pre{padding:.7rem 1rem 1rem}
.editorial .reasoning{border:0;border-inline-start:2px solid var(--border);background:none;padding:.1rem 1.1em}.editorial .reasoning summary{font-family:var(--label)}
.editorial .document{border:0;border-top:2.5px solid var(--ink);border-bottom:1px solid var(--border);padding:.4rem 0 .9rem}.editorial .document>h3{font-size:1.4em}
.editorial .attachment{border:0;background:var(--subtle)}
@media (min-width:46rem){.editorial .turn{display:grid;grid-template-columns:7rem minmax(0,1fr);column-gap:1.5rem}.editorial .who{flex-direction:column;align-items:flex-start;gap:.15rem;margin:.3em 0 0}}
@media print{.editorial .turn{display:block}.editorial .who{flex-direction:row;gap:.8rem}}`,
  // Titled frames, as text-mode programs draw them.
  terminal: `
.terminal .doc-head{border-bottom:1px dashed var(--muted);padding-bottom:1.2rem}
.terminal .kicker{text-transform:none;letter-spacing:0;font-size:1em;font-weight:700}.terminal h1{font-size:1.7em;line-height:1.3;letter-spacing:0;font-weight:700}
.terminal .theme{border-radius:0}
.terminal .toc-title{color:var(--accent)}
.terminal .turn{margin-bottom:2rem}
.terminal .who{font-size:1em}.terminal .who::before,.terminal .who::after{content:"";border-top:1px solid;width:1rem;opacity:.55}.terminal .who::after{flex:1;order:1}
.terminal .who .name{font-weight:700}.terminal .tag,.terminal .who time{order:2;border:0;padding:0}.terminal .anchor{order:3}
.terminal .user .body{padding-inline:1.6rem}
.terminal .md :is(h3,h4,h5,h6)::before{color:var(--muted);content:"# " / ""}.terminal .md h4::before{content:"## " / ""}.terminal .md h5::before{content:"### " / ""}.terminal .md h6::before{content:"#### " / ""}
.terminal.minimal .md :is(h3,h4,h5,h6)::before{content:none}
.terminal .md h3{color:var(--accent);font-size:1.15em}.terminal .md h4{font-size:1em}
.terminal ul>li::marker,.terminal ol>li::marker{color:var(--accent);font-weight:700}.terminal .md ul:not(.contains-task-list){list-style:"-  "}
.terminal .toc ol{padding-inline-start:2.2em}
.terminal input[type=checkbox]{appearance:none;font:inherit;margin:0 .6em 0 0;color:var(--muted)}.terminal input[type=checkbox]::before{content:"[ ]"}.terminal input[type=checkbox]:checked{color:var(--accent)}.terminal input[type=checkbox]:checked::before{content:"[x]"}
.terminal blockquote{border-inline-start:2px solid var(--accent)}
.terminal hr{border:0;border-top:1px dashed var(--border);margin:1.4em 0}
.terminal table{width:fit-content}.terminal th,.terminal td{border:0;border-inline-start:1px solid var(--border)}.terminal :is(th,td):first-child{border:0}.terminal th{background:none;color:var(--accent);border-bottom:1px solid var(--muted)}.terminal th:first-child{border-bottom:1px solid var(--muted)}
.terminal .code{position:relative;overflow:visible;background:none;margin-top:1.7em}
.terminal .code-head{position:absolute;top:-.8em;inset-inline:.6rem;background:none;border:0;padding:0;font-weight:400;font-size:.86em}.terminal .code-head>*{background:var(--page);padding-inline:.5em}.terminal .code-head img.lang{display:none}.terminal .copy{border:0}
.terminal pre{padding:1rem 1rem .9rem}
.terminal .reasoning{background:none}.terminal .reasoning summary{font-weight:400}
.terminal .document{border-inline-start-width:1px;border-color:var(--muted)}.terminal .notice{font-style:normal}
.terminal .sources h3{color:var(--accent);font-size:1.1em}`,
};
