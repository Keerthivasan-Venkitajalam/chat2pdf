import { describe, expect, it } from 'vitest';
import { genUiToMarkdown } from '../src/adapters/chatgpt/genui';
import { expandTemplate, newTemplateState } from '../src/adapters/chatgpt/template';
import { topToBottom } from '../src/engine/diagrams';

// The shapes ChatGPT writes, with made-up content.
const answer = `<box>
<title>Colour palette</title>
<row>
{#each [{c:"#172554",n:"Navy"},{c:"#2563EB",n:"Blue"}] as item}
  <col><box background={item.c}/><text>{item.n}</text><text>{item.c}</text></col>
{/each}
</row>
</box>

{@body const questions = [{q:"What does a cache do?",opts:["Stores data","Draws pages"],a:0,why:"It keeps results close."},{q:"Pick a metric",opts:["Uptime","Weight"],a:0,why:"Availability."}]}
{@body const [answers,setAnswers] = DIL.useState({})}
{@body const [submitted,setSubmitted] = DIL.useState(false)}
{@body const score = questions.reduce((n,q,i)=>n+(answers[i]===String(q.a)?1:0),0)}

<card>
<row><title>Knowledge check</title><badge>2 questions</badge></row>
<caption>{Object.keys(answers).length}/2 answered</caption>
{#each questions as q,i}
  <box>
    <text>**{i+1}. {q.q}**</text>
    <radio-group value={answers[i]} options={q.opts}/>
    {#if submitted}<text>{answers[i]===String(q.a)?"Correct":"Incorrect"}</text>{/if}
  </box>
{/each}
{#if submitted}<title>Score: {score}/2</title><text>{score===2?"Excellent":"Keep going"}</text>{/if}
<button onClick={() => setSubmitted(true)}>Submit answers</button>
</card>

{@body const [choice,setChoice] = DIL.useState("A")}
{@body const [extra,setExtra] = DIL.useState(true)}

<card>
<title>Choose what we build next</title>
<radio-group value={choice} onChange={setChoice}>
  <radio value="A" label="A – Simulator"/>
  <radio value="B" label="B – Study space"/>
</radio-group>
<checkbox checked={extra} label="Include visuals"/>
</card>

| Part | Purpose |
| --- | --- |
| SSL | Learn |
<title>Pipeline</title>`;

describe('template code in ChatGPT answers', () => {
  const md = genUiToMarkdown(answer);

  it('prints no code', () => {
    expect(md).not.toMatch(/\{[#/@:]|useState|DIL|=>|\{i\+1\}|\{score|Object\.keys/);
  });

  it('unrolls loops over values written in the answer', () => {
    for (const s of ['Navy', '#172554', 'Blue', '#2563EB']) expect(md).toContain(s);
  });

  it('prints a quiz with its questions, options and answers', () => {
    expect(md).toContain('**1. What does a cache do?**');
    expect(md).toContain('**2. Pick a metric**');
    expect(md).toContain('- [ ] Draws pages');
    expect(md).toContain('**Answer:** Stores data — It keeps results close.');
    expect(md).toContain('0/2 answered');
    // What only appears after pressing Submit stays out.
    expect(md).not.toMatch(/Incorrect|Score:|Keep going/);
  });

  it('keeps radio choices and ticks the starting one', () => {
    expect(md).toContain('- [x] A – Simulator');
    expect(md).toContain('- [ ] B – Study space');
    expect(md).toContain('- [x] Include visuals');
  });

  it('reads a chart written as a JavaScript literal', () => {
    const chart = genUiToMarkdown('<Chart content={{data:[{month:"Jul",users:4200}],xKey:"month",series:["users"]}}/>');
    expect(chart).toContain('| Month | Users |');
    expect(chart).toContain('| Jul | 4200 |');
  });

  it('keeps the line after a table out of the table', () => {
    expect(md).toMatch(/\| SSL \| Learn \|\n\n/);
  });

  it('leaves braces that are not the template alone, and code too', () => {
    const state = newTemplateState();
    expandTemplate('{@const i = 2}', state);
    expect(expandTemplate('{"a":1} {name} $x_{i}$ and {i + 1}', state)).toBe('{"a":1} {name} $x_{i}$ and 3');
    expect(genUiToMarkdown('<badge>x</badge>\n\n`{#each a as b}`\n\n```py\nf"{x}"\n```')).toContain('`{#each a as b}`');
  });

  it('never runs what a chat writes', () => {
    const state = newTemplateState();
    const out = expandTemplate('{@const a = [].constructor.constructor("return 1")()}{@const o = {__proto__: {x:1}}}{a}{o.x}', state);
    expect(out).toBe('');
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('wide diagrams', () => {
  it('are turned top to bottom only when too wide for a page', () => {
    expect(topToBottom('flowchart LR\n A-->B', { width: 1400, height: 90 })).toBe('flowchart TB\n A-->B');
    expect(topToBottom('%% note\ngraph LR\n A-->B', { width: 1400, height: 90 })).toContain('graph TB');
    expect(topToBottom('flowchart LR\n A-->B', { width: 500, height: 90 })).toBeUndefined();
    expect(topToBottom('sequenceDiagram\n A->>B: LR', { width: 1400, height: 90 })).toBeUndefined();
  });
});
