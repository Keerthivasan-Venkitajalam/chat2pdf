import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { mathFromMarkdown } from 'mdast-util-math';
import { gfm } from 'micromark-extension-gfm';
import { math } from 'micromark-extension-math';
import { resolveHtml } from './html';

/** Parses assistant Markdown (GFM + math) into an mdast tree. */
export function parseMarkdown(text: string): Root {
  const tree = fromMarkdown(normalizeMath(text), {
    // Single $ is left alone: in chat answers it is far more often currency.
    extensions: [gfm(), math({ singleDollarTextMath: false })],
    mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
  });
  // Raw HTML in an answer (<br>, <sup>, <details>, tables) becomes real formatting.
  return resolveHtml(tree);
}

/**
 * ChatGPT writes math as \( … \) and \[ … \]; micromark understands $$ … $$.
 * Rewrites the delimiters outside code fences and inline code spans.
 */
export function normalizeMath(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let chunk: string[] = [];
  let fence: string | null = null;
  const flush = () => {
    if (chunk.length) out.push(rewriteDelimiters(chunk.join('\n')));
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

function rewriteDelimiters(text: string): string {
  const codes: string[] = [];
  let s = text.replace(/(`+)[\s\S]*?\1/g, (m) => `\u0000${codes.push(m) - 1}\u0000`);

  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string, offset: number, whole: string) => {
    const lineStart = whole.lastIndexOf('\n', offset - 1) + 1;
    const indent = continuationIndent(whole.slice(lineStart, offset));
    const body = inner
      .trim()
      .split('\n')
      .map((l) => indent + l.trim())
      .join('\n');
    const before = whole.slice(lineStart, offset).trim() ? '\n' : '';
    return `${before}\n${indent}$$\n${body}\n${indent}$$\n`;
  });
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_m, inner: string) => `$$${inner.trim()}$$`);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: NUL brackets the placeholders inserted above; it never occurs in chat text.
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => codes[Number(i)]);
}

/** Indentation that keeps an inserted block inside the current list item or quote. */
function continuationIndent(linePrefix: string): string {
  const m = /^(\s*)((?:[-*+]|\d{1,9}[.)])\s+)?/.exec(linePrefix);
  if (!m) return '';
  return m[1] + ' '.repeat(m[2]?.length ?? 0);
}

/**
 * Renumbers heading depths so they nest without gaps, starting at `base`: an answer that
 * opens with ### and then uses ##### gets base and base + 1. Skipped levels break the
 * document outline for screen readers (and are an error under PDF/UA-1).
 */
export function nestHeadings(root: Root, base = 1): Root {
  const open: number[] = [];
  const visit = (node: { type: string; depth?: number; children?: unknown[] }) => {
    if (node.type === 'heading' && node.depth !== undefined) {
      while (open.length && open[open.length - 1] >= node.depth) open.pop();
      open.push(node.depth);
      node.depth = Math.min(base + open.length - 1, 6) as typeof node.depth;
    }
    for (const c of (node.children ?? []) as Array<typeof node>) visit(c);
  };
  visit(root);
  return root;
}
