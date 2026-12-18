import { chatgpt } from './chatgpt/capture';
import { claude } from './claude/capture';
import { gemini } from './gemini/capture';
import { deepseek } from './deepseek/capture';
import { grok } from './grok/capture';
import { notebook } from './notebook/capture';
import { perplexity } from './perplexity/capture';
import type { SiteAdapter } from './types';

export const ADAPTERS: SiteAdapter[] = [chatgpt, claude, gemini, perplexity, grok, deepseek, notebook];

export function adapterFor(url: string | URL): SiteAdapter | undefined {
  const host = new URL(url).hostname.replace(/^www\./, '');
  return ADAPTERS.find((a) => a.hosts.includes(host));
}

export { CORE_MATCHES, MATCHES, OPTIONAL_ASSET_HOSTS, OPTIONAL_MATCHES, OPTIONAL_SITES, originsFor } from './sites';
