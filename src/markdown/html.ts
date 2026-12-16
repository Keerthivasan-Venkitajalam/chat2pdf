// Raw HTML inside chat answers (<br>, <sup>, <details>, HTML tables, <kbd>…). Markdown
// keeps it as opaque `html` nodes, which the exporters used to print as tag soup. This
// turns it into ordinary Markdown nodes so every format shows the content, formatted.
// Nothing is executed or loaded: scripts, styles and embeds are dropped.

import type { Element, Root as HastRoot } from 'hast';
import { fromHtml } from 'hast-util-from-html';
import { toMdast } from 'hast-util-to-mdast';
import type { Html, Nodes, Parent, PhrasingContent, Root, RootContent } from 'mdast';

/** Superscript and subscript are not in mdast; the exporters know these two extra node types. */
export interface Superscript extends Parent {
  type: 'superscript';
  children: PhrasingContent[];
}
export interface Subscript extends Parent {
  type: 'subscript';
  children: PhrasingContent[];
}

const DROP = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'noscript',
  'template',
  'head',
  'meta',
  'link',
  'title',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'video',
  'audio',
  'canvas',
]);
const PHRASING_PARENTS = new Set(['paragraph', 'heading', 'tableCell', 'emphasis', 'strong', 'delete', 'link', 'linkReference', 'superscript', 'subscript']);

/** Replaces every raw HTML node in the tree with the Markdown it stands for. */
export function resolveHtml(root: Root): Root {
  visit(root as Parent);
  return root;
}

function visit(parent: Parent) {
  if (!parent.children.some((c) => c.type === 'html') && !parent.children.some((c) => 'children' in c)) return;
  const phrasing = PHRASING_PARENTS.has(parent.type);
  parent.children = (phrasing ? inlineHtml(parent.children as PhrasingContent[]) : blockHtml(parent.children as RootContent[])) as typeof parent.children;
  for (const c of parent.children) if ('children' in c) visit(c as Parent);
}

// ------------------------------------------------------------------ blocks

function blockHtml(nodes: RootContent[]): RootContent[] {
  const out: RootContent[] = [];
  for (const n of nodes) {
    if (n.type !== 'html') {
      out.push(n);
      continue;
    }
    out.push(...htmlToBlocks(n.value));
  }
  return out;
}

/** Converts an HTML fragment to Markdown blocks. */
export function htmlToBlocks(html: string): RootContent[] {
  const value = html.trim();
  if (!value || /^<!--[\s\S]*-->$/.test(value)) return [];
  const tree = fromHtml(value, { fragment: true }) as HastRoot;
  clean(tree);
  const md = toMdast(tree, {
    handlers: {
      // <details><summary>Title</summary>…: the title as a bold lead paragraph.
      summary: (state, node) => {
        const children = state.all(node) as PhrasingContent[];
        return children.length ? { type: 'paragraph', children: [{ type: 'strong', children }] } : undefined;
      },
      sup: (state, node) => ({ type: 'superscript', children: state.all(node) }) as unknown as PhrasingContent,
      sub: (state, node) => ({ type: 'subscript', children: state.all(node) }) as unknown as PhrasingContent,
      kbd: (_state, node) => ({ type: 'inlineCode', value: textOf(node) }),
      mark: (state, node) => ({ type: 'strong', children: state.all(node) }) as unknown as PhrasingContent,
    },
  }) as Root;
  return md.children.filter((c) => !(c.type === 'paragraph' && !c.children.length));
}

function clean(node: HastRoot | Element) {
  node.children = node.children.filter((c) => {
    if (c.type === 'comment') return false;
    if (c.type === 'element' && DROP.has(c.tagName)) return false;
    if (c.type === 'element' && c.tagName === 'img') {
      const src = String(c.properties?.src ?? '');
      // Only real addresses and inline data; no tracking pixels or relative paths.
      return /^(https?:|data:image\/)/i.test(src);
    }
    return true;
  }) as typeof node.children;
  for (const c of node.children) if (c.type === 'element') clean(c);
}

