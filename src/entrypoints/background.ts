import { OPTIONAL_SITES } from '@/adapters/sites';
import { CONSENT_NEEDED, hasConsent } from '@/consent';
import type { RuntimeMessage } from '@/messaging';
import { toBase64 } from '@/messaging';
import { storedOptions } from '@/model/stored-options';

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

/**
 * Exports the chat in a tab with the settings last used in the popup. This is what the
 * keyboard shortcut does; the popup is not needed.
 */
async function exportTab(tabId: number): Promise<{ ok: boolean; error?: string; jobId?: string }> {
  if (!(await hasConsent())) {
    // The popup explains and asks. Browsers that can't open it from here wait for a click on the icon.
    await browser.action?.openPopup?.().catch(() => {});
    return { ok: false, error: CONSENT_NEEDED };
  }
  const ping = () => browser.tabs.sendMessage(tabId, { type: 'c2p:ping' } satisfies RuntimeMessage) as Promise<{ conversation?: boolean } | undefined>;
  let state = await ping().catch(() => undefined);
  if (!state) {
    // Tabs opened before the extension was installed don't have the exporter yet.
    try {
      await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/content.js'] });
      state = await ping();
    } catch {
      return { ok: false, error: 'This tab is not a supported chat site.' };
    }
  }
  if (!state?.conversation) return { ok: false, error: 'Open a conversation first.' };
  const { options } = await browser.storage.local.get('options');
  return browser.tabs.sendMessage(tabId, { type: 'c2p:start', options: storedOptions(options) } satisfies RuntimeMessage);
}

const SITE_SCRIPT = 'c2p-sites';

/** Registers the content script for every optional site the user has allowed (and only those). */
async function syncSiteScripts(): Promise<void> {
  const allowed: string[] = [];
  for (const site of Object.values(OPTIONAL_SITES)) if (await browser.permissions.contains({ origins: site!.pages })) allowed.push(...site!.pages);
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [SITE_SCRIPT] }).catch(() => []);
  if (existing.length) await browser.scripting.unregisterContentScripts({ ids: [SITE_SCRIPT] });
  if (allowed.length)
    await browser.scripting.registerContentScripts([{ id: SITE_SCRIPT, matches: allowed, js: ['content-scripts/content.js'], runAt: 'document_idle' }]);
}

export default defineBackground(() => {
  // The script registry does not always survive a browser restart, so it is rebuilt on start.
  syncSiteScripts().catch((e) => console.warn('[Chat2PDF] site scripts', e));
  browser.permissions.onAdded.addListener(() => syncSiteScripts().catch(() => {}));
  browser.permissions.onRemoved.addListener(() => syncSiteScripts().catch(() => {}));

  browser.commands?.onCommand.addListener(async (command, tab) => {
    if (command !== 'export-chat') return;
    const id = tab?.id ?? (await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id;
    if (id !== undefined) await exportTab(id);
  });
  // For the end-to-end test, which can't press extension shortcuts. The service
  // worker's global scope is private to the extension.
  (globalThis as Record<string, unknown>).c2pExportTab = exportTab;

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
        // No cookies or referrer: these are public image copies.
        fetch(msg.url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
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
