import type { Code, Parent, RootContent } from 'mdast';
import { parseMarkdown } from '../markdown/parse';
import type { Conversation } from '../model/types';
import { type DiagramKind, diagramKind } from './diagram-kind';

// Mermaid diagrams are drawn to SVG by Mermaid itself, in the export engine
// (an extension page with a DOM), then embedded like any other image: vector
// in PDF and HTML, rasterised for Word. Markdown keeps the source, which
// GitHub, Obsidian and most editors draw natively.

/** Every distinct diagram (Mermaid or SVG) in a conversation, by its trimmed source. */
export function diagramSources(conv: Conversation): Map<string, DiagramKind> {
  const out = new Map<string, DiagramKind>();
  const add = (lang: string | null | undefined, code: string) => {
    const kind = diagramKind(lang, code);
    if (kind && code.trim()) out.set(code.trim(), kind);
  };
  const walk = (nodes: RootContent[]) => {
    for (const n of nodes) {
      if (n.type === 'code') add((n as Code).lang, (n as Code).value);
      if ('children' in n) walk((n as Parent).children as RootContent[]);
    }
  };
  const mayHold = (t: string) => /mermaid|<svg|```|~~~/i.test(t);
  for (const m of conv.messages) {
    for (const b of m.blocks) {
      if (b.type === 'code') add(b.language, b.code);
      else if (b.type === 'document' && b.language) add(b.language, b.content);
      else if ((b.type === 'markdown' || b.type === 'reasoning') && mayHold(b.text)) walk(parseMarkdown(b.text).children);
      else if (b.type === 'document' && mayHold(b.content)) walk(parseMarkdown(b.content).children);
    }
  }
  return out;
}

/** Every distinct Mermaid source in a conversation (trimmed). */
export function mermaidSources(conv: Conversation): string[] {
  return [...diagramSources(conv)].filter(([, k]) => k === 'mermaid').map(([s]) => s);
}

/**
 * The PDF engine's SVG renderer has no HTML, so labels Mermaid writes as HTML
 * (<foreignObject>, e.g. in user-journey diagrams) become plain SVG text, centred in
 * their box and wrapped to its width.
 */
export function flattenForeignObjects(svg: string): string {
  return svg.replace(/<foreignObject\b([^>]*)>([\s\S]*?)<\/foreignObject>/gi, (_m, attrs: string, inner: string) => {
    const num = (name: string) => Number(new RegExp(`\\b${name}="(-?[\\d.]+)`).exec(attrs)?.[1] ?? 0);
    const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
    const text = inner
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
    const size = 14;
    const perLine = Math.max(4, Math.floor((w || 200) / (size * 0.55)));
    const lines: string[] = [];
    for (const para of text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        if (line && `${line} ${word}`.length > perLine) {
          lines.push(line);
          line = word;
        } else line = line ? `${line} ${word}` : word;
      }
      if (line) lines.push(line);
    }
    if (!lines.length) return '';
    const lh = size * 1.25;
    const top = y + h / 2 - ((lines.length - 1) * lh) / 2;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const tspans = lines.map((l, i) => `<tspan x="${x + w / 2}" y="${(top + i * lh).toFixed(1)}">${esc(l)}</tspan>`).join('');
    return `<text text-anchor="middle" dominant-baseline="central" font-family="Inter, sans-serif" font-size="${size}" fill="#333">${tspans}</text>`;
  });
}

/**
 * An SVG drawing from a chat, made safe to embed: no scripts, event handlers,
 * embedded HTML or links to other files. Returns undefined if it is not one SVG.
 */
