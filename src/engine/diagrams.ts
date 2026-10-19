import type { Code, Parent, RootContent } from 'mdast';
import { parseMarkdown } from '../markdown/parse';
import type { Conversation } from '../model/types';

// Mermaid diagrams are drawn to SVG by Mermaid itself, in the export engine
// (an extension page with a DOM), then embedded like any other image: vector
// in PDF and HTML, rasterised for Word. Markdown keeps the source, which
// GitHub, Obsidian and most editors draw natively.

/** Every distinct Mermaid source in a conversation (trimmed). */
export function mermaidSources(conv: Conversation): string[] {
  const out = new Set<string>();
  const walk = (nodes: RootContent[]) => {
    for (const n of nodes) {
      if (n.type === 'code' && isMermaid((n as Code).lang)) out.add((n as Code).value.trim());
      if ('children' in n) walk((n as Parent).children as RootContent[]);
    }
  };
  for (const m of conv.messages) {
    for (const b of m.blocks) {
      if (b.type === 'code' && isMermaid(b.language)) out.add(b.code.trim());
      else if (b.type === 'document' && isMermaid(b.language)) out.add(b.content.trim());
      else if ((b.type === 'markdown' || b.type === 'reasoning') && /mermaid/i.test(b.text)) walk(parseMarkdown(b.text).children);
      else if (b.type === 'document' && !b.language && /mermaid/i.test(b.content)) walk(parseMarkdown(b.content).children);
    }
  }
  return [...out].filter(Boolean);
}

const isMermaid = (lang?: string | null) => (lang ?? '').trim().toLowerCase() === 'mermaid';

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

/**
 * Draws each Mermaid diagram and records it on the conversation
 * (conv.diagrams: source → SVG asset). Diagrams that fail to parse keep
 * their source. Browser-only.
 */
export async function drawDiagrams(conv: Conversation, mermaidUrl: string, fontUrl?: string): Promise<DiagramResult> {
  const sources = mermaidSources(conv);
  if (!sources.length) return { drawn: 0, failed: 0 };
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

  conv.diagrams ??= {};
  let drawn = 0;
  let failed = 0;
  for (const [i, source] of sources.entries()) {
    const id = `c2p-diagram-${i}`;
    try {
      const { svg } = await mermaid.render(id, source);
      if (!/<svg[\s>]/i.test(svg) || /aria-roledescription="error"/.test(svg)) throw new Error('syntax error');
      const sized = sizeSvg(svg);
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
