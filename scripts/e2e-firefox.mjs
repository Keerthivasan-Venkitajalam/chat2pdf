// End-to-end test of the Firefox build: installs the add-on into a Firefox
// profile (Playwright can't load extensions directly), serves the mock
// chatgpt.com, starts an export from the page (Playwright's Firefox can't open
// extension pages; needs a build with VITE_C2P_E2E=1), and checks the PDF.
//
//   npx wxt build -b firefox && node scripts/e2e-firefox.mjs
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { zipSync } from 'fflate';
import { firefox } from 'playwright';
import { makePng } from './png.mjs';
import { chatgptExport, claudeExport } from './sample-export.mjs';

const ROOT = resolve(import.meta.dirname, '..');
// `wxt build --mode e2e` writes to its own folder; it contains the test hook.
const EXT = join(ROOT, '.output', 'firefox-mv2-e2e');
const OUT = join(ROOT, 'out');
const ADDON_ID = 'chat2pdf@chat2pdf.dev';
const UUID = '6c2b4f0e-0d1a-4c8e-9b2a-c2b4f0e0d1a4';
const CONV_ID = '68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f';
const fixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'chatgpt-conversation.json'), 'utf8');
if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build first: npx wxt build -b firefox');

// Package the build as an .xpi in the profile's extensions folder.
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative(EXT, p).split('\\').join('/')] = new Uint8Array(readFileSync(p));
  }
};
walk(EXT);
const tmp = mkdtempSync(join(tmpdir(), 'c2p-ff-'));
const profile = join(tmp, 'profile');
const downloads = join(tmp, 'downloads');
mkdirSync(join(profile, 'extensions'), { recursive: true });
mkdirSync(downloads);
writeFileSync(join(profile, 'extensions', `${ADDON_ID}.xpi`), zipSync(files, { level: 0 }));

const RDP_PORT = 6123;
const ctx = await firefox.launchPersistentContext(profile, {
  headless: true,
  args: ['-start-debugger-server', String(RDP_PORT)],
  acceptDownloads: true,
  downloadsPath: downloads,
  firefoxUserPrefs: {
    'xpinstall.signatures.required': false,
    'extensions.autoDisableScopes': 0,
    'extensions.enabledScopes': 15,
    'extensions.startupScanScopes': 15,
    'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }),
    'browser.download.dir': downloads,
    'browser.download.folderList': 2,
    'browser.download.useDownloadDir': true,
    'devtools.debugger.remote-enabled': true,
    'devtools.chrome.enabled': true,
    'devtools.debugger.prompt-connection': false,
  },
});

/** Installs the unpacked add-on as a temporary add-on over Firefox's remote debugging protocol (what web-ext does). */
async function installTemporaryAddon(path) {
  const sock = connect(RDP_PORT, '127.0.0.1');
  await new Promise((res, rej) => {
    sock.once('connect', res);
    sock.once('error', rej);
  });
  // Packets are "<byte length>:<json>". Firefox also sends unsolicited events,
  // so each request waits for the first packet its predicate accepts.
  let buf = Buffer.alloc(0);
  const waiters = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      const colon = buf.indexOf(0x3a);
      if (colon < 0) break;
      const len = Number(buf.subarray(0, colon).toString('ascii'));
      if (buf.length < colon + 1 + len) break;
      const msg = JSON.parse(buf.subarray(colon + 1, colon + 1 + len).toString('utf8'));
      buf = buf.subarray(colon + 1 + len);
      const i = waiters.findIndex((w) => w.accept(msg));
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
    }
  });
  const until = (accept) =>
    new Promise((resolve, reject) => {
      waiters.push({ accept, resolve });
      setTimeout(() => reject(new Error('no reply from Firefox debugger')), 20_000);
    });
  const send = (o, accept) => {
    const reply = until((m) => m.from === o.to && (!!m.error || accept(m)));
    const s = JSON.stringify(o);
    sock.write(`${Buffer.byteLength(s)}:${s}`);
    return reply;
  };
  await until((m) => m.from === 'root' && !!m.applicationType); // greeting
  const root = await send({ to: 'root', type: 'getRoot' }, (m) => !!m.addonsActor);
  const res = await send({ to: root.addonsActor, type: 'installTemporaryAddon', addonPath: path }, (m) => !!m.addon);
  if (!res.addon) throw new Error(`installTemporaryAddon failed: ${JSON.stringify(res)}`);
  // Temporary add-ons get a random internal UUID; read it from the add-on list.
  const list = await send({ to: 'root', type: 'listAddons' }, (m) => Array.isArray(m.addons));
  sock.end();
  const mine = list.addons?.find((a) => a.id === res.addon.id);
  const uuid = /moz-extension:\/\/([^/]+)\//.exec(mine?.manifestURL ?? '')?.[1];
  return { id: res.addon.id, uuid };
}

