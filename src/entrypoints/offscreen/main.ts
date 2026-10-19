import { saveWithDownloadsApi, startEngineHost } from '@/engine/host';

// Chrome and Edge: the export engine lives in this offscreen document, where
// the WebAssembly compiler can run without the service worker's time limits.

const IDLE_CLOSE_MS = 3 * 60_000;
let active = 0;
let lastActivity = Date.now();

startEngineHost(
  (bytes, mimeType, filename) => saveWithDownloadsApi(bytes, mimeType, filename, true),
  (n) => {
    active = n;
    lastActivity = Date.now();
  },
);

// The compiler holds a few hundred MB; release it when idle.
setInterval(() => {
  if (!active && Date.now() - lastActivity > IDLE_CLOSE_MS) {
    browser.runtime.sendMessage({ type: 'c2p:close-engine' }).catch(() => {});
  }
}, 30_000);
