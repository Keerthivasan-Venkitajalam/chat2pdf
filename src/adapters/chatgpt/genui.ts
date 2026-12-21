// ChatGPT's answer layout language ("generative UI"): JSX-like components such as
// <box>, <row>, <grid>, <badge>, <Cite refs={[...]}/> and <AsyncImage query="..."/>
// written straight into the message text. chatgpt.com draws them as cards; here
// they become ordinary Markdown so every export format (PDF, Word, HTML, Markdown)
// shows the content instead of the tags. The format is undocumented: unknown
// components keep their text, template code is never run, and anything that does
// not parse is left as it was.

import type { SourceLink } from '../../model/types';
import { attempt, expandTemplate, newTemplateState, type TemplateState } from './template';

/** Resolves a citation reference such as "turn319540search0" to a page. */
export type RefResolver = (ref: string) => SourceLink | undefined;

const CONTAINERS = new Set(['box', 'col', 'column', 'stack', 'card', 'grid-item', 'section']);
const BLOCK_TAGS = new Set([
  ...CONTAINERS,
  'row',
  'grid',
  'list',
  'list-item',
  'table',
  'table-row',
  'table-cell',
  'title',
  'caption',
  'divider',
  'WritingBlock',
  'CodeBlock',
  'Chart',
  'AsyncImageGroup',
  'LearningViz',
  'radio-group',
  'segmented-control',
  'button',
  'label',
  'checkbox',
  'radio',
  'slider',
]);
const INLINE_TAGS = new Set(['text', 'badge', 'icon', 'favicon', 'spacer', 'Link', 'Cite', 'FileCite', 'MemoryCite', 'Entity', 'AsyncImage', 'Image']);
const KNOWN = new Set([...BLOCK_TAGS, ...INLINE_TAGS]);
// Names HTML uses too. On their own they prove nothing: an answer is layout markup only
// when it also holds a tag that exists in ChatGPT's language alone.
const SHARED_WITH_HTML = new Set([
  'table',
  'text',
  'title',
  'caption',
  'button',
  'label',
  'checkbox',
  'radio',
  'slider',
  'list',
  'section',
  'card',
  'stack',
  'column',
  'col',
  'Image',
]);

const ICONS: Record<string, string> = {
  'arrow-down': '↓',
  'arrow-up': '↑',
  'arrow-left': '←',
  'arrow-right': '→',
  'arrow-down-up': '↕',
  'arrow-up-down': '↕',
  'arrows-up-down': '↕',
  'arrow-left-right': '↔',
  'arrows-left-right': '↔',
  'chevron-right': '›',
  'chevron-left': '‹',
  check: '✓',
  'check-circle': '✓',
  x: '✗',
  close: '✗',
  'x-circle': '✗',
  plus: '+',
  minus: '−',
  dot: '•',
};

type Attrs = Record<string, unknown>;
interface El {
  kind: 'el';
  name: string;
  attrs: Attrs;
  children: Node[];
}
type Node = El | { kind: 'text'; text: string };