export function cleanSvg(source: string): string | undefined {
  let svg = source
    .trim()
    .replace(/^<\?xml[^>]*\?>\s*/i, '')
    .replace(/<!DOCTYPE[^>]*>\s*/i, '');
  if (!/^(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) return undefined;
  svg = svg
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // External files would not load (and could track); in-document references (#id) stay.
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '');
  svg = flattenForeignObjects(svg);
  if (!/\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (/\sxlink:/.test(svg) && !/xmlns:xlink=/.test(svg)) svg = svg.replace(/<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  return svg;
}

/** Every distinct code-block language in a conversation (lower case). */
export function codeLanguages(conv: Conversation): string[] {
  const out = new Set<string>();
  const add = (lang?: string | null) => {
    const l = (lang ?? '').trim().toLowerCase();
    if (l) out.add(l);
  };
  const walk = (nodes: RootContent[]) => {
    for (const n of nodes) {
      if (n.type === 'code') add((n as Code).lang);
      if ('children' in n) walk((n as Parent).children as RootContent[]);
    }
  };
  for (const m of conv.messages) {
    for (const b of m.blocks) {
      if (b.type === 'code') add(b.language);
      else if (b.type === 'document') {
        if (b.language) add(b.language);
        else if (b.content.includes('```') || b.content.includes('~~~')) walk(parseMarkdown(b.content).children);
      } else if ((b.type === 'markdown' || b.type === 'reasoning') && (b.text.includes('```') || b.text.includes('~~~'))) walk(parseMarkdown(b.text).children);
    }
  }
  return [...out];
}

/**
 * Gives a Mermaid SVG an explicit pixel size (Mermaid emits width="100%"),
 * so it embeds at its natural size.
 */
export function sizeSvg(svg: string): { svg: string; width?: number; height?: number } {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0];
  const vb = tag && /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i.exec(tag);
  if (!tag || !vb) return { svg };
  const width = Math.ceil(Number(vb[1]));
  const height = Math.ceil(Number(vb[2]));
  const sized = tag
    .replace(/\s(width|height)="[^"]*"/gi, '')
    .replace(/\sstyle="[^"]*max-width[^"]*"/i, '')
    .replace(/^<svg/i, `<svg width="${width}" height="${height}"`);
  return { svg: svg.replace(tag, sized), width, height };
}

export interface DiagramResult {
  drawn: number;
  failed: number;
}

type MermaidApi = {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
};

let mermaidLoad: Promise<MermaidApi> | undefined;

/** The source redrawn top to bottom, for a left-to-right flowchart far wider than a page. */
export function topToBottom(source: string, size: { width?: number; height?: number }): string | undefined {
  if (!size.width || !size.height || size.width < 900 || size.width / size.height < 4.5) return undefined;
  const header = /^(\s*(?:(?:%%[^\n]*|---[\s\S]*?---)\s*)*(?:flowchart|graph)[ \t]+)LR\b/;
  return header.test(source) ? source.replace(header, '$1TB') : undefined;
}

/**
 * Draws each Mermaid diagram and records it on the conversation
 * (conv.diagrams: source → SVG asset). Diagrams that fail to parse keep
 * their source. Browser-only.
 */
export async function drawDiagrams(conv: Conversation, mermaidUrl: string, fontUrl?: string): Promise<DiagramResult> {
  const all = diagramSources(conv);
  let drawn = 0;
  let failed = 0;
  conv.diagrams ??= {};
  // SVG drawings need no engine: cleaned and embedded as they are.
  for (const [source, kind] of all) {
    if (kind !== 'svg') continue;
    const svg = cleanSvg(source);
    const sized = svg ? sizeSvg(svg) : undefined;
    if (!sized) {
      failed++;
      continue;
    }
    const assetId = `svg-${Object.keys(conv.diagrams).length}`;
    conv.assets[assetId] = {
      id: assetId,
      name: `${assetId}.svg`,
      mimeType: 'image/svg+xml',
      data: new TextEncoder().encode(sized.svg),
      width: sized.width,
      height: sized.height,
    };
    conv.diagrams[source] = assetId;
    drawn++;
  }
  const sources = [...all].filter(([, k]) => k === 'mermaid').map(([s]) => s);
  if (!sources.length) return { drawn, failed };
  mermaidLoad ??= (async () => {
    // Mermaid measures text with the page's fonts; load the one the PDF uses so boxes fit.
    if (fontUrl && typeof FontFace !== 'undefined') {
      try {
        const face = new FontFace('Inter', `url(${fontUrl})`);
        document.fonts.add(await face.load());
      } catch {
        // fall back to the system font for measuring
      }
    }
    const mermaid = ((await import(/* @vite-ignore */ mermaidUrl)) as { default: MermaidApi }).default;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      fontFamily: 'Inter, sans-serif',
      deterministicIds: true,
      // Plain SVG text instead of HTML labels: the PDF engine's SVG renderer has no HTML.
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      markdownAutoWrap: false,
    });
    return mermaid;
  })();
  const mermaid = await mermaidLoad;

  for (const [i, source] of sources.entries()) {
    const id = `c2p-diagram-${i}`;
    try {
      const { svg } = await mermaid.render(id, source);
      if (!/<svg[\s>]/i.test(svg) || /aria-roledescription="error"/.test(svg)) throw new Error('syntax error');
      let sized = sizeSvg(flattenForeignObjects(svg));
      const turned = topToBottom(source, sized);
      // A long left-to-right chain shrinks to unreadable text on a page; drawn downwards it keeps its size.
      if (turned) sized = sizeSvg(flattenForeignObjects((await mermaid.render(`${id}t`, turned)).svg));
      const assetId = `diagram-${i}`;
      conv.assets[assetId] = {
        id: assetId,
        name: `diagram-${i + 1}.svg`,
        mimeType: 'image/svg+xml',
        data: new TextEncoder().encode(sized.svg),
        width: sized.width,
        height: sized.height,
      };
      conv.diagrams[source] = assetId;
      drawn++;
    } catch {
      failed++;
    } finally {
      // Mermaid leaves a scratch element behind when a diagram fails.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  }
  return { drawn, failed };
}
