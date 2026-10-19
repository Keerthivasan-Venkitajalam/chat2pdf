export type Segment = { kind: 'text'; text: string } | { kind: 'code'; lang: string; text: string };

/**
 * Splits plain text on fenced code blocks (``` or ~~~). Used for user
 * messages, which are shown verbatim except for pasted code. An unclosed
 * fence runs to the end of the text, as it would in Markdown.
 */
export function splitFences(input: string): Segment[] {
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const out: Segment[] = [];
  let buf: string[] = [];
  let fence: { marker: string; lang: string } | null = null;

  const flushText = () => {
    const text = buf.join('\n').replace(/^\n+|\n+$/g, '');
    if (text.trim()) out.push({ kind: 'text', text });
    buf = [];
  };

  for (const line of lines) {
    if (!fence) {
      const open = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/.exec(line);
      if (open) {
        flushText();
        fence = { marker: open[1], lang: open[2] ?? '' };
      } else buf.push(line);
    } else {
      const close = new RegExp(`^ {0,3}${fence.marker[0] === '`' ? '`' : '~'}{${fence.marker.length},}\\s*$`);
      if (close.test(line)) {
        out.push({ kind: 'code', lang: fence.lang, text: buf.join('\n') });
        buf = [];
        fence = null;
      } else buf.push(line);
    }
  }
  if (fence) out.push({ kind: 'code', lang: fence.lang, text: buf.join('\n') });
  else flushText();
  return out;
}

/** A backtick fence longer than any run inside the code, so it can't close early. */
export function fenceFor(code: string): string {
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(Math.max(3, longest + 1));
}