// A component tag: name, then attributes whose values are "..", '..', {..} (one level of
// nested braces or brackets, enough for refs={["a","b"]}) or bare words.
const TAG = /<(\/?)([A-Za-z][\w-]*)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^\s"'=<>/`]+))?)*)\s*(\/?)>/g;
const ATTR = /([\w:-]+)(?:\s*=\s*("[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|[^\s"'=<>/`]+))?/g;

/** True when the text holds at least one ChatGPT layout component. */
export function hasGenUi(text: string): boolean {
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) if (KNOWN.has(m[2]) && !SHARED_WITH_HTML.has(m[2])) return true;
  return false;
}

/** Where an HTML element that merely shares a name (<table> with <tr> rows, inline <svg>) ends, or -1. */
function htmlElementEnd(text: string, at: number, name: string): number {
  if (name === 'table') {
    const close = text.indexOf('</table>', at);
    const row = text.slice(at, close < 0 ? at + 4000 : close).search(/<(tr|thead|tbody|td|th)[\s>]/i);
    return close >= 0 && row >= 0 ? close + '</table>'.length : -1;
  }
  return -1;
}

/**
 * Rewrites ChatGPT layout components as Markdown. Fenced code and inline code
 * spans are left untouched; so is any tag that is not a known component.
 */
export function genUiToMarkdown(text: string, resolve: RefResolver = () => undefined, sources: SourceLink[] = [], extra: Partial<Ctx> = {}): string {
  if (!hasGenUi(text)) return text;
  const ctx: Ctx = { resolve, sources, template: newTemplateState(), ...extra };
  return separateTables(mapOutsideCode(text, (prose) => convert(prose, ctx)));
}

/** A web image ChatGPT found for an <AsyncImage> tag. */
export interface WebImage {
  /** The picture, on images.openai.com. */
  src: string;
  /** What ChatGPT searched for: the alt text. */
  alt: string;
  title?: string;
  /** The page the picture was found on. */
  page?: string;
  /** The width ChatGPT showed it at, in CSS pixels (maxWidth="76px" for logos). */
  width?: number;
}

/** Expands the template, with <CodeBlock> bodies set aside so their braces stay code. */
function expand(src: string, state: TemplateState): string {
  const bodies: string[] = [];
  const masked = src.replace(
    /(<CodeBlock\b[^>]*[^/]>)([\s\S]*?)(?=<\/CodeBlock>)/g,
    (_m, open: string, body: string) => `${open}\u0001${bodies.push(body) - 1}\u0001`,
  );
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the placeholders inserted just above.
  return expandTemplate(masked, state).replace(/\u0001(\d+)\u0001/g, (_m, i) => bodies[Number(i)]);
}

/** A line straight after a table would be read as one more row of it. */
function separateTables(md: string): string {
  return md.replace(/^([ \t]*\|.*\|[ \t]*)\n(?=[ \t]*[^|\s])/gm, '$1\n\n');
}

interface Ctx {
  /** Values the answer's template declares. */
  template?: TemplateState;
  resolve: RefResolver;
  sources: SourceLink[];
  /** What ChatGPT resolved a tag to, by the id stampComponents put on it. */
  component?: (id: string) => ComponentResult | undefined;
  /** Every resolved component, for matching a tag by its content when no position is recorded. */
  results?: ComponentResult[];
  /** Registers a web image and returns the Markdown that stands for it. */
  image?: (img: WebImage) => string;
}

/** The `state` of an entry in metadata.model_dil_v2.appData.opGenui.componentResults. */
export interface ComponentResult {
  images?: Array<{ content_url?: string; url?: string; title?: string; image_search_query?: string }>;
  items?: Array<{ title?: string; url?: string; source_label?: string }>;
  url?: string;
  title?: string;
}

const STAMP = 'data-c2p';

/**
 * ChatGPT records what each <Cite>, <AsyncImage> and <Link> resolved to, keyed by the
 * tag's position in the text (metadata.genui_components[].start_index). Positions shift
 * once the text is edited, so this stamps an id attribute on each tag first; the
 * converter then reads the result by that id.
 */
export function stampComponents(
  text: string,
  meta: Record<string, any>,
): { text: string; lookup: (id: string) => ComponentResult | undefined; results: ComponentResult[] } {
  const comps: any[] = Array.isArray(meta?.genui_components) ? meta.genui_components : [];
  const results: Record<string, any> = meta?.model_dil_v2?.appData?.opGenui?.componentResults ?? {};
  const byId = new Map<string, ComponentResult>();
  let out = text;
  const sorted = comps
    .filter((c) => typeof c?.start_index === 'number' && typeof c?.component_resolution_id === 'string')
    .sort((a, b) => b.start_index - a.start_index);
  for (const [i, c] of sorted.entries()) {
    const state = results[c.component_resolution_id]?.state;
    if (!state || typeof state !== 'object') continue;
    // The index should point at the tag's "<"; allow a small drift.
    let at: number = c.start_index;
    if (out[at] !== '<') {
      const near = out.indexOf('<', Math.max(0, at - 3));
      if (near < 0 || near > at + 3) continue;
      at = near;
    }
    const m = /^<([A-Za-z][\w-]*)/.exec(out.slice(at));
    if (!m || !KNOWN.has(m[1])) continue;
    const id = `c${i}`;
    byId.set(id, state);
    out = `${out.slice(0, at + m[0].length)} ${STAMP}="${id}"${out.slice(at + m[0].length)}`;
  }
  const all = Object.values(results)
    .map((r) => r?.state)
    .filter((st): st is ComponentResult => !!st && typeof st === 'object');
  return { text: out, lookup: (id) => byId.get(id), results: all };
}

function resultOf(el: El, ctx: Ctx): ComponentResult | undefined {
  const id = el.attrs[STAMP];
  return typeof id === 'string' ? ctx.component?.(id) : undefined;
}

/** The images an <AsyncImage> or <AsyncImageGroup> resolved to, as Markdown placeholders. */
function images(el: El, ctx: Ctx): string {
  const queries = (Array.isArray(el.attrs.query) ? el.attrs.query : [el.attrs.query]).map(str).filter(Boolean);
  const query = queries[0] ?? '';
  // By recorded position when there is one; otherwise by the search query, which each found image keeps.
  const found =
    resultOf(el, ctx)?.images ?? (ctx.results ?? []).flatMap((r) => (r.images ?? []).filter((img) => queries.includes(str(img?.image_search_query))));
  const width = px(el.attrs.maxWidth) ?? px(el.attrs.width);
  const out: string[] = [];
  for (const img of found) {
    if (typeof img?.content_url !== 'string' || !/^https:\/\//.test(img.content_url)) continue;
    const md = ctx.image?.({ src: img.content_url, alt: query || str(img.title), title: str(img.title) || undefined, page: str(img.url) || undefined, width });
    if (md) out.push(md);
  }
  return out.join('\n\n');
}

/** "76px" or 76 as a number of pixels; percentages and other units mean no fixed size. */
function px(v: unknown): number | undefined {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/.exec(String(v ?? ''));
  return m ? Number(m[1]) : undefined;
}

/** Applies `fn` to the text between fenced code blocks; fences pass through. */
function mapOutsideCode(md: string, fn: (s: string) => string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let chunk: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (chunk.length) out.push(fn(chunk.join('\n')));
    chunk = [];
  };
  for (const line of lines) {
    const m = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fence) {
      out.push(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1].trim()) fence = null;
    } else if (m) {
      flush();
      fence = m[1];
      out.push(line);
    } else chunk.push(line);
  }
  flush();
  return out.join('\n');
}

