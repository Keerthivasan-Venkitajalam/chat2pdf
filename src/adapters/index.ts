import { chatgpt } from './chatgpt/capture';
import { claude } from './claude/capture';
import { gemini } from './gemini/capture';
import { deepseek } from './deepseek/capture';
import { grok } from './grok/capture';
import { perplexity } from './perplexity/capture';
import type { SiteAdapter } from './types';

export const ADAPTERS: SiteAdapter[] = [chatgpt, claude, gemini, perplexity, grok, deepseek];

export function adapterFor(url: string | URL): SiteAdapter | undefined {
  const host = new URL(url).hostname.replace(/^www\./, '');
  return ADAPTERS.find((a) => a.hosts.includes(host));
}

/** Content-script match patterns for every supported site. */
export const MATCHES = [
  'https://chatgpt.com/*',
  'https://chat.openai.com/*',
  'https://claude.ai/*',
  'https://gemini.google.com/*',
  'https://www.perplexity.ai/*',
  'https://perplexity.ai/*',
  'https://grok.com/*',
  'https://chat.deepseek.com/*',
];
