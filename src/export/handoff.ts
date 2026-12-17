import { redactConversation } from '../model/redact';
import { type Block, type Conversation, SOURCES } from '../model/types';

// "Continue in another AI": the conversation as one compact Markdown message to paste into any
// assistant, for when a chat hits its length limit or a different model should take over.
// Reasoning, tool calls and images are left out (images are named), passwords and keys are hidden,
// and a long chat keeps its first question and as many of the latest messages as fit the budget.

export interface ContextPack {
  text: string;
  /** Rough token count (4 characters a token). */
  tokens: number;
  /** Messages left out to fit. */
  omitted: number;
}

/** About 100,000 tokens: fits current assistants' context windows with room for the answer. */
export const DEFAULT_BUDGET = 400_000;

function blockText(b: Block, conv: Conversation): string | undefined {
  switch (b.type) {
    case 'markdown':
    case 'text':
      return b.text.trim();
    case 'code':
      if (b.tool) return undefined;
      return `\`\`\`${b.language}\n${b.code.replace(/\n$/, '')}\n\`\`\``;
    case 'output':
      return b.tool ? undefined : `\`\`\`\n${b.text.replace(/\n$/, '')}\n\`\`\``;
    case 'image':
      return `[image: ${b.alt || b.caption || conv.assets[b.assetId]?.name || 'picture'}]`;
    case 'attachment':
      return `[attached file: ${b.name}]`;
    case 'document':
      return `**${b.title}**\n\n${b.content.trim()}`;
    case 'sources':
      return `Sources: ${b.items.map((s) => `${s.title} (${s.url})`).join('; ')}`;
    case 'reasoning':
    case 'notice':
      return undefined;
  }
}

export function contextPack(conv: Conversation, budget = DEFAULT_BUDGET, hideSecrets = true): ContextPack {
  const c = hideSecrets ? redactConversation(conv).conversation : conv;
  const site = SOURCES[c.source].assistant;
  const turns = c.messages
    .map((m) => {
      const body = m.blocks
        .map((b) => blockText(b, c))
        .filter(Boolean)
        .join('\n\n');
      return body ? `### ${m.role === 'user' ? 'Me' : site}\n\n${body}` : '';
    })
    .filter(Boolean);
  const head = [
    `I am continuing a conversation I had with ${site}${c.model ? ` (${c.model})` : ''}. Here it is, so you have the whole context. Carry on from where it ends: answer my last message if it has no answer yet, or wait for my next one. Keep the decisions, names and code already agreed.`,
    '',
    `## ${c.title.replace(/\s+/g, ' ').trim()}`,
    '',
  ].join('\n');
  // Keep the first question and the latest messages that fit.
  let kept = turns;
  let omitted = 0;
  const size = (list: string[]) => head.length + list.reduce((n, t) => n + t.length + 2, 0);
  if (size(turns) > budget && turns.length > 2) {
    const tail: string[] = [];
    let used = head.length + turns[0].length + 200;
    for (let k = turns.length - 1; k > 0; k--) {
      if (used + turns[k].length + 2 > budget) break;
      tail.unshift(turns[k]);
      used += turns[k].length + 2;
    }
    omitted = turns.length - 1 - tail.length;
    kept = [turns[0], ...(omitted ? [`*(${omitted} earlier message${omitted === 1 ? '' : 's'} left out to fit)*`] : []), ...tail];
  }
  const text = `${head}${kept.join('\n\n')}\n`;
  return { text, tokens: Math.ceil(text.length / 4), omitted };
}