let served = 0;
let images = 0;
const PNG = makePng(400, 240);
await ctx.route('https://chatgpt.com/**', async (route) => {
  const url = new URL(route.request().url());
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  if (url.pathname === '/api/auth/session') return json({ accessToken: 'test-token' });
  if (url.pathname === `/backend-api/conversation/${CONV_ID}`) {
    served++;
    return route.fulfill({ status: 200, contentType: 'application/json', body: fixture });
  }
  const file = /\/backend-api\/files\/(file-[A-Z0-9]+)\/download/.exec(url.pathname);
  if (file) return json({ status: 'success', download_url: `https://chatgpt.com/test-files/${file[1]}.png` });
  if (url.pathname.startsWith('/test-files/')) {
    images++;
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  }
  if (url.pathname.startsWith('/backend-api/')) return json({ detail: 'not found' }, 404);
  return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Softmax - ChatGPT</title><h1>Mock</h1>' });
});

// Grok, whose chat has a Mermaid diagram: checks diagrams draw in Firefox's background page.
const GROK_ID = '0b6f3c2e-8a41-4d0e-9f7b-5c1a2d3e4f50';
const grok = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'grok-conversation.json'), 'utf8'));
await ctx.route('https://grok.com/**', async (route) => {
  const url = new URL(route.request().url());
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  if (url.pathname === `/rest/app-chat/conversations_v2/${GROK_ID}`) return json(grok.meta);
  if (url.pathname === `/rest/app-chat/conversations/${GROK_ID}/responses`) return json({ responses: grok.responses });
  if (url.pathname.startsWith('/rest/')) return json({}, 404);
  return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Kalman - Grok</title><h1>Mock</h1>' });
});
await ctx.route('https://assets.grok.com/**', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'image/png',
    headers: { 'access-control-allow-origin': 'https://grok.com', 'access-control-allow-credentials': 'true' },
    body: PNG,
  }),
);

/** A new file in the downloads folder, once Firefox has finished writing it. */
async function waitForDownload(before) {
  for (let i = 0; i < 100; i++) {
    const names = readdirSync(downloads);
    const file = names.find((f) => !before.has(f) && !f.endsWith('.part'));
    if (file && !names.some((f) => f.endsWith('.part')) && statSync(join(downloads, file)).size > 0) return file;
    await new Promise((r) => setTimeout(r, 200));
  }
}

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
  // In GitHub Actions, a failed check also becomes an annotation on the run.
  if (!ok && process.env.GITHUB_ACTIONS) console.log(`::error title=e2e::${String(label).replace(/\r?\n/g, ' ')}`);
};

