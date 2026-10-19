import { adapterFor, MATCHES } from '@/adapters';
import { base64Chunks, concatBytes, EXPORT_PORT, fromBase64, type PortIn, type PortOut, type RuntimeMessage } from '@/messaging';
import { messagePreview } from '@/model/filter';
import { DEFAULT_OPTIONS, SOURCES, type Conversation, type ExportOptions } from '@/model/types';

// End-to-end builds only (VITE_C2P_E2E=1): lets a test page start an export and
// watch progress, for browsers whose automation can't open extension pages.
// Release builds compile this out.
const E2E = (import.meta.env as Record<string, string | undefined>).VITE_C2P_E2E === '1';

export default defineContentScript({
  matches: MATCHES,
  runAt: 'document_idle',
  main() {
    // The popup may inject this script into tabs opened before installation.
    const w = window as unknown as { __chat2pdf?: boolean };
    if (w.__chat2pdf) return;
    w.__chat2pdf = true;

    browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
      const msg = raw as RuntimeMessage;
      if (msg.type === 'c2p:ping') {
        const adapter = adapterFor(location.href);
        sendResponse({
          ok: true,
          site: adapter ? SOURCES[adapter.source].name : undefined,
          experimental: !!adapter?.experimental,
          conversation: !!adapter?.conversationId(new URL(location.href)),
          busy: !!running,
        });
      } else if (msg.type === 'c2p:outline') {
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
        return true;
      } else if (msg.type === 'c2p:start') {
        if (running) sendResponse({ ok: false, error: 'An export is already running in this tab.', jobId: running });
        else sendResponse({ ok: true, jobId: startExport(msg.options) });
      }
      return false;
    });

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

function startExport(options: ExportOptions): string {
  const jobId = crypto.randomUUID();
  running = jobId;
  const toast = Toast.show();
  const report = (message: string, fraction?: number, state: 'running' | 'done' | 'error' = 'running') => {
    toast.update(message, fraction, state);
    if (E2E) window.postMessage({ type: 'c2p:e2e-progress', message, state }, '*');
    browser.runtime.sendMessage({ type: 'c2p:progress', jobId, message, fraction, state } satisfies RuntimeMessage).catch(() => {});
  };

  (async () => {
    try {
      // A message choice refers to the capture it was made from; otherwise read the chat afresh.
      const conv = await captureCached(report, !options.messageIds?.length);
      report('Starting the PDF engine…', 0.32);
      const ready = await browser.runtime.sendMessage({ type: 'c2p:ensure-engine' } satisfies RuntimeMessage);
      if (!ready?.ok) throw new Error(ready?.error ?? 'The export engine did not start');
      const result = await sendToEngine(jobId, conv, options, report);
      const extra = result.notes.length ? ` (${result.notes.join('; ')})` : '';
      report(`Saved ${result.filename}${extra}`, 1, 'done');
    } catch (e) {
      report(e instanceof Error ? e.message : String(e), undefined, 'error');
    } finally {
      running = undefined;
    }
  })();
  return jobId;
}

async function fetchViaExtension(url: string): Promise<{ data: Uint8Array; mimeType: string }> {
  const res = await browser.runtime.sendMessage({ type: 'c2p:fetch-binary', url } satisfies RuntimeMessage);
  if (!res?.ok) throw new Error(res?.error ?? 'download failed');
  return { data: fromBase64(res.b64), mimeType: res.mimeType };
}

async function sendToEngine(
  jobId: string,
  conv: Conversation,
  options: ExportOptions,
  report: (m: string, f?: number) => void,
): Promise<{ filename: string; notes: string[] }> {
  const port = await connect();
  const fileParts: Uint8Array[] = [];
  return new Promise((resolve, reject) => {
    port.onMessage.addListener((raw) => {
      const msg = raw as PortOut;
      if (msg.kind === 'progress') report(msg.message, msg.fraction);
      else if (msg.kind === 'file') {
        // The engine could not save the file itself (Safari has no downloads API).
        fileParts.push(fromBase64(msg.b64));
        if (msg.last) saveFromPage(concatBytes(fileParts.splice(0)), msg.mimeType, msg.filename);
      } else if (msg.kind === 'done') {
        resolve(msg);
        port.disconnect();
      } else if (msg.kind === 'error') {
        reject(new Error(msg.message));
        port.disconnect();
      }
    });
    port.onDisconnect.addListener(() => reject(new Error('The export engine stopped unexpectedly.')));

    // Images travel separately, in chunks, so no single message gets too large.
    const assets = Object.fromEntries(Object.entries(conv.assets).map(([id, a]) => [id, { ...a, data: undefined }]));
    const send = (m: PortIn) => port.postMessage(m);
    send({ kind: 'begin', jobId, options, conversation: { ...conv, assets } });
    for (const a of Object.values(conv.assets)) {
      if (!a.data?.length) continue;
      for (const chunk of base64Chunks(a.data)) send({ kind: 'asset', id: a.id, mimeType: a.mimeType, ...chunk });
    }
    send({ kind: 'end' });
  });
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

  static show(): Toast {
    Toast.current?.host.remove();
    Toast.current = new Toast();
    return Toast.current;
  }

  private constructor() {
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
        .msg { color: #6e6e73; overflow-wrap: anywhere; margin-top: 1px; }
        .card[data-state="error"] .msg { color: #ff3b30; }
        .track { grid-column: 2; height: 3px; border-radius: 2px; background: rgba(120, 120, 128, 0.2); margin-top: 8px; overflow: hidden; }
        .bar { height: 100%; width: 0; border-radius: 2px; background: #0071e3; transition: width 0.35s ease; }
        .card[data-state="done"] .bar { background: #34c759; }
        .card[data-state="error"] .track { display: none; }
      </style>
      <div class="card" role="status" aria-live="polite">
        <div class="icon" aria-hidden="true">
          <svg width="36" height="36" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#12b886"/><stop offset="1" stop-color="#0b7a63"/></linearGradient></defs>
            <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#g)"/><path d="M38 22h38l22 22v58a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z" fill="#fff"/>
            <path d="M76 22v16a6 6 0 0 0 6 6h16z" fill="#c7f0e1"/><rect x="44" y="58" width="40" height="7" rx="3.5" fill="#0e9f6e"/>
            <rect x="44" y="72" width="30" height="7" rx="3.5" fill="#86d9bc"/><rect x="44" y="86" width="36" height="7" rx="3.5" fill="#86d9bc"/></svg>
          <span class="badge"></span>
        </div>
        <div><div class="top">Chat2PDF<button class="x" aria-label="Close">×</button></div><div class="msg"></div></div>
        <div class="track"><div class="bar"></div></div>
      </div>`;
    this.msg = root.querySelector('.msg')!;
    this.bar = root.querySelector('.bar')!;
    this.card = root.querySelector('.card')!;
    this.badge = root.querySelector('.badge')!;
    root.querySelector('.x')!.addEventListener('click', () => this.dismiss());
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
