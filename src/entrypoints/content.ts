import { adapterFor, CORE_MATCHES } from '@/adapters';
import { base64Chunks, concatBytes, EXPORT_PORT, fromBase64, type PortIn, type PortOut, type RuntimeMessage } from '@/messaging';
import { runBatch } from '@/batch';
import { CONSENT_NEEDED, hasConsent } from '@/consent';
import type { Skipped } from '@/export/batch';
import { contextPack } from '@/export/handoff';
import { pickLocale, setLocale, tm } from '@/i18n';
import type { CiteInput } from '@/model/cite';
import { filterConversation, messagePreview } from '@/model/filter';
import { DEFAULT_OPTIONS, SOURCES, type ChatSummary, type Conversation, type ExportOptions } from '@/model/types';

// End-to-end builds only (VITE_C2P_E2E=1): lets a test page start an export and
// watch progress, for browsers whose automation can't open extension pages.
// Release builds compile this out.
const E2E = (import.meta.env as Record<string, string | undefined>).VITE_C2P_E2E === '1';

// Declared for the sites asked for at install. The background registers the same script for each
// optional site once it is allowed (see syncSiteScripts).
export default defineContentScript({
  matches: CORE_MATCHES,
  runAt: 'document_idle',
  main() {
    // The popup may inject this script into tabs opened before installation.
    const w = window as unknown as { __chat2pdf?: boolean };
    if (w.__chat2pdf) return;
    w.__chat2pdf = true;
    setLocale(pickLocale(navigator.languages ?? [navigator.language]));

    browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
      const msg = raw as RuntimeMessage;
      if (msg.type === 'c2p:ping') {
        const adapter = adapterFor(location.href);
        sendResponse({
          ok: true,
          site: adapter ? SOURCES[adapter.source].name : undefined,
          experimental: !!adapter?.experimental,
          conversation: !!adapter?.conversationId(new URL(location.href)),
          list: !!adapter?.list,
          busy: !!running,
          job: running,
          batch: !!running && batchRunning,
        });
      } else if (msg.type === 'c2p:stop') {
        stopRequested = true;
        sendResponse({ ok: true });
      } else if (
        msg.type === 'c2p:outline' ||
        msg.type === 'c2p:handoff' ||
        msg.type === 'c2p:cite' ||
        msg.type === 'c2p:start' ||
        msg.type === 'c2p:copy' ||
        msg.type === 'c2p:list' ||
        msg.type === 'c2p:start-batch'
      ) {
        hasConsent().then((agreed) => (agreed ? read(msg, sendResponse) : sendResponse({ ok: false, error: CONSENT_NEEDED })));
        return true;
      }
      return false;
    });

    /** The requests that read chats. */
    const read = (msg: RuntimeMessage, sendResponse: (response: unknown) => void) => {
      if (msg.type === 'c2p:outline') {
        captureCached(() => {}).then(
          (conv) =>
            sendResponse({
              ok: true,
              messages: conv.messages.map((m) => ({
                id: m.id,
                role: m.role,
                label: m.role === 'user' ? 'You' : SOURCES[conv.source].assistant,
                preview: messagePreview(m, 90),
              })),
            }),
          (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
        );
      } else if (msg.type === 'c2p:handoff') {
        captureCached(() => {}, !msg.options.messageIds?.length).then(
          (conv) => {
            const pack = contextPack(
              filterConversation(conv, { ...msg.options, includeReasoning: false, includeToolCalls: false }),
              undefined,
              msg.options.hideSecrets !== false,
            );
            sendResponse({ ok: true, ...pack, incomplete: conv.incomplete });
          },
          (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
        );
      } else if (msg.type === 'c2p:cite') {
        captureCached(() => {}).then(
          (conv) => {
            const first = conv.messages.find((m) => m.role === 'user')?.blocks.find((b) => b.type === 'text' || b.type === 'markdown') as
              | { text: string }
              | undefined;
            const cite: CiteInput = {
              source: conv.source,
              title: conv.title,
              url: conv.url,
              model: conv.model ?? conv.messages.find((m) => m.model)?.model,
              createdAt: conv.createdAt ?? conv.messages[0]?.createdAt,
              firstPrompt: first?.text,
            };
            sendResponse({ ok: true, cite });
          },
          (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
        );
      } else if (msg.type === 'c2p:copy') {
        copyChat(msg.options).then(
          (html) => sendResponse({ ok: true, html }),
          (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
        );
      } else if (msg.type === 'c2p:start') {
        if (running) sendResponse({ ok: false, error: 'An export is already running in this tab.', jobId: running });
        else sendResponse({ ok: true, jobId: startExport(msg.options) });
      } else if (msg.type === 'c2p:list') {
        const list = adapterFor(location.href)?.list;
        if (!list) sendResponse({ ok: false, error: 'This site has no chat list to read.' });
        else {
          list(msg.cursor).then(
            (page) => sendResponse({ ok: true, ...page }),
            (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
          );
        }
      } else if (msg.type === 'c2p:start-batch') {
        if (running) sendResponse({ ok: false, error: 'An export is already running in this tab.', jobId: running });
        else sendResponse({ ok: true, jobId: startBatch(msg.chats, msg.options) });
      }
    };

    if (E2E) {
      window.addEventListener('message', (e) => {
        if (e.source === window && e.data?.type === 'c2p:e2e-start' && !running) startExport({ ...DEFAULT_OPTIONS, ...e.data.options });
      });
    }
  },
});

let running: string | undefined;

/** The last capture of this page, reused for a few minutes so choosing messages and exporting see the same chat. */
let cache: { href: string; at: number; conv: Promise<Conversation> } | undefined;
const CACHE_MS = 5 * 60_000;

function captureCached(report: (message: string, fraction?: number) => void, fresh = false): Promise<Conversation> {
  if (!fresh && cache && cache.href === location.href && Date.now() - cache.at < CACHE_MS) return cache.conv;
  const adapter = adapterFor(location.href);
  if (!adapter) return Promise.reject(new Error('This site is not supported.'));
  const conv = adapter.capture(new URL(location.href), report, fetchViaExtension);
  cache = { href: location.href, at: Date.now(), conv };
  conv.catch(() => {
    if (cache?.conv === conv) cache = undefined;
  });
  return conv;
}

/** Runs one job with a progress card, and tells the popup (if open) how it goes. */
function startJob(run: (jobId: string, report: Report) => Promise<string>, batch = false): string {
  const jobId = crypto.randomUUID();
  running = jobId;
  batchRunning = batch;
  stopRequested = false;
  const toast = Toast.show(batch ? () => (stopRequested = true) : undefined);
  const report = (english: string, fraction?: number, state: 'running' | 'done' | 'error' = 'running') => {
    // Shown in the browser's language, in the page and in the popup alike.
    const message = tm(english);
    toast.update(message, fraction, state);
    if (E2E) window.postMessage({ type: 'c2p:e2e-progress', message, state }, '*');
    browser.runtime.sendMessage({ type: 'c2p:progress', jobId, message, fraction, state } satisfies RuntimeMessage).catch(() => {});
  };
  run(jobId, (m, f) => report(m, f))
    .then((message) => report(message, 1, 'done'))
    .catch((e) => report(e instanceof Error ? e.message : String(e), undefined, 'error'))
    .finally(() => (running = undefined));
  return jobId;
}

function startExport(options: ExportOptions): string {
  return startJob(async (jobId, report) => {
    // A message choice refers to the capture it was made from; otherwise read the chat afresh.
    const conv = await captureCached(report, !options.messageIds?.length);
    report('Starting the PDF engine…', 0.32);
    const engine = await openEngine();
    try {
      const result = await engine.render(jobId, conv, options, report);
      if (result.kind !== 'done') throw new Error('The export engine gave an unexpected answer.');
      return `Saved ${result.filename}${result.notes.length ? ` (${result.notes.join('; ')})` : ''}`;
    } finally {
      engine.close();
    }
  });
}

/** Set by Stop; a batch checks it between chats. */
let stopRequested = false;
let batchRunning = false;

/** Exports several chats into one ZIP. */
function startBatch(chats: ChatSummary[], options: ExportOptions): string {
  return startJob(async (jobId, report) => {
    const adapter = adapterFor(location.href);
    if (!adapter?.list) throw new Error('This site does not support exporting several chats.');
    const site = SOURCES[adapter.source].name;
    const engine = await openEngine();
    try {
      const { done, skipped } = await runBatch(chats, {
        capture: (chat, step) => adapter.capture(new URL(chat.url), step, fetchViaExtension),
        render: async (chat, conv, step) => {
          await engine.render(jobId, conv, { ...options, messageIds: undefined }, step, chat);
        },
        report,
        stopped: () => stopRequested,
      });
      if (!done) throw new Error(stopRequested ? 'Stopped. Nothing was saved.' : `No chat could be exported. ${skipped[0]?.reason ?? ''}`.trim());
      const result = await engine.finish(site, skipped, report);
      if (result.kind !== 'done') throw new Error('The export engine gave an unexpected answer.');
      return `Saved ${result.filename}${skipped.length ? `. ${skipped.length} not exported; the index page says why` : ''}`;
    } finally {
      engine.close();
    }
  }, true);
}

async function fetchViaExtension(url: string): Promise<{ data: Uint8Array; mimeType: string }> {
  const res = await browser.runtime.sendMessage({ type: 'c2p:fetch-binary', url } satisfies RuntimeMessage);
  if (!res?.ok) throw new Error(res?.error ?? 'download failed');
  return { data: fromBase64(res.b64), mimeType: res.mimeType };
}

type Report = (message: string, fraction?: number) => void;

/** A connection to the engine. One export needs one; a batch sends every chat over the same one. */
async function openEngine() {
  const ready = await browser.runtime.sendMessage({ type: 'c2p:ensure-engine' } satisfies RuntimeMessage);
  if (!ready?.ok) throw new Error(ready?.error ?? 'The export engine did not start');
  const port = await connect();
  const fileParts: Uint8Array[] = [];
  /** Set while copying: the returned file is kept here instead of saved. */
  let keep: ((bytes: Uint8Array) => void) | undefined;
  let report: Report = () => {};
  let waiting: { resolve: (m: PortOut) => void; reject: (e: Error) => void } | undefined;
  port.onMessage.addListener((raw) => {
    const msg = raw as PortOut;
    if (msg.kind === 'progress') report(msg.message, msg.fraction);
    else if (msg.kind === 'file') {
      // The engine could not save the file itself (Safari has no downloads API).
      fileParts.push(fromBase64(msg.b64));
      if (msg.last) {
        const bytes = concatBytes(fileParts.splice(0));
        if (keep) keep(bytes);
        else saveFromPage(bytes, msg.mimeType, msg.filename);
      }
    } else if (msg.kind === 'error') waiting?.reject(new Error(msg.message));
    else waiting?.resolve(msg);
  });
  port.onDisconnect.addListener(() => waiting?.reject(new Error('The export engine stopped unexpectedly.')));
  const send = (m: PortIn) => port.postMessage(m);
  const answer = (r: Report) => {
    report = r;
    return new Promise<PortOut>((resolve, reject) => (waiting = { resolve, reject }));
  };

  return {
    /** Typesets one chat. With `chat`, the engine keeps the file for the ZIP instead of saving it. */
    render(jobId: string, conv: Conversation, options: ExportOptions, onProgress: Report, chat?: ChatSummary): Promise<PortOut> {
      const result = answer(onProgress);
      // Images travel separately, in chunks, so no single message gets too large.
      const assets = Object.fromEntries(Object.entries(conv.assets).map(([id, a]) => [id, { ...a, data: undefined }]));
      send({ kind: 'begin', jobId, options, conversation: { ...conv, assets }, chat });
      for (const a of Object.values(conv.assets)) {
        if (!a.data?.length) continue;
        for (const chunk of base64Chunks(a.data)) send({ kind: 'asset', id: a.id, mimeType: a.mimeType, ...chunk });
      }
      send({ kind: 'end' });
      return result;
    },
    /** Saves everything kept so far as one ZIP. */
    finish(site: string, skipped: Skipped[], onProgress: Report): Promise<PortOut> {
      const result = answer(onProgress);
      send({ kind: 'finish', site, skipped });
      return result;
    },
    /** Renders for the clipboard and resolves with the file's bytes. */
    async copy(jobId: string, conv: Conversation, options: ExportOptions, onProgress: Report): Promise<Uint8Array> {
      let bytes: Uint8Array | undefined;
      keep = (b) => (bytes = b);
      try {
        const result = await this.render(jobId, conv, { ...options, format: 'html', clipboard: true }, onProgress);
        if (result.kind !== 'done' || !bytes) throw new Error('The export engine gave an unexpected answer.');
        return bytes;
      } finally {
        keep = undefined;
      }
    },
    close: () => port.disconnect(),
  };
}

/** The chat as clipboard HTML, without the progress card (the popup shows progress). */
async function copyChat(options: ExportOptions): Promise<string> {
  const conv = await captureCached(() => {}, !options.messageIds?.length);
  const engine = await openEngine();
  try {
    return new TextDecoder().decode(await engine.copy(crypto.randomUUID(), conv, options, () => {}));
  } finally {
    engine.close();
  }
}

function saveFromPage(bytes: Uint8Array, mimeType: string, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.documentElement.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Connects to the offscreen engine, waiting for it to finish loading if it was just created. */
async function connect(): Promise<Browser.runtime.Port> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = browser.runtime.connect({ name: EXPORT_PORT });
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 1500);
      port.onMessage.addListener(function first() {
        clearTimeout(timer);
        port.onMessage.removeListener(first);
        resolve(true);
      });
      port.onDisconnect.addListener(() => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    if (ok) return port;
    try {
      port.disconnect();
    } catch {
      // already gone
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Could not reach the export engine.');
}

/** A small progress card in the page corner, inside a shadow root so page CSS can't touch it. */
class Toast {
  private static current?: Toast;
  private host: HTMLElement;
  private msg: HTMLElement;
  private bar: HTMLElement;
  private card: HTMLElement;
  private badge: HTMLElement;
  private hideTimer?: number;

  /** With `onStop`, the card has a Stop button while the job runs. */
  static show(onStop?: () => void): Toast {
    Toast.current?.host.remove();
    Toast.current = new Toast(onStop);
    return Toast.current;
  }

  private constructor(onStop?: () => void) {
    this.host = document.createElement('chat2pdf-toast');
    const root = this.host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .card { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647; width: 330px; box-sizing: border-box;
          display: grid; grid-template-columns: 36px 1fr; column-gap: 11px; align-items: center;
          padding: 12px 14px 12px 12px; border-radius: 18px;
          font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
          letter-spacing: -0.006em; -webkit-font-smoothing: antialiased;
          color: #1d1d1f; background: rgba(246, 246, 248, 0.82);
          -webkit-backdrop-filter: saturate(180%) blur(24px); backdrop-filter: saturate(180%) blur(24px);
          box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 12px 40px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.06);
          animation: in 0.42s cubic-bezier(0.2, 0.9, 0.25, 1.15) both; }
        @media (prefers-color-scheme: dark) {
          .card { color: #f5f5f7; background: rgba(40, 40, 44, 0.78);
            box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.12), 0 12px 40px rgba(0, 0, 0, 0.5); }
          .msg { color: #a1a1a6; }
        }
        @keyframes in { from { opacity: 0; transform: translateY(14px) scale(0.97); } }
        .card.out { animation: out 0.25s ease both; }
        @keyframes out { to { opacity: 0; transform: translateY(8px) scale(0.98); } }
        @media (prefers-reduced-motion: reduce) { .card, .card.out { animation: none; } }
        .icon { grid-row: span 2; position: relative; width: 36px; height: 36px; }
        .icon svg { display: block; }
        .badge { position: absolute; right: -3px; bottom: -3px; width: 16px; height: 16px; border-radius: 50%;
          display: none; place-items: center; color: #fff; font: 700 10px/1 system-ui, sans-serif;
          box-shadow: 0 0 0 2px rgba(246, 246, 248, 0.9); }
        .card[data-state="done"] .badge { display: grid; background: #34c759; }
        .card[data-state="error"] .badge { display: grid; background: #ff3b30; }
        .top { display: flex; align-items: baseline; gap: 8px; font-weight: 600; min-width: 0; }
        .x { all: unset; margin-left: auto; width: 18px; height: 18px; border-radius: 50%; cursor: pointer;
          display: grid; place-items: center; font-size: 13px; line-height: 1; color: inherit; opacity: 0;
          background: rgba(120, 120, 128, 0.16); transition: opacity 0.2s; }
        .card:hover .x, .x:focus-visible { opacity: 0.75; }
        .x:hover { opacity: 1; }
        .stop { all: unset; display: none; margin-left: auto; color: #0071e3; font-size: 12.5px; font-weight: 600; cursor: pointer; }
        .card.batch[data-state="running"] .stop { display: block; }
        .card.batch[data-state="running"] .x { margin-left: 0; }
        .stop:disabled { color: inherit; opacity: 0.5; cursor: default; }
        .stop:focus-visible, .x:focus-visible { outline: 2px solid #0071e3; outline-offset: 2px; border-radius: 6px; }
        .msg { color: #6e6e73; overflow-wrap: anywhere; margin-top: 1px; }
        .card[data-state="error"] .msg { color: #ff3b30; }
        .track { grid-column: 2; height: 3px; border-radius: 2px; background: rgba(120, 120, 128, 0.2); margin-top: 8px; overflow: hidden; }
        .bar { height: 100%; width: 0; border-radius: 2px; background: #0071e3; transition: width 0.35s ease; }
        .card[data-state="done"] .bar { background: #34c759; }
        .card[data-state="error"] .track { display: none; }
      </style>
      <div class="card" role="status" aria-live="polite">
        <div class="icon" aria-hidden="true">
          <svg width="36" height="36" viewBox="16 16 96 96"><defs><linearGradient id="c2p-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14b885"/><stop offset="0.55" stop-color="#0b8a68"/><stop offset="1" stop-color="#0a4f45"/></linearGradient><linearGradient id="c2p-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e8f6ef"/></linearGradient><filter id="c2p-lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2.5" stdDeviation="2.5" flood-color="#04261d" flood-opacity="0.35"/></filter></defs><rect x="16" y="16" width="96" height="96" rx="24" fill="url(#c2p-bg)"/><path filter="url(#c2p-lift)" fill="url(#c2p-page)" d="M45 30h26l15 15v38a5 5 0 0 1-5 5H55l-12 11v-11.4a5 5 0 0 1-3-4.6V35a5 5 0 0 1 5-5z"/><path fill="#a8e6cf" d="M71 30v10a5 5 0 0 0 5 5h10z"/><rect x="48" y="51" width="22" height="5.5" rx="2.75" fill="#0b8a68"/><rect x="48" y="61.5" width="30" height="3.8" rx="1.9" fill="#7fcfb2"/><rect x="48" y="68.5" width="27" height="3.8" rx="1.9" fill="#7fcfb2"/><rect x="48" y="75.5" width="18" height="3.8" rx="1.9" fill="#7fcfb2"/></svg>
          <span class="badge"></span>
        </div>
        <div><div class="top">Chat2PDF<button class="stop">Stop</button><button class="x" aria-label="Close">×</button></div><div class="msg"></div></div>
        <div class="track"><div class="bar"></div></div>
      </div>`;
    this.msg = root.querySelector('.msg')!;
    this.bar = root.querySelector('.bar')!;
    this.card = root.querySelector('.card')!;
    this.badge = root.querySelector('.badge')!;
    root.querySelector('.x')!.addEventListener('click', () => this.dismiss());
    if (onStop) {
      this.card.classList.add('batch');
      const stop = root.querySelector<HTMLButtonElement>('.stop')!;
      stop.addEventListener('click', () => {
        stop.disabled = true;
        stop.textContent = 'Stopping…';
        onStop();
      });
    }
    document.documentElement.append(this.host);
  }

  update(message: string, fraction: number | undefined, state: 'running' | 'done' | 'error') {
    this.msg.textContent = message;
    this.card.dataset.state = state;
    this.badge.textContent = state === 'done' ? '✓' : state === 'error' ? '!' : '';
    if (fraction !== undefined) this.bar.style.width = `${Math.round(Math.min(1, fraction) * 100)}%`;
    clearTimeout(this.hideTimer);
    if (state === 'done') this.hideTimer = window.setTimeout(() => this.dismiss(), 6000);
  }

  private dismiss() {
    this.card.classList.add('out');
    window.setTimeout(() => this.host.remove(), 260);
  }
}
