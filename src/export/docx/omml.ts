import { XMLParser } from 'fast-xml-parser';
import temml from 'temml';

// LaTeX → MathML (temml) → OMML, Word's native equation format, so formulas
// in the .docx stay editable in Word's equation editor.

type XNode = Record<string, any>;

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false });

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const NARY = new Set(['∑', '∏', '∐', '∫', '∬', '∭', '∮', '⋃', '⋂', '⋁', '⋀', '⨁', '⨂']);
const ACCENTS: Record<string, string> = {
  '^': '̂',
  ˆ: '̂',
  '~': '̃',
  '˜': '̃',
  '¯': '̅',
  '‾': '̅',
  '→': '⃗',
  '⃗': '⃗',
  '˙': '̇',
  '¨': '̈',
  ˇ: '̌',
  '˘': '̆',
  '´': '́',
  '`': '̀',
};

const tagOf = (n: XNode) => Object.keys(n).find((k) => k !== ':@') ?? '';
const kids = (n: XNode): XNode[] => (n[tagOf(n)] as XNode[]) ?? [];
const attrs = (n: XNode): Record<string, string> => n[':@'] ?? {};
const elements = (n: XNode) => kids(n).filter((c) => tagOf(c) !== '#text');
const textOf = (n: XNode): string => (tagOf(n) === '#text' ? String(n['#text']) : kids(n).map(textOf).join(''));

