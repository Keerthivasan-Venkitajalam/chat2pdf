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

  const inline = (md: string): string[] => {
    const found: string[] = [];
    const walk = (n: any) => {
      if (n.type === 'inlineMath') found.push(n.value);
      for (const c of n.children ?? []) walk(c);
    };
    walk(parseMarkdown(md));
    return found;
  };

  it('reads formulas between single dollar signs, as Claude, DeepSeek and Grok write them', () => {
    expect(inline('Here $h_i$ is the rate of machine $i$, and $\\mu$ the limit; it runs in $O(n)$ or $O(n \\log n)$, with $n-1$ steps and $p^2$.')).toEqual([
      'h_i',
      'i',
      '\\mu',
      'O(n)',
      'O(n \\log n)',
      'n-1',
      'p^2',
    ]);
    expect(inline('**$x = 1$**, ($a+b$), $\\text{speed limit} = 3$')).toEqual(['x = 1', 'a+b', '\\text{speed limit} = 3']);
  });

  it('leaves prices, ranges and shell variables alone', () => {
    for (const md of [
      'From $5 to $10, or $5-$10, or $5k–$10k.',
      'US$5/A$7, and $5/month (vs. $7).',
      'Set $HOME and $PATH, or $HOME/$USER.',
      'It is $100K ARR$ or $MY_LONG_VARIABLE$.',
      'Escaped \\$x\\$ and `$x$` in code.',
    ]) {
      expect(inline(md), md).toEqual([]);
    }
  });

  it('sets $$ … $$ on its own line as a displayed formula, and inside a sentence as an inline one', () => {
    const tree = parseMarkdown('Before\n$$a = b$$\nafter $$c$$ it.\n\n- item\n\n  $$d$$');
    expect(tree.children.map((c) => c.type)).toEqual(['paragraph', 'math', 'paragraph', 'list']);
    expect((tree.children[3] as any).children[0].children.map((c: any) => c.type)).toEqual(['paragraph', 'math']);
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