function convert(prose: string, ctx: Ctx): string {
  // Hide inline code spans so a tag written inside `...` stays literal.
  const codes: string[] = [];
  const hide = (m: string) => `\u0000${codes.push(m) - 1}\u0000`;
  const masked = prose.replace(/(`+)[^`][\s\S]*?\1/g, hide);
  const root = parse(ctx.template ? expand(masked, ctx.template) : masked);
  let out = renderFlow(root.children, ctx, true);
  // Citations bring their own leading space; drop the one before them and any left at line ends.
  out = out
    .replace(/[ \t]+ \(\[/g, ' ([')
    .replace(/(\S) $/gm, '$1')
    .replace(/\n{3,}/g, '\n\n');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: NUL brackets the placeholders inserted above; it never occurs in chat text.
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i) => codes[Number(i)]);
}

function parse(text: string): El {
  const root: El = { kind: 'el', name: '#root', attrs: {}, children: [] };
  const stack: El[] = [root];
  let last = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    const [whole, closing, name, rawAttrs, selfClosing] = m;
    // Inline SVG drawings keep their own <text> elements: skip the whole element.
    if (!closing && /^svg$/i.test(name)) {
      const end = text.indexOf('</svg>', m.index);
      if (end >= 0) TAG.lastIndex = end + '</svg>'.length;
      continue;
    }
    if (!KNOWN.has(name)) continue;
    if (!closing) {
      const end = htmlElementEnd(text, m.index, name);
      if (end >= 0) {
        TAG.lastIndex = end;
        continue;
      }
    }
    const top = stack[stack.length - 1];
    if (m.index > last) top.children.push({ kind: 'text', text: text.slice(last, m.index) });
    last = m.index + whole.length;
    if (closing) {
      // Close the nearest open element of that name; a stray closing tag is dropped.
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
      continue;
    }
    const el: El = { kind: 'el', name, attrs: parseAttrs(rawAttrs), children: [] };
    top.children.push(el);
    if (!selfClosing && name !== 'divider' && name !== 'spacer' && name !== 'icon' && name !== 'favicon') stack.push(el);
  }
  if (last < text.length) stack[stack.length - 1].children.push({ kind: 'text', text: text.slice(last) });
  return root;
}

