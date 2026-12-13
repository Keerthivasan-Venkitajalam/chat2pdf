import { RateLimitError } from './adapters/types';
import type { Skipped } from './export/batch';
import type { ChatSummary, Conversation } from './model/types';

/** How long to wait when a site says "too many requests", per attempt. */
export const RATE_LIMIT_WAITS_S = [10, 30, 60];
/** A short pause between chats, so a batch doesn't hammer the site. */
const PAUSE_MS = 350;

export interface BatchSteps {
  capture: (chat: ChatSummary, report: (message: string, fraction?: number) => void) => Promise<Conversation>;
  render: (chat: ChatSummary, conv: Conversation, report: (message: string, fraction?: number) => void) => Promise<void>;
  report: (message: string, fraction?: number) => void;
  /** True once the user pressed Stop. */
  stopped: () => boolean;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Exports chats one after another. A chat that fails is skipped and reported, a rate limit
 * is waited out, and Stop ends the batch after the current chat with what is done so far.
 */
export async function runBatch(chats: ChatSummary[], steps: BatchSteps): Promise<{ done: number; skipped: Skipped[] }> {
  const { report, stopped, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = steps;
  const skipped: Skipped[] = [];
  let done = 0;

  for (const [i, chat] of chats.entries()) {
    if (stopped()) {
      for (const rest of chats.slice(i)) skipped.push({ chat: rest, reason: 'Stopped before this chat' });
      break;
    }
    if (i) await sleep(PAUSE_MS);
    const step = (message: string, fraction = 0) => report(`Chat ${i + 1} of ${chats.length}: ${message}`, ((i + fraction) / chats.length) * 0.97);
    try {
      let conv: Conversation | undefined;
      for (let attempt = 0; !conv; attempt++) {
        try {
          conv = await steps.capture(chat, step);
        } catch (e) {
          const wait = RATE_LIMIT_WAITS_S[attempt];
          if (!(e instanceof RateLimitError) || wait === undefined) throw e;
          // Count down in short sleeps so Stop still responds.
          for (let left = wait; left > 0 && !stopped(); left--) {
            step(`the site asked to slow down; trying again in ${left} s`);
            await sleep(1000);
          }
          if (stopped()) throw new Error('Stopped before this chat');
        }
      }
      await steps.render(chat, conv, step);
      done++;
    } catch (e) {
      skipped.push({ chat, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return { done, skipped };
}
