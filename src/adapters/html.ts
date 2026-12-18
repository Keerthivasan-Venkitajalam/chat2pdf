import TurndownService from 'turndown';

/**
 * Rendered chat HTML → Markdown, for sites read from the DOM. Keeps code
 * language, LaTeX source (from data-math attributes or KaTeX annotations)
 * and tables; drops buttons and icons.
 */
export function htmlToMarkdown(el: Element): string {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });

  td.remove(['button', 'script', 'style', 'mat-icon', 'svg' as any]);

  td.addRule('math', {
    filter: (node) => node.nodeType === 1 && (!!(node as Element).getAttribute('data-math') || (node as Element).classList?.contains('katex')),
    replacement: (_content, node) => {
      const e = node as Element;
      const tex = e.getAttribute('data-math') ?? e.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? e.textContent ?? '';
      const display = e.classList.contains('math-block') || e.classList.contains('katex-display') || e.tagName === 'DIV';
      return display ? `\n\n\\[${tex.trim()}\\]\n\n` : `\\(${tex.trim()}\\)`;
    },
  });

  // Gemini wraps code in <code-block> with the language in a decoration bar.
  td.addRule('codeBlock', {
    filter: (node) => node.nodeType === 1 && (node.nodeName === 'CODE-BLOCK' || (node.nodeName === 'PRE' && !!node.querySelector?.('code'))),
    replacement: (_content, node) => {
      const e = node as Element;
      const code = e.querySelector('code') ?? e.querySelector('pre') ?? e;
      const cls = code.getAttribute?.('class') ?? '';
      const label = e.querySelector('.code-block-decoration span') ?? e.querySelector('.code-block-decoration');
      const lang = /language-([\w+#-]+)/.exec(cls)?.[1] ?? label?.firstChild?.textContent?.trim().toLowerCase() ?? '';
      const text = (code.textContent ?? '').replace(/\n$/, '');
      const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      return `\n\n${fence}${lang.split(/\s/)[0]}\n${text}\n${fence}\n\n`;
    },
  });

  td.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => {
      const rows = [...(node as Element).querySelectorAll('tr')].map((tr) =>
        [...tr.querySelectorAll('th, td')].map((c) =>
          td
            .turndown(c as HTMLElement)
            .replace(/\n+/g, ' ')
            .replace(/\|/g, '\\|')
            .trim(),
        ),
      );
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return `\n\n${[line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n')}\n\n`;
    },
  });

  return td.turndown(el as HTMLElement).trim();
}