function parseAttrs(raw: string): Attrs {
  const attrs: Attrs = {};
  ATTR.lastIndex = 0;
  for (let m = ATTR.exec(raw); m; m = ATTR.exec(raw)) {
    const [, key, value] = m;
    if (value === undefined) attrs[key] = true;
    else if (value[0] === '"' || value[0] === "'") attrs[key] = decodeEntities(value.slice(1, -1));
    else if (value[0] === '{') {
      const inner = value.slice(1, -1).trim();
      try {
        attrs[key] = JSON.parse(inner);
      } catch {
        // JavaScript literals ({data:[{month:"Jul"}]}) are read too; other expressions keep their text.
        const read = attempt(inner, {});
        attrs[key] = read.ok ? read.value : { expr: inner };
      }
    } else attrs[key] = value;
  }
  return attrs;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

// ------------------------------------------------------------------ rendering

/** Template code ChatGPT evaluates on its side ({#each}, {/if}, {@html}, {item.x}): never run here. */
function stripTemplate(s: string): string {
  return s
    .replace(/\{[#/:@][^{}]*\}/g, '')
    .replace(/\{[A-Za-z_$][\w$.[\]'"]*\}/g, '')
    .replace(/[ \t]+\n/g, '\n');
}

/** Normalises a text run inside a component: drops template code and per-line indentation. */
function cleanText(s: string): string {
  return stripTemplate(s)
    .split('\n')
    .map((l) => l.trim())
    .join('\n');
}

/**
 * Lines inside a card are stacked on screen (a title over its subtitle), so they keep
 * their line breaks; Markdown would otherwise run them into one sentence.
 */
function stacked(text: string): string {
  const lines = text.split('\n');
  const structural = (l: string) => /^\s*([-*+]\s|\d{1,9}[.)]\s|#{1,6}\s|>|\|)/.test(l);
  return lines
    .map((l, i) => {
      const next = lines[i + 1];
      if (next === undefined || !l.trim() || !next.trim() || structural(next) || structural(l) || l.endsWith('\\')) return l;
      return `${l}\\`;
    })
    .join('\n');
}

/** Block-level rendering of a list of nodes, separated by blank lines. */
function renderFlow(nodes: Node[], ctx: Ctx, top = false): string {
  const parts: string[] = [];
  let inline = '';
  const flushInline = () => {
    const t = top ? inline : stacked(cleanText(inline).trim());
    if (t.trim()) parts.push(t);
    inline = '';
  };
  for (const n of nodes) {
    if (n.kind === 'text') {
      inline += n.text;
      continue;
    }
    if (isInline(n)) {
      inline += renderInline(n, ctx);
      continue;
    }
    if (top) {
      // Keep the prose around the component exactly as written.
      parts.push(inline.replace(/[ \t]*\n?$/, ''));
      inline = '';
    } else flushInline();
    const block = renderBlock(n, ctx).trim();
    if (block) parts.push(top ? `\n${block}\n` : block);
    if (top) inline = '\n';
  }
  flushInline();
  return top ? parts.join('\n') : parts.join('\n\n');
}

function isInline(n: Node): boolean {
  if (n.kind === 'text') return true;
  if (INLINE_TAGS.has(n.name)) {
    // A <text> holding blocks is a paragraph, not a span.
    return !n.children.some((c) => c.kind === 'el' && BLOCK_TAGS.has(c.name));
  }
  return false;
}

/** Collapses content to one line, for list items, table cells and row entries. */
function oneLine(nodes: Node[], ctx: Ctx, sep = ' — '): string {
  const pieces: string[] = [];
  for (const n of nodes) {
    if (n.kind === 'el' && !isInline(n)) {
      if (n.name === 'divider') continue;
      const inner = n.name === 'row' ? rowLine(n, ctx) : oneLine(n.children, ctx, sep);
      if (inner) pieces.push(n.name === 'title' ? bold(inner) : inner);
      continue;
    }
    const t = n.kind === 'text' ? cleanText(n.text) : renderInline(n, ctx);
    for (const line of t.split('\n')) if (line.trim()) pieces.push(line.trim());
  }
  return joinPieces(pieces, sep);
}

function joinPieces(pieces: string[], sep: string): string {
  // Inline punctuation and citations attach to the previous piece rather than starting a new one.
  const out: string[] = [];
  for (const p of pieces) {
    if (out.length && /^[,.;:!?)]/.test(p)) out[out.length - 1] += p;
    else out.push(p);
  }
  return out.join(sep);
}

/** A <row>: its entries side by side, as one line separated by middle dots. */
function rowLine(el: El, ctx: Ctx): string {
  const pieces: string[] = [];
  let buf = '';
  const flush = () => {
    for (const line of cleanText(buf).split('\n')) if (line.trim()) pieces.push(line.trim());
    buf = '';
  };
  for (const c of el.children) {
    if (c.kind === 'text') buf += c.text;
    else if (c.name === 'spacer' || c.name === 'favicon') flush();
    else if (isInline(c)) {
      const r = renderInline(c, ctx);
      // Badges, icons and links are entries of their own; citations attach to the text before them.
      if (/^ ?\(\[/.test(r) || c.name === 'Cite' || c.name === 'FileCite' || c.name === 'MemoryCite') buf += r;
      else {
        flush();
        if (r.trim()) pieces.push(r.trim());
      }
    } else {
      flush();
      const inner = c.name === 'row' ? rowLine(c, ctx) : oneLine(c.children, ctx);
      if (inner) pieces.push(c.name === 'title' ? bold(inner) : inner);
    }
  }
  flush();
  return joinPieces(pieces, ' · ');
}

const bold = (s: string) => (/^\*\*.*\*\*$/.test(s) ? s : `**${s}**`);

function hasBlockChildren(el: El): boolean {
  return el.children.some((c) => c.kind === 'el' && !isInline(c) && c.name !== 'divider');
}

function renderBlock(el: El, ctx: Ctx): string {
  const a = el.attrs;
  switch (el.name) {
    case 'divider':
      return '---';
    case 'title': {
      const t = oneLine(el.children, ctx, ' ');
      return t ? bold(t) : '';
    }
    case 'caption': {
      const t = oneLine(el.children, ctx, ' ');
      return t ? `*${t}*` : '';
    }
    case 'row': {
      // A picture beside text (a logo card): the picture, then the text as its own paragraphs.
      const pictures = el.children.filter((c): c is El => c.kind === 'el' && (c.name === 'AsyncImage' || c.name === 'Image' || c.name === 'AsyncImageGroup'));
      if (pictures.length) {
        const rest = el.children.filter((c) => !pictures.includes(c as El));
        return [pictures.map((p) => images(p, ctx)).join('\n\n'), renderFlow(rest, ctx)].filter((x) => x.trim()).join('\n\n');
      }
      // A row of cards reads better as a list; a row of words and badges as one line.
      const cards = el.children.filter((c) => c.kind === 'el' && CONTAINERS.has(c.name));
      if (cards.length >= 2) return bullets(cards as El[], ctx);
      return rowLine(el, ctx);
    }
    case 'grid':
    case 'list': {
      const items = el.children.filter((c): c is El => c.kind === 'el' && c.name !== 'divider');
      const loose = el.children.filter((c) => c.kind === 'text' && cleanText(c.text).trim());
      if (!items.length) return renderFlow(el.children, ctx);
      const list = bullets(items, ctx, el.name === 'list' && (a.ordered === true || a.type === 'ordered'));
      return loose.length ? `${renderFlow(loose, ctx)}\n\n${list}` : list;
    }
    case 'list-item':
      return bullets([el], ctx);
    case 'table':
      return table(el, ctx);
    case 'table-row':
      return `| ${el.children
        .filter((c): c is El => c.kind === 'el')
        .map((c) => cell(c, ctx))
        .join(' | ')} |`;
    case 'table-cell':
      return oneLine(el.children, ctx, ' ');
    case 'WritingBlock': {
      const body = renderFlow(el.children, ctx);
      const title = str(a.title);
      const quoted = body
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
      return title ? `**${title}**\n\n${quoted}` : quoted;
    }
    case 'CodeBlock': {
      const code = dedent(el.children.map((c) => (c.kind === 'text' ? c.text : '')).join('')).trim() || str(a.code);
      const fence = '`'.repeat(Math.max(3, longestRun(code, '`') + 1));
      return code ? `${fence}${str(a.language)}\n${code}\n${fence}` : '';
    }
    case 'Chart':
      return chart(a.content ?? a.spec ?? a.data);
    case 'AsyncImageGroup':
      return images(el, ctx);
    case 'LearningViz':
      return '';
    case 'button':
    case 'label':
      return '';
    case 'checkbox':
    case 'radio': {
      const label = str(a.label) || oneLine(el.children, ctx, ' ');
      return label ? `- [${a.checked === true || a.checked === 'true' ? 'x' : ' '}] ${label}` : '';
    }
    case 'radio-group':
    case 'segmented-control': {
      const options = (Array.isArray(a.options) ? a.options : []).map((o: any) =>
        typeof o === 'string' ? { label: o, value: o } : { label: str(o?.label) || str(o?.value), value: str(o?.value) },
      );
      const label = str(a.label);
      const chosen = str(a.value);
      let list: string;
      if (el.name === 'segmented-control')
        list = options
          .map((o) => o.label)
          .filter(Boolean)
          .join(' / ');
      else if (options.length) {
        list = options
          .filter((o) => o.label)
          .map((o) => `- [${o.value === chosen && chosen ? 'x' : ' '}] ${o.label}`)
          .join('\n');
      } else {
        list = el.children
          .filter((c): c is El => c.kind === 'el')
          .map((c) => renderBlock({ ...c, attrs: chosen && str(c.attrs.value) === chosen ? { ...c.attrs, checked: true } : c.attrs }, ctx))
          .filter(Boolean)
          .join('\n');
        if (!list) list = renderFlow(el.children, ctx);
      }
      return [label && `**${label}**`, list].filter(Boolean).join(el.name === 'segmented-control' ? ' ' : '\n\n');
    }
    case 'slider': {
      const label = str(a.label);
      const value = str(a.value);
      return label || value ? `${label ? `${label}: ` : ''}${value}` : '';
    }
    default:
      // box, col, grid-item, card and other containers: their content, paragraph by paragraph.
      return renderFlow(el.children, ctx);
  }
}

function bullets(items: El[], ctx: Ctx, ordered = false): string {
  return items
    .map((item, i) => {
      const marker = ordered ? `${i + 1}.` : '-';
      if (item.name === 'divider') return '';
      // A card with several blocks keeps them, indented under the bullet.
      const content = hasBlockChildren(item) && blockCount(item) > 2 ? renderFlow(item.children, ctx) : itemLine(item, ctx);
      if (!content.trim()) return '';
      const pad = ' '.repeat(marker.length + 1);
      const [first, ...rest] = content.split('\n');
      return [`${marker} ${first}`, ...rest.map((l) => (l ? pad + l : ''))].join('\n');
    })
    .filter(Boolean)
    .join('\n');
}

/** A card's text on one line, with its first title or bold run as the lead. */
function itemLine(item: El, ctx: Ctx): string {
  if (item.name === 'row') return rowLine(item, ctx);
  if (isInline(item)) return renderInline(item, ctx).trim();
  return oneLine(item.children, ctx);
}

function blockCount(el: El): number {
  return el.children.filter((c) => (c.kind === 'el' && !isInline(c)) || (c.kind === 'text' && cleanText(c.text).trim())).length;
}

function cell(el: El, ctx: Ctx): string {
  return oneLine(el.children, ctx, ' ').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function table(el: El, ctx: Ctx): string {
  const rows = el.children.filter((c): c is El => c.kind === 'el' && c.name === 'table-row');
  if (!rows.length) return renderFlow(el.children, ctx);
  const cells = rows.map((r) => r.children.filter((c): c is El => c.kind === 'el').map((c) => cell(c, ctx)));
  const width = Math.max(...cells.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill('')];
  const line = (r: string[]) => `| ${pad(r).join(' | ')} |`;
  return [line(cells[0]), `|${' --- |'.repeat(width)}`, ...cells.slice(1).map(line)].join('\n');
}

/** A chart spec ({data, xKey, series}) as a table of its numbers. */
function chart(spec: unknown): string {
  let s: any = spec;
  if (s && typeof s === 'object' && 'expr' in s) {
    try {
      s = JSON.parse(String(s.expr));
    } catch {
      return '';
    }
  }
  if (typeof s === 'string') {
    try {
      s = JSON.parse(s);
    } catch {
      return '';
    }
  }
  const data: any[] = Array.isArray(s?.data) ? s.data : [];
  if (!data.length || typeof data[0] !== 'object') return '';
  const xKey: string = s.xKey ?? Object.keys(data[0])[0];
  const series: string[] = Array.isArray(s.series)
    ? s.series.map((x: any) => (typeof x === 'string' ? x : (x?.key ?? x?.dataKey))).filter(Boolean)
    : Object.keys(data[0]).filter((k) => k !== xKey);
  const label = (k: string) => {
    const found = Array.isArray(s.series) ? s.series.find((x: any) => x?.key === k || x?.dataKey === k) : undefined;
    return String(found?.label ?? found?.name ?? k.charAt(0).toUpperCase() + k.slice(1));
  };
  const esc = (v: unknown) => String(v ?? '').replace(/\|/g, '\\|');
  const head = [xKey, ...series].map(label);
  const lines = [`| ${head.map(esc).join(' | ')} |`, `|${' --- |'.repeat(head.length)}`];
  for (const row of data) lines.push(`| ${[xKey, ...series].map((k) => esc(row?.[k])).join(' | ')} |`);
  const title = typeof s.title === 'string' && s.title.trim() ? `**${s.title.trim()}**\n\n` : '';
  return title + lines.join('\n');
}

function renderInline(el: Node, ctx: Ctx): string {
  if (el.kind === 'text') return el.text;
  const a = el.attrs;
  switch (el.name) {
    case 'text': {
      const inner = el.children.map((c) => renderInline(c, ctx)).join('');
      return stripTemplate(inner).replace(/\s*\n\s*/g, ' ');
    }
    case 'badge': {
      const t = stripTemplate(el.children.map((c) => renderInline(c, ctx)).join(''))
        .replace(/\s+/g, ' ')
        .trim();
      return t ? `\`${t.replace(/`/g, "'")}\`` : '';
    }
    case 'icon':
      return ICONS[str(a.name)] ?? '';
    case 'favicon':
    case 'spacer':
      return '';
    case 'Link': {
      // <Link ref="turn0search1" title="…"/> points at a search result; others carry a url.
      const byRef = typeof a.ref === 'string' ? ctx.resolve(a.ref) : undefined;
      const resolved = resultOf(el, ctx) ?? (ctx.results ?? []).find((r) => typeof r.url === 'string' && r.title !== undefined && r.title === a.title);
      const url = str(a.url) || str(a.href) || str(resolved?.url) || str(byRef?.url);
      const label =
        el.children
          .map((c) => renderInline(c, ctx))
          .join('')
          .trim() ||
        str(a.title) ||
        str(a.label) ||
        str(resolved?.title) ||
        url;
      return /^https?:\/\//.test(url) ? `[${label.replace(/[[\]]/g, '')}](${url})` : label;
    }
    case 'Cite': {
      // ChatGPT's own resolution first; the search results on record otherwise.
      const items = (resultOf(el, ctx)?.items ?? [])
        .filter((it) => typeof it?.url === 'string' && /^https?:\/\//.test(it.url))
        .map((it) => ({ title: str(it.title) || str(it.source_label) || String(it.url), url: String(it.url).replace(/[?&]utm_source=chatgpt\.com$/, '') }));
      if (items.length) return links(items, ctx);
      return cite([...(Array.isArray(a.refs) ? a.refs : []), ...(a.ref !== undefined ? [a.ref] : [])], ctx);
    }
    case 'FileCite': {
      const name = str(a.name);
      return name ? ` (*${name}*)` : '';
    }
    case 'MemoryCite':
      return '';
    case 'Entity': {
      const v = a.value;
      if (Array.isArray(v)) return str(v[1] ?? v[0]);
      if (typeof v === 'string') {
        try {
          const parsed = JSON.parse(v);
          if (Array.isArray(parsed)) return str(parsed[1] ?? parsed[0]);
        } catch {
          /* plain text */
        }
        return v;
      }
      return el.children.map((c) => renderInline(c, ctx)).join('');
    }
    case 'AsyncImage':
    case 'Image': {
      // A picture mid-sentence moves below its paragraph: the placeholder is a block of its own.
      const md = images(el, ctx);
      return md ? `\n\n${md}\n\n` : '';
    }
    default:
      return el.children.map((c) => renderInline(c, ctx)).join('');
  }
}

/** Citation chips become links to the cited pages, like ChatGPT's other citations. */
export function cite(refs: unknown[], ctx: Pick<Ctx, 'resolve' | 'sources'>): string {
  const found: SourceLink[] = [];
  for (const r of refs) {
    const hit = typeof r === 'string' ? ctx.resolve(r) : undefined;
    if (hit) found.push(hit);
  }
  return links(found, ctx);
}

function links(list: SourceLink[], ctx: Pick<Ctx, 'sources'>): string {
  const unique = list.filter((l, i) => list.findIndex((o) => o.url === l.url) === i);
  if (!unique.length) return '';
  ctx.sources.push(...unique);
  // One chip per site, as ChatGPT shows them: "valkey.io +1" rather than the same name twice.
  const bySite = new Map<string, SourceLink[]>();
  for (const l of unique) bySite.set(site(l), [...(bySite.get(site(l)) ?? []), l]);
  const chips = [...bySite].map(([name, ls]) => `[${name.replace(/[[\]]/g, '')}](${ls[0].url})${ls.length > 1 ? ` +${ls.length - 1}` : ''}`);
  return ` (${chips.join(', ')})`;
}

function site(l: SourceLink): string {
  try {
    return new URL(l.url).hostname.replace(/^www\./, '');
  } catch {
    return l.title;
  }
}

function dedent(s: string): string {
  const lines = s.replace(/^\n+/, '').split('\n');
  const indents = lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n');
}

function longestRun(s: string, ch: string): number {
  let best = 0;
  let run = 0;
  for (const c of s) {
    run = c === ch ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

// ------------------------------------------------------------------ references

/**
 * Builds a resolver for citation references from every message's metadata. ChatGPT
 * stores search results with a ref_id ({turn_index, ref_type, ref_index}, written
 * "turn0search3" in the text), in search_result_groups, content_references and the
 * newer component results. The walk is generic because the shapes change often.
 */
export function refIndex(metas: unknown[]): RefResolver {
  const map = new Map<string, SourceLink>();
  const add = (key: unknown, link: SourceLink) => {
    for (const k of refKeys(key)) if (!map.has(k)) map.set(k, link);
  };
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 12 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    const url = typeof o.url === 'string' && /^https?:\/\//.test(o.url) ? o.url.replace(/[?&]utm_source=chatgpt\.com$/, '') : undefined;
    if (url) {
      const link = { title: str(o.title) || str(o.attribution) || url, url };
      for (const k of ['ref_id', 'ref', 'refs', 'ref_ids', 'id']) if (o[k] !== undefined) add(o[k], link);
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  for (const m of metas) walk(m, 0);
  return (ref) => map.get(ref) ?? map.get(ref.replace(/^turn/, ''));
}

function refKeys(v: unknown): string[] {
  if (typeof v === 'string') return v.startsWith('turn') ? [v] : [];
  if (Array.isArray(v)) return v.flatMap(refKeys);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (o.turn_index !== undefined && o.ref_type !== undefined && o.ref_index !== undefined) {
      return [`turn${o.turn_index}${o.ref_type}${o.ref_index}`];
    }
  }
  return [];
}
