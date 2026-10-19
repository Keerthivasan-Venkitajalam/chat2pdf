import type { RuntimeMessage } from '@/messaging';
import { toBase64 } from '@/messaging';

// Chrome and Edge run the export engine in an offscreen document. Firefox and
// Safari have no offscreen API, but their background page has a DOM, so the
// engine runs here (see the dynamic import below, compiled out for Chrome).
const USES_OFFSCREEN = !import.meta.env.FIREFOX && !import.meta.env.SAFARI;

const OFFSCREEN_PATH = 'offscreen.html';
let creating: Promise<void> | undefined;

async function ensureOffscreen(): Promise<void> {
  const url = browser.runtime.getURL(`/${OFFSCREEN_PATH}`);
  const existing = await browser.runtime.getContexts({
    contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (existing.length) return;
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [browser.offscreen.Reason.BLOBS],
      justification: 'Typesets the exported PDF with a WebAssembly compiler and creates the file to download.',
    })
    .finally(() => (creating = undefined));
  await creating;
}

export default defineBackground(() => {
  if (!USES_OFFSCREEN) {
    import('@/engine/host').then(({ startEngineHost, saveWithDownloadsApi }) =>
      startEngineHost((bytes, mimeType, filename) => saveWithDownloadsApi(bytes, mimeType, filename, false)),
    );
  }

  browser.runtime.onMessage.addListener((raw, _sender, sendResponse) => {
    const msg = raw as RuntimeMessage | { type: 'c2p:close-engine' };
    switch (msg.type) {
      case 'c2p:ensure-engine':
        if (!USES_OFFSCREEN) {
          sendResponse({ ok: true });
          return false;
        }
        ensureOffscreen().then(
          () => sendResponse({ ok: true }),
          (e) => sendResponse({ ok: false, error: String(e?.message ?? e) }),
        );
        return true;

      case 'c2p:download':
        browser.downloads.download({ url: msg.url, filename: msg.filename, conflictAction: 'uniquify', saveAs: false }).then(
          (id) => sendResponse({ ok: true, id }),
          (e) => sendResponse({ ok: false, error: String(e?.message ?? e) }),
        );
        return true;

      case 'c2p:fetch-binary':
        // Fallback for image hosts that don't send CORS headers to the page.
        fetch(msg.url)
          .then(async (res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = new Uint8Array(await res.arrayBuffer());
            sendResponse({ ok: true, b64: toBase64(data), mimeType: res.headers.get('content-type')?.split(';')[0] ?? '' });
          })
          .catch((e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
        return true;

      case 'c2p:close-engine':
        if (USES_OFFSCREEN) browser.offscreen.closeDocument().catch(() => {});
        return false;
    }
    return false;
  });
});
