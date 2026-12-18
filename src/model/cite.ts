import { SOURCES, type Source } from './types';

// "Cite this chat": a reference for a conversation with an AI assistant, in the styles students
// are asked for. Formats follow the published guidance for generative AI: APA 7 (the company as
// author, the model as title, "[Large language model]"), MLA 9 (the prompt as title, the tool as
// container), Chicago 17 (a note naming the tool, the prompt, the company and the date), and a
// BibTeX @misc entry.

export type CiteStyle = 'apa' | 'mla' | 'chicago' | 'bibtex';

export const CITE_STYLES: Array<[CiteStyle, string]> = [
  ['apa', 'APA 7'],
  ['mla', 'MLA 9'],
  ['chicago', 'Chicago'],
  ['bibtex', 'BibTeX'],
];

/** Who makes each assistant: the author in a reference. */
export const MAKERS: Record<Source, string> = {
  chatgpt: 'OpenAI',
  claude: 'Anthropic',
  gemini: 'Google',
  perplexity: 'Perplexity AI',
  grok: 'xAI',
  deepseek: 'DeepSeek',
  notebook: 'Google',
};

export interface CiteInput {
  source: Source;
  title: string;
  url?: string;
  model?: string;
  /** When the conversation started (ISO 8601). */
  createdAt?: string;
  /** The first question, which MLA and Chicago quote. */
  firstPrompt?: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

/** A prompt shortened for quoting: one line, at most about 12 words. */
function shortPrompt(text: string | undefined, fallback: string): string {
  const one = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!one) return fallback;
  const words = one.split(' ');
  const short = words.slice(0, 12).join(' ');
  return words.length > 12 ? `${short.replace(/[.,;:!?]+$/, '')}…` : short.replace(/[.,;:]+$/, '');
}

export function citation(c: CiteInput, style: CiteStyle, accessed = new Date()): string {
  const maker = MAKERS[c.source];
  const tool = SOURCES[c.source].assistant;
  const when = c.createdAt && !Number.isNaN(new Date(c.createdAt).getTime()) ? new Date(c.createdAt) : accessed;
  const year = when.getFullYear();
  const month = MONTHS[when.getMonth()];
  const day = when.getDate();
  const version = `${c.model ? `${c.model}, ` : ''}${month.slice(0, 3)} ${day} version`;
  const url = c.url ?? '';
  const prompt = shortPrompt(c.firstPrompt, c.title);
  switch (style) {
    case 'apa':
      return `${maker}. (${year}). ${tool} (${version}) [Large language model]. ${url}`.trim();
    case 'mla':
      return `“${prompt}” prompt. ${tool}, ${c.model ? `${c.model} ` : ''}version, ${maker}, ${day} ${MLA_MONTHS[when.getMonth()]} ${year}, ${url.replace(/^https?:\/\//, '')}.`
        .replace(/, \.$/, '.')
        .trim();
    case 'chicago':
      return `${tool}${c.model ? ` (${c.model})` : ''}, response to “${prompt},” ${maker}, ${month} ${day}, ${year}${url ? `, ${url}` : ''}.`;
    case 'bibtex': {
      const key = `${maker.split(' ')[0].toLowerCase()}${year}${(c.title.match(/[A-Za-z]{3,}/)?.[0] ?? 'chat').toLowerCase()}`;
      const tex = (s: string) => s.replace(/([&%$#_{}])/g, '\\$1');
      const iso = accessed.toISOString().slice(0, 10);
      return [
        `@misc{${key},`,
        `  author = {{${tex(maker)}}},`,
        `  title = {${tex(tool)}: ${tex(c.title.replace(/\s+/g, ' ').trim())}},`,
        `  year = {${year}},`,
        ...(url ? [`  howpublished = {\\url{${url}}},`] : []),
        `  note = {${c.model ? `${tex(c.model)}. ` : ''}Conversation with a large language model. Accessed ${iso}}`,
        '}',
      ].join('\n');
    }
  }
}
