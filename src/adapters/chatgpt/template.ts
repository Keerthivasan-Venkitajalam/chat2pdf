// The small program inside some ChatGPT answers: `{@body const questions = [...]}`,
// `{#each questions as q, i}`, `{#if submitted}`, `{q.title}`. chatgpt.com runs it in the
// page; an export needs what it shows before anyone clicks. This reads the values with its
// own parser (nothing from the chat is ever executed), unrolls the loops, keeps the branch
// that matches the starting state, and writes a quiz's answers under its questions.

type Scope = Record<string, unknown>;

/** What the expansion knows, shared by every piece of one answer. */
export interface TemplateState {
  vars: Scope;
  /** Every name the answer declares, including those whose value cannot be worked out. */
  declared: Set<string>;
}

export const newTemplateState = (): TemplateState => ({ vars: Object.create(null), declared: new Set() });

const MAX_ITEMS = 500;

type Node =
  | { t: 'text'; s: string }
  | { t: 'expr'; s: string; attr: boolean; math: boolean }
  | { t: 'decl'; s: string }
  | { t: 'each'; list: string; item: string; index?: string; body: Node[] }
  | { t: 'if'; branches: Array<{ cond?: string; body: Node[] }> };

/** The index of the `}` that closes the `{` at `at`, stepping over strings; -1 if there is none. */
function closing(src: string, at: number): number {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      // A lone apostrophe in prose is not the start of a string.
      if (src[j] === c) i = j;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

function parseTemplate(src: string): Node[] {
  const root: Node[] = [];
  const stack: Array<{ node: Extract<Node, { t: 'each' | 'if' }> | null; out: Node[] }> = [{ node: null, out: root }];
  const out = () => stack[stack.length - 1].out;
  let last = 0;
  for (let at = src.indexOf('{'); at >= 0; at = src.indexOf('{', at + 1)) {
    const end = closing(src, at);
    if (end < 0) continue;
    const inner = src.slice(at + 1, end).trim();
    if (at > last) out().push({ t: 'text', s: src.slice(last, at) });
    last = end + 1;
    const before = src.slice(Math.max(0, at - 16), at);
    // Braces inside this tag belong to it; the search goes on after it.
    at = end;
    const top = stack[stack.length - 1].node;
    const each = /^#each\s+([\s\S]+?)\s+as\s+([A-Za-z_$][\w$]*)(?:\s*,\s*([A-Za-z_$][\w$]*))?\s*(?:\([\s\S]*\))?$/.exec(inner);
    const cond = /^#if\s+([\s\S]+)$/.exec(inner);
    const elif = /^:else\s+if\s+([\s\S]+)$/.exec(inner);
    if (each) {
      const node: Node = { t: 'each', list: each[1], item: each[2], index: each[3], body: [] };
      out().push(node);
      stack.push({ node, out: node.body });
    } else if (cond) {
      const node: Node = { t: 'if', branches: [{ cond: cond[1], body: [] }] };
      out().push(node);
      stack.push({ node, out: node.branches[0].body });
    } else if ((elif || inner === ':else') && top?.t === 'if') {
      const body: Node[] = [];
      top.branches.push({ cond: elif?.[1], body });
      stack[stack.length - 1].out = body;
    } else if ((inner === '/each' && top?.t === 'each') || (inner === '/if' && top?.t === 'if')) stack.pop();
    else if (/^@(body|const)\s/.test(inner)) out().push({ t: 'decl', s: inner.replace(/^@(body|const)\s+/, '') });
    // Other block tags ({#key}, {:then}, {@render}) go; what they surround stays.
    else if (/^(#|\/[a-z]|:[a-z]|@)/.test(inner)) continue;
    else out().push({ t: 'expr', s: inner, attr: before.endsWith('='), math: /([_^]|\\[A-Za-z]+(\{[^{}]*\})?)$/.test(before) });
  }
  if (last < src.length) out().push({ t: 'text', s: src.slice(last) });
  return root;
}

// ------------------------------------------------------------------ values

class Unknown extends Error {}

const TOKEN =
  /\s+|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.)*`)|(\d+(?:\.\d+)?)|([A-Za-z_$][\w$]*)|(===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|=>|\.\.\.|[-+*/%<>!?:.,()[\]{}])/y;

type Token = { k: 'str' | 'num' | 'id' | 'op'; v: string };

function tokens(src: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const m = TOKEN.exec(src);
    if (!m) throw new Unknown();
    if (m[1] !== undefined) out.push({ k: 'str', v: m[1] });
    else if (m[2] !== undefined) out.push({ k: 'num', v: m[2] });
    else if (m[3] !== undefined) out.push({ k: 'id', v: m[3] });
    else if (m[4] !== undefined) out.push({ k: 'op', v: m[4] });
  }
  return out;
}

const unquote = (s: string): string =>
  s.slice(1, -1).replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) => {
    if (c.length > 1) return String.fromCharCode(Number.parseInt(c.slice(1), 16));
    return ({ n: '\n', t: '\t', r: '' } as Record<string, string>)[c] ?? c;
  });

/** Reads an expression made of literals, names, property access and the usual operators. */
function evaluate(src: string, vars: Scope): unknown {
  const list = tokens(src);
  let i = 0;
  let depth = 0;
  const peek = () => (list[i]?.k === 'op' ? list[i].v : undefined);
  const eat = (v: string) => {
    if (peek() !== v) return false;
    i++;
    return true;
  };
  const need = (v: string) => {
    if (!eat(v)) throw new Unknown();
  };
  const own = (o: unknown, key: unknown): unknown => {
    if (o === null || o === undefined) throw new Unknown();
    const k = String(key);
    if ((Array.isArray(o) || typeof o === 'string') && k === 'length') return o.length;
    return typeof o === 'object' && Object.hasOwn(o as object, k) ? (o as Scope)[k] : undefined;
  };

  const primary = (): unknown => {
    const tok = list[i++];
    if (!tok) throw new Unknown();
    if (tok.k === 'str') return unquote(tok.v);
    if (tok.k === 'num') return Number(tok.v);
    if (tok.k === 'id') {
      if (tok.v === 'true') return true;
      if (tok.v === 'false') return false;
      if (tok.v === 'null') return null;
      if (tok.v === 'undefined') return undefined;
      if (tok.v === 'String' || tok.v === 'Number') {
        need('(');
        const v = expression();
        need(')');
        return tok.v === 'String' ? String(v) : Number(v);
      }
      if (tok.v === 'Object') {
        need('.');
        const fn = list[i++]?.v;
        need('(');
        const v = expression();
        need(')');
        if (!v || typeof v !== 'object' || (fn !== 'keys' && fn !== 'values')) throw new Unknown();
        return fn === 'keys' ? Object.keys(v) : Object.values(v);
      }
      if (!(tok.v in vars)) throw new Unknown();
      return vars[tok.v];
    }
    if (tok.v === '(') {
      const v = expression();
      need(')');
      return v;
    }
    if (tok.v === '[') {
      const a: unknown[] = [];
      while (!eat(']')) {
        a.push(expression());
        if (!eat(',')) {
          need(']');
          break;
        }
      }
      return a;
    }
    if (tok.v === '{') {
      const o: Scope = {};
      while (!eat('}')) {
        const key = list[i++];
        if (!key || key.k === 'op') throw new Unknown();
        const name = key.k === 'str' ? unquote(key.v) : key.v;
        // Never let a chat's own keys reach the object's prototype.
        const value = eat(':') ? expression() : evaluate(name, vars);
        if (name !== '__proto__') o[name] = value;
        if (!eat(',')) {
          need('}');
          break;
        }
      }
      return o;
    }
    if (tok.v === '!') return !unary();
    if (tok.v === '-') return -Number(unary());
    throw new Unknown();
  };
  const unary = (): unknown => {
    if (++depth > 60) throw new Unknown();
    let v = primary();
    for (;;) {
      if (eat('.') || eat('?.')) {
        const name = list[i++];
        if (name?.k !== 'id') throw new Unknown();
        v = own(v, name.v);
      } else if (eat('[')) {
        const key = expression();
        need(']');
        v = own(v, key);
      } else break;
    }
    depth--;
    return v;
  };
  const LEVELS = [['??'], ['||'], ['&&'], ['===', '!==', '==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
  const binary = (level: number): unknown => {
    if (level === LEVELS.length) return unary();
    let a: any = binary(level + 1);
    for (let op = peek(); op && LEVELS[level].includes(op); op = peek()) {
      i++;
      const b: any = binary(level + 1);
      if (op === '??') a = a ?? b;
      else if (op === '||') a = a || b;
      else if (op === '&&') a = a && b;
      else if (op === '===' || op === '==') a = a === b;
      else if (op === '!==' || op === '!=') a = a !== b;
      else if (op === '<') a = a < b;
      else if (op === '>') a = a > b;
      else if (op === '<=') a = a <= b;
      else if (op === '>=') a = a >= b;
      else if (op === '+') a = a + b;
      else if (op === '-') a = a - b;
      else if (op === '*') a = a * b;
      else if (op === '/') a = a / b;
      else a = a % b;
    }
    return a;
  };
  const expression = (): unknown => {
    const test = binary(0);
    if (!eat('?')) return test;
    // Only the side that is taken has to be readable.
    const a = expression();
    need(':');
    const b = expression();
    return test ? a : b;
  };
  const value = expression();
  if (i < list.length) throw new Unknown();
  return value;
}

export function attempt(src: string, vars: Scope): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: evaluate(src, vars) };
  } catch {
    return { ok: false };
  }
}

/** True when the expression mentions a name the answer itself declares or loops over. */
function refers(src: string, state: TemplateState, vars: Scope): boolean {
  try {
    const list = tokens(src);
    return list.some((t, k) => t.k === 'id' && list[k - 1]?.v !== '.' && (state.declared.has(t.v) || t.v in vars));
  } catch {
    return [...state.declared].some((n) => new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(src));
  }
}

// ------------------------------------------------------------------ output

function declare(source: string, state: TemplateState): void {
  // `const x = …`, or `const [x, setX] = DIL.useState(…)`: the starting value.
  const m = /^(?:const|let|var)?\s*(?:\[\s*([A-Za-z_$][\w$]*)\s*(?:,\s*([A-Za-z_$][\w$]*)\s*)?\]|([A-Za-z_$][\w$]*))\s*=\s*([\s\S]+?);?$/.exec(source.trim());
  if (!m) return;
  const name = m[1] ?? m[3];
  state.declared.add(name);
  if (m[2]) state.declared.add(m[2]);
  const hook = /^(?:[A-Za-z_$][\w$]*\.)?useState\s*\(([\s\S]*)\)$/.exec(m[4]);
  const value = attempt(hook ? hook[1] || 'undefined' : m[4], state.vars);
  if (value.ok) state.vars[name] = value.value;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

/** A quiz entry's right answer and why, to print under the question it belongs to. */
function answerKey(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const o = item as Scope;
  const options = o.opts ?? o.options ?? o.choices;
  const answer = o.a ?? o.answer ?? o.correct;
  if (!(o.q ?? o.question) || !Array.isArray(options) || answer === undefined) return '';
  const right = typeof answer === 'number' ? options[answer] : answer;
  const label = text(right) || text((right as Scope | undefined)?.label);
  if (!label) return '';
  const why = text(o.why ?? o.explanation ?? o.reason);
  return `\n\n**Answer:** ${label}${why ? ` — ${why}` : ''}\n\n`;
}

function render(nodes: Node[], state: TemplateState, vars: Scope, depth: number): string {
  if (depth > 12) return '';
  let out = '';
  for (const n of nodes) {
    if (n.t === 'text') out += n.s;
    else if (n.t === 'decl') declare(n.s, state);
    else if (n.t === 'expr') {
      const written = `{${n.s}}`;
      if (n.math || !refers(n.s, state, vars)) out += written;
      else {
        const r = attempt(n.s, vars);
        // Inside an attribute (label={o}) the value stays an attribute value.
        if (n.attr) out += r.ok && r.value !== undefined ? `{${JSON.stringify(r.value)}}` : written;
        else out += r.ok ? text(r.value) : '';
      }
    } else if (n.t === 'if') {
      let taken: Node[] | undefined;
      for (const b of n.branches) {
        const r = b.cond === undefined ? { ok: true as const, value: true } : attempt(b.cond, vars);
        // A condition that cannot be read keeps its content rather than losing it.
        if (!r.ok || r.value) {
          taken = b.body;
          break;
        }
      }
      if (taken) out += render(taken, state, vars, depth + 1);
    } else {
      const list = attempt(n.list, vars);
      state.declared.add(n.item);
      if (n.index) state.declared.add(n.index);
      // A list that cannot be read: the fixed words of its entry still show, once.
      if (!list.ok || !Array.isArray(list.value)) {
        out += render(n.body, state, vars, depth + 1);
        continue;
      }
      for (const [k, item] of list.value.slice(0, MAX_ITEMS).entries()) {
        const inner: Scope = Object.create(vars);
        inner[n.item] = item;
        if (n.index) inner[n.index] = k;
        const body = render(n.body, state, inner, depth + 1);
        const key = answerKey(item);
        // Entries are paragraphs of their own, so one does not run into the next.
        out += `${body.replace(/\s+$/, '')}${key}${body.includes('\n') ? '\n\n' : ''}`;
      }
    }
  }
  return out;
}

/** Writes out what the answer's template shows when it first appears. */
export function expandTemplate(src: string, state: TemplateState): string {
  if (!/\{\s*[#@]/.test(src) && !state.declared.size) return src;
  return render(parseTemplate(src), state, state.vars, 0);
}
