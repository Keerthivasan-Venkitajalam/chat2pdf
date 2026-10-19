import { base64Chunks, concatBytes, EXPORT_PORT, fromBase64, type PortIn, type PortOut } from '../messaging';
import type { Conversation, ExportOptions } from '../model/types';
import { runExport } from './run';

/** How a finished file reaches the user's disk. Returns false to fall back to saving from the page. */
export type SaveFile = (bytes: Uint8Array, mimeType: string, filename: string) => Promise<boolean>;

/**
 * Accepts export jobs from content scripts over a runtime port and runs them.
 * Hosted by the offscreen document (Chrome, Edge) or the background page
 * (Firefox, Safari).
 */
export function startEngineHost(save: SaveFile, onActivity: (active: number) => void = () => {}) {
  let active = 0;
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== EXPORT_PORT) return;
    const post = (m: PortOut) => {
      try {
        port.postMessage(m);
      } catch {
        // the tab went away
      }
    };
    post({ kind: 'progress', message: 'Preparing…' });

    let job: { options: ExportOptions; conversation: Conversation } | undefined;
    const chunks = new Map<string, { mimeType: string; parts: Uint8Array[] }>();

    port.onMessage.addListener(async (raw) => {
      const msg = raw as PortIn;
      if (msg.kind === 'begin') {
        job = { options: msg.options, conversation: msg.conversation };
      } else if (msg.kind === 'asset') {
        const entry = chunks.get(msg.id) ?? { mimeType: msg.mimeType, parts: [] };
        entry.parts.push(fromBase64(msg.b64));
        chunks.set(msg.id, entry);
      } else if (msg.kind === 'end' && job) {
        onActivity(++active);
        try {
          const conv = job.conversation;
          for (const [id, { mimeType, parts }] of chunks) {
            const asset = conv.assets[id];
            if (asset) {
              asset.data = concatBytes(parts);
              asset.mimeType = mimeType || asset.mimeType;
            }
          }
          const out = await runExport(conv, job.options, (message, fraction) => post({ kind: 'progress', message, fraction }));
          post({ kind: 'progress', message: 'Saving file…', fraction: 0.95 });
          const saved = await save(out.bytes, out.mimeType, out.filename).catch(() => false);
          if (!saved) {
            // No downloads API (Safari) or it failed: hand the file to the page.
            for (const c of base64Chunks(out.bytes)) post({ kind: 'file', filename: out.filename, mimeType: out.mimeType, ...c });
          }
          post({ kind: 'done', filename: out.filename, notes: out.notes });
        } catch (e) {
          console.error('[Chat2PDF] export failed', e);
          post({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
        } finally {
          onActivity(--active);
        }
      }
    });
  });
}

/** Saves through chrome.downloads from a page that can create blob URLs. */
export async function saveWithDownloadsApi(bytes: Uint8Array, mimeType: string, filename: string, viaBackground: boolean): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  if (viaBackground) {
    const res = await browser.runtime.sendMessage({ type: 'c2p:download', url, filename });
    return !!res?.ok;
  }
  if (!browser.downloads?.download) return false;
  await browser.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
  return true;
}
