import type { Skipped } from './export/batch';
import type { ChatSummary, Conversation, ExportOptions } from './model/types';

// Message flow for one export:
//   popup ──start──▶ content script (captures on the chat site)
//   content ──ensure-engine──▶ background (Chrome: creates the offscreen document)
//   content ══port "c2p-export"══▶ engine (offscreen document, or the Firefox/Safari background page)
//   engine ──download──▶ background (chrome.downloads), or the file goes back to the page
//   content & offscreen ──progress──▶ popup (if open)
//
// Several chats at once use the same port: each chat is sent with its `chat` summary, the
// engine keeps the finished files and answers "collected", and "finish" saves them as one ZIP.

export const EXPORT_PORT = 'c2p-export';

export type RuntimeMessage =
  | { type: 'c2p:ping' }
  | { type: 'c2p:start'; options: ExportOptions }
  /** Renders the chat as a lean web page and answers with its HTML, for the clipboard. */
  | { type: 'c2p:copy'; options: ExportOptions }
  /** Captures the conversation and lists its messages (for choosing which to export). */
  | { type: 'c2p:outline' }
  /** The chat as one compact message to paste into another assistant. */
  | { type: 'c2p:handoff'; options: ExportOptions }
  /** What a reference to the chat needs (title, address, model, date, first question). */
  | { type: 'c2p:cite' }
  /** A page of the user's chats on this site, most recent first. */
  | { type: 'c2p:list'; cursor?: string }
  | { type: 'c2p:start-batch'; options: ExportOptions; chats: ChatSummary[] }
  /** Ends a batch after the current chat and saves what is done. */
  | { type: 'c2p:stop' }
  | { type: 'c2p:ensure-engine' }
  | { type: 'c2p:download'; url: string; filename: string }
  | { type: 'c2p:fetch-binary'; url: string }
  | { type: 'c2p:progress'; tabId?: number; jobId: string; message: string; fraction?: number; state: 'running' | 'done' | 'error' };

/** Port messages from the content script to the engine. Asset bytes travel as base64 chunks. */
export type PortIn =
  | { kind: 'begin'; jobId: string; options: ExportOptions; conversation: Conversation; chat?: ChatSummary }
  | { kind: 'asset'; id: string; mimeType: string; b64: string; last: boolean }
  | { kind: 'end' }
  | { kind: 'finish'; site: string; skipped: Skipped[] };

export type PortOut =
  | { kind: 'progress'; message: string; fraction?: number }
  /** The finished file, when the engine cannot save it itself (no downloads API). */
  | { kind: 'file'; filename: string; mimeType: string; b64: string; last: boolean }
  /** A chat of a batch is finished and kept for the ZIP. */
  | { kind: 'collected' }
  | { kind: 'done'; filename: string; notes: string[] }
  /** The export failed. In a batch, only this chat did. */
  | { kind: 'error'; message: string };

const CHUNK = 8 * 1024 * 1024;

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Splits bytes into base64 chunks small enough for extension messaging. */
export function* base64Chunks(bytes: Uint8Array): Generator<{ b64: string; last: boolean }> {
  if (!bytes.length) {
    yield { b64: '', last: true };
    return;
  }
  for (let i = 0; i < bytes.length; i += CHUNK) {
    yield { b64: toBase64(bytes.subarray(i, i + CHUNK)), last: i + CHUNK >= bytes.length };
  }
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