function run(text: string, style: 'italic' | 'plain' | 'text' = 'italic'): string {
  if (!text) return '';
  const rPr = style === 'plain' ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : style === 'text' ? '<m:rPr><m:nor/></m:rPr>' : '';
  return `<m:r>${rPr}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
}

const wrap = (tag: string, inner: string) => `<m:${tag}>${inner}</m:${tag}>`;
const e = (inner: string) => wrap('e', inner);

/** Converts a list of sibling MathML nodes, letting n-ary operators absorb their operand. */
function seq(nodes: XNode[]): string {
  const els = nodes.filter((c) => tagOf(c) !== '#text' || String(c['#text']).trim());
  let out = '';
  for (let i = 0; i < els.length; i++) {
    const n = els[i];
    const t = tagOf(n);
    if (['msubsup', 'munderover', 'msub', 'munder', 'msup', 'mover'].includes(t)) {
      const base = elements(n)[0];
      const op = base && tagOf(base) === 'mo' ? textOf(base).trim() : '';
      if (NARY.has(op)) {
        const [, a, b] = elements(n);
        const lower = ['msubsup', 'munderover', 'msub', 'munder'].includes(t) ? a : undefined;
        const upper = t === 'msubsup' || t === 'munderover' ? b : ['msup', 'mover'].includes(t) ? a : undefined;
        const operand = i + 1 < els.length ? convert(els[++i]) : '';
        const limLoc = t.startsWith('mu') || t.startsWith('mo') ? 'undOvr' : 'subSup';
        out +=
          `<m:nary><m:naryPr><m:chr m:val="${esc(op)}"/><m:limLoc m:val="${limLoc}"/>` +
          `${lower ? '' : '<m:subHide m:val="1"/>'}${upper ? '' : '<m:supHide m:val="1"/>'}</m:naryPr>` +
          `${wrap('sub', lower ? convert(lower) : '')}${wrap('sup', upper ? convert(upper) : '')}${e(operand)}</m:nary>`;
        continue;
      }
    }
    if (t === 'mo' && NARY.has(textOf(n).trim()) && i + 1 < els.length) {
      out += `<m:nary><m:naryPr><m:chr m:val="${esc(textOf(n).trim())}"/><m:subHide m:val="1"/><m:supHide m:val="1"/></m:naryPr><m:sub/><m:sup/>${e(convert(els[++i]))}</m:nary>`;
      continue;
    }
    out += convert(n);
  }
  return out;
}

function isFence(n: XNode | undefined): boolean {
  if (!n || tagOf(n) !== 'mo') return false;
  const a = attrs(n);
  return a.fence === 'true' || a.stretchy === 'true' || /^[()[\]{}|‖⟨⟩⌊⌋⌈⌉]$/.test(textOf(n).trim());
}

function convert(n: XNode): string {
  const t = tagOf(n);
  const c = elements(n);
  switch (t) {
    case '#text':
      return run(String(n['#text']).trim(), 'plain');
    case 'math':
    case 'semantics':
    case 'mstyle':
    case 'mpadded':
    case 'mrow': {
      const first = c[0];
      const last = c.at(-1);
      // temml draws oxed as a bordered mrow.
      if (/border/.test(attrs(n).style ?? '')) return `<m:borderBox>${e(seq(c))}</m:borderBox>`;
      if (t === 'mrow' && c.length >= 2 && isFence(first) && isFence(last)) {
        const beg = textOf(first!).trim();
        const end = textOf(last!).trim();
        return `<m:d><m:dPr><m:begChr m:val="${esc(beg)}"/><m:endChr m:val="${esc(end)}"/></m:dPr>${e(seq(c.slice(1, -1)))}</m:d>`;
      }
      return seq(t === 'semantics' ? c.slice(0, 1) : c);
    }
    case 'annotation':
    case 'annotation-xml':
    case 'mphantom':
      return '';
    case 'mi': {
      const s = textOf(n);
      const normal = attrs(n).mathvariant === 'normal' || s.length > 1;
      return run(s, normal ? 'plain' : 'italic');
    }
    case 'mn':
    case 'mo':
      return run(textOf(n), 'plain');
    case 'mtext':
    case 'ms':
      return run(textOf(n), 'text');
    case 'mspace':
      return run(' ', 'plain');
    case 'mfrac': {
      const noBar = attrs(n).linethickness === '0' || attrs(n).linethickness === '0px';
      return `<m:f>${noBar ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${wrap('num', convert(c[0]))}${wrap('den', convert(c[1]))}</m:f>`;
    }
    case 'msup':
      return `<m:sSup>${e(convert(c[0]))}${wrap('sup', convert(c[1]))}</m:sSup>`;
    case 'msub':
      return `<m:sSub>${e(convert(c[0]))}${wrap('sub', convert(c[1]))}</m:sSub>`;
    case 'msubsup':
      return `<m:sSubSup>${e(convert(c[0]))}${wrap('sub', convert(c[1]))}${wrap('sup', convert(c[2]))}</m:sSubSup>`;
    case 'msqrt':
      return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${e(seq(c))}</m:rad>`;
    case 'mroot':
      return `<m:rad>${wrap('deg', convert(c[1]))}${e(convert(c[0]))}</m:rad>`;
    case 'mover':
    case 'munder':
    case 'munderover': {
      const base = convert(c[0]);
      if (t === 'mover') {
        const mark = textOf(c[1]).trim();
        if (mark === '¯' || mark === '‾' || mark === '_') return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${e(base)}</m:bar>`;
        if (ACCENTS[mark] || attrs(n).accent === 'true') return `<m:acc><m:accPr><m:chr m:val="${esc(ACCENTS[mark] ?? mark)}"/></m:accPr>${e(base)}</m:acc>`;
        return `<m:limUpp>${e(base)}${wrap('lim', convert(c[1]))}</m:limUpp>`;
      }
      if (t === 'munder') return `<m:limLow>${e(base)}${wrap('lim', convert(c[1]))}</m:limLow>`;
      return `<m:limUpp>${e(`<m:limLow>${e(base)}${wrap('lim', convert(c[1]))}</m:limLow>`)}${wrap('lim', convert(c[2]))}</m:limUpp>`;
    }
    case 'mtable': {
      const rows = c.filter((r) => ['mtr', 'mlabeledtr'].includes(tagOf(r)));
      const cols = Math.max(1, ...rows.map((r) => elements(r).length));
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${cols}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>${rows
        .map((r) =>
          wrap(
            'mr',
            elements(r)
              .map((cell) => e(seq(kids(cell))))
              .join(''),
          ),
        )
        .join('')}</m:m>`;
    }
    case 'menclose':
      return `<m:borderBox>${e(seq(c))}</m:borderBox>`;
    default:
      return seq(kids(n));
  }
}

/** OMML for a LaTeX formula, or null if it can't be converted. */
export function latexToOmml(latex: string, display: boolean): string | null {
  try {
    const mathml = temml.renderToString(latex, { displayMode: display, throwOnError: true, annotate: false } as any);
    const doc = parser.parse(mathml) as XNode[];
    const math = doc.find((n) => tagOf(n) === 'math');
    if (!math) return null;
    const body = convert(math);
    if (!body) return null;
    const omath = `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${body}</m:oMath>`;
    return display
      ? `<m:oMathPara xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${omath}</m:oMathPara>`
      : omath;
  } catch {
    return null;
  }
}