function textOf(node: { children?: unknown[]; value?: unknown }): string {
  if (typeof node.value === 'string') return node.value;
  return (node.children ?? []).map((c) => textOf(c as typeof node)).join('');
}

// ------------------------------------------------------------------ inline

const OPEN = /^<([a-z][a-z0-9]*)\b([^>]*)>$/i;
const CLOSE = /^<\/([a-z][a-z0-9]*)\s*>$/i;
const SELF = /^<([a-z][a-z0-9]*)\b([^>]*?)\/?>$/i;
const VOID = new Set(['br', 'img', 'hr', 'wbr']);

/** Pairs inline tags (<b>…</b>, <sup>…</sup>, <a href>…</a>) split across text nodes. */
function inlineHtml(nodes: PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.type !== 'html') {
      out.push(n);
      continue;
    }
    const value = n.value.trim();
    // A whole inline element in one node: <img …>, <br>, <span>x</span> (micromark keeps some together).
    if (!OPEN.test(value) || VOID.has(OPEN.exec(value)![1].toLowerCase())) {
      if (CLOSE.test(value)) continue; // stray closing tag
      out.push(...wholeInline(value));
      continue;
    }
    const [, rawName, attrs] = OPEN.exec(value)!;
    const name = rawName.toLowerCase();
    // Find the matching close at this level.
    let depth = 0;
    let end = -1;
    for (let j = i + 1; j < nodes.length; j++) {
      const m = nodes[j];
      if (m.type !== 'html') continue;
      const v = m.value.trim();
      const o = OPEN.exec(v);
      const c = CLOSE.exec(v);
      if (o && o[1].toLowerCase() === name) depth++;
      else if (c && c[1].toLowerCase() === name) {
        if (depth === 0) {
          end = j;
          break;
        }
        depth--;
      }
    }
    if (end < 0) continue; // unclosed: drop the tag, keep what follows
    const inner = inlineHtml(nodes.slice(i + 1, end));
    out.push(...wrap(name, attrs, inner));
    i = end;
  }
  return out;
}

function wrap(name: string, attrs: string, children: PhrasingContent[]): PhrasingContent[] {
  if (!children.length) return [];
  switch (name) {
    case 'b':
    case 'strong':
    case 'mark':
      return [{ type: 'strong', children }];
    case 'i':
    case 'em':
    case 'cite':
    case 'var':
    case 'dfn':
      return [{ type: 'emphasis', children }];
    case 's':
    case 'del':
    case 'strike':
      return [{ type: 'delete', children }];
    case 'code':
    case 'kbd':
    case 'samp':
    case 'tt':
      return [{ type: 'inlineCode', value: children.map((c) => textOf(c as { children?: unknown[]; value?: unknown })).join('') }];
    case 'sup':
      return [{ type: 'superscript', children } as unknown as PhrasingContent];
    case 'sub':
      return [{ type: 'subscript', children } as unknown as PhrasingContent];
    case 'a': {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const url = href ? (href[1] ?? href[2] ?? href[3] ?? '') : '';
      return /^(https?:|mailto:)/i.test(url) ? [{ type: 'link', url, children }] : children;
    }
    default:
      // span, u, small, font, abbr, q, ins…: keep the content.
      return children;
  }
}

function wholeInline(value: string): PhrasingContent[] {
  if (/^<br\s*\/?>$/i.test(value)) return [{ type: 'break' }];
  if (/^<!--/.test(value)) return [];
  const self = SELF.exec(value);
  if (self && self[1].toLowerCase() !== 'img') return [];
  // Anything else (an <img>, or a complete element): parse it as HTML and keep its phrasing.
  const blocks = htmlToBlocks(value);
  return blocks.flatMap((b) => (b.type === 'paragraph' ? b.children : 'children' in b ? flattenPhrasing(b as Parent) : []));
}

function flattenPhrasing(node: Parent): PhrasingContent[] {
  return node.children.flatMap((c: Nodes) => (c.type === 'paragraph' ? c.children : 'children' in c ? flattenPhrasing(c as Parent) : [c as PhrasingContent]));
}

export type { Html };
