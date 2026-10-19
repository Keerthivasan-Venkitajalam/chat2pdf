import { describe, expect, it } from 'vitest';
import { nestHeadings, normalizeMath, parseMarkdown } from '../src/markdown/parse';
import { latexToTypst, tstr } from '../src/export/typst/emit';

describe('normalizeMath', () => {
  it('rewrites \\( \\) and \\[ \\] outside code', () => {
    const md = 'Inline \\(x^2\\) and `\\(not math\\)`\n\n\\[\na+b\n\\]\n\n```\n\\(code\\)\n```';
    const out = normalizeMath(md);
    expect(out).toContain('$$x^2$$');
    expect(out).toContain('`\\(not math\\)`');
    expect(out).toContain('$$\na+b\n$$');
    expect(out).toContain('```\n\\(code\\)\n```');
  });

  it('keeps display math inside list items', () => {
    const tree = parseMarkdown('1. First\n   \\[ x = 1 \\]\n2. Second');
    const list = tree.children[0] as any;
    expect(list.type).toBe('list');
    expect(list.children).toHaveLength(2);
    expect(list.children[0].children.some((c: any) => c.type === 'math')).toBe(true);
  });

  it('does not treat dollar amounts as math', () => {
    const tree = parseMarkdown('It costs $5 and $10.');
    expect(JSON.stringify(tree)).not.toContain('inlineMath');
  });
});

describe('tstr', () => {
  it('escapes everything Typst treats specially inside strings', () => {
    expect(tstr('a "b" \\c\nd\te')).toBe('"a \\"b\\" \\\\c\\nd\\te"');
    expect(tstr('# * _ $ @ < [ ] //')).toBe('"# * _ $ @ < [ ] //"');
    expect(tstr('bell\u0007')).toBe('"bell"');
  });
});

describe('latexToTypst', () => {
  it('converts common constructs', () => {
    expect(latexToTypst('\\frac{a}{b}')).toBe('a/b');
    expect(latexToTypst('\\mathbb{R}^n')).toBe('RR^n');
    expect(latexToTypst('\\boxed{x = 1}')).toMatch(/^#box\(.*\$x = 1\$\)$/);
    expect(latexToTypst('\\begin{align*} a &= b \\end{align*}')).toContain('&=');
  });
});

describe('nestHeadings', () => {
  const depths = (lines: string[], base?: number) => {
    const out: number[] = [];
    const walk = (n: any) => {
      if (n.type === 'heading') out.push(n.depth);
      for (const c of n.children ?? []) walk(c);
    };
    walk(nestHeadings(parseMarkdown(lines.join(String.fromCharCode(10, 10))), base));
    return out;
  };
  it('closes gaps and starts at the base level', () => {
    expect(depths(['### Plan', '##### Detail', '### Next'])).toEqual([1, 2, 1]);
    expect(depths(['## A', '#### B', '###### C', '### D'], 3)).toEqual([3, 4, 5, 4]);
    expect(depths(['# A', '## B', '### C'])).toEqual([1, 2, 3]);
  });
  it('never goes deeper than six', () => {
    expect(depths(['# 1', '## 2', '### 3', '#### 4', '##### 5', '###### 6'], 3)).toEqual([3, 4, 5, 6, 6, 6]);
  });
  it('reaches headings inside lists and quotes', () => {
    expect(depths(['> ### Quoted', '- ##### In a list'])).toEqual([1, 2]);
  });
});
