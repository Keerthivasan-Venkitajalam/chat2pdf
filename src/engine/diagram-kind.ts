/** Code blocks drawn as pictures: Mermaid diagrams and SVG images. */
export type DiagramKind = 'mermaid' | 'svg';

export function diagramKind(lang: string | null | undefined, code: string): DiagramKind | undefined {
  const l = (lang ?? '').trim().toLowerCase();
  if (l === 'mermaid' || l === 'mmd') return 'mermaid';
  // An SVG drawing: tagged svg, or xml/html whose only content is one <svg> element.
  const body = code
    .trim()
    .replace(/^<\?xml[^>]*\?>\s*/i, '')
    .replace(/^<!DOCTYPE[^>]*>\s*/i, '')
    .replace(/^<!--[\s\S]*?-->\s*/g, '');
  const oneSvg = /^<svg[\s>][\s\S]*<\/svg>$/i.test(body);
  if ((l === 'svg' || l === 'image/svg+xml') && oneSvg) return 'svg';
  if ((l === 'xml' || l === 'html' || l === '') && oneSvg) return 'svg';
  return undefined;
}