try {
  const addon = await installTemporaryAddon(EXT);
  check(addon.id === ADDON_ID && !!addon.uuid, `installed temporary add-on ${addon.id} (${addon.uuid})`);
  const page = await ctx.newPage();
  // Collect progress messages the e2e build posts from its content script.
  await page.addInitScript(() => {
    window.__c2p = [];
    window.addEventListener('message', (e) => e.data?.type === 'c2p:e2e-progress' && window.__c2p.push(e.data));
  });
  await page.goto(`https://chatgpt.com/c/${CONV_ID}`);
  await page.waitForTimeout(2000);
  const before = new Set(readdirSync(downloads));
  await page.evaluate(() => window.postMessage({ type: 'c2p:e2e-start', options: { format: 'pdf', extraFonts: false } }, '*'));
  let last;
  for (let i = 0; i < 600 && !['done', 'error'].includes(last?.state); i++) {
    await page.waitForTimeout(200);
    last = await page.evaluate(() => window.__c2p.at(-1));
  }
  check(last?.state === 'done', `PDF export in Firefox: ${last?.message ?? 'no progress reported'}`);
  const file = await waitForDownload(before);
  const pdf = file ? readFileSync(join(downloads, file)) : Buffer.alloc(0);
  check(pdf.subarray(0, 5).toString() === '%PDF-', `downloaded file is a PDF (${pdf.length} bytes)`);
  if (pdf.length) copyFileSync(join(downloads, file), join(OUT, 'e2e-firefox.pdf'));
  check(served >= 1 && images >= 2, `mock API was used (conversation ×${served}, images ×${images})`);
  check(!/could not be (loaded|decoded)/.test(last?.message ?? ''), 'images were downloaded and embedded in Firefox');

  // Web page with a Mermaid diagram drawn in the background page.
  await page.goto(`https://grok.com/c/${GROK_ID}`);
  await page.waitForTimeout(2000);
  const before2 = new Set(readdirSync(downloads));
  await page.evaluate(() => {
    window.__c2p = [];
    window.postMessage({ type: 'c2p:e2e-start', options: { format: 'html' } }, '*');
  });
  last = undefined;
  for (let i = 0; i < 600 && !['done', 'error'].includes(last?.state); i++) {
    await page.waitForTimeout(200);
    last = await page.evaluate(() => window.__c2p.at(-1));
  }
  check(last?.state === 'done', `Web page export in Firefox (Grok): ${last?.message ?? 'no progress reported'}`);
  const page2 = await waitForDownload(before2);
  const html = page2 ? readFileSync(join(downloads, page2), 'utf8') : '';
  const svg = /<figure class="diagram"><img src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html);
  check(!!svg && Buffer.from(svg[1], 'base64').toString('utf8').includes('Predict'), 'Mermaid diagram drawn in Firefox');
  if (html) writeFileSync(join(OUT, 'e2e-firefox-grok.html'), html);

  // The data export page. Playwright cannot open moz-extension:// pages in Firefox, so the built page
  // is served from a test address, with the two extension calls it makes filled in.
  const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', png: 'image/png', wasm: 'application/wasm' };
  await ctx.route('https://chat2pdf.test/**', (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
    if (!files[name]) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: types[name.split('.').pop()] ?? 'application/octet-stream', body: Buffer.from(files[name]) });
  });
  const archive = await ctx.newPage();
  const problems = [];
  archive.on('pageerror', (e) => problems.push(e.message));
  await archive.addInitScript(() => {
    const kept = {};
    const api = {
      runtime: { id: 'test', getURL: (path) => new URL(path, location.origin).href },
      storage: { local: { get: async () => kept, set: async (values) => void Object.assign(kept, values) } },
    };
    window.browser = api;
    window.chrome = api;
  });
  await archive.goto('https://chat2pdf.test/archive.html');
  const asFile = (name, bytes) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
  await archive.setInputFiles('#file', [asFile('chatgpt.zip', chatgptExport()), asFile('claude.zip', claudeExport())]);
  await archive.waitForSelector('#list li');
  check((await archive.textContent('#summary')) === '252 chats', `data exports open in Firefox (${await archive.textContent('#summary')})`);
  await archive.fill('#search', 'softmax');
  await archive.waitForTimeout(500);
  await archive.locator('#list input').first().check();
  const download = archive.waitForEvent('download', { timeout: 120_000 });
  await archive.click('#export');
  const saved = await download;
  const path = join(OUT, 'e2e-firefox-archive.pdf');
  await saved.saveAs(path);
  const made = readFileSync(path);
  check(
    made.subarray(0, 5).toString() === '%PDF-' && made.length > 50_000,
    `a chat from an export becomes a PDF (${saved.suggestedFilename()}, ${made.length} bytes)`,
  );
  const status = await archive.textContent('#status p');
  check(status?.startsWith('Saved') && !status.includes('could not be loaded'), `with the images from the export (${status})`);
  check(!problems.length, `no errors on the page (${problems.join('; ') || 'none'})`);
} catch (e) {
  check(false, `Firefox run failed: ${e.message}`);
} finally {
  await ctx.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll Firefox checks passed');
process.exit(failures ? 1 : 0);
