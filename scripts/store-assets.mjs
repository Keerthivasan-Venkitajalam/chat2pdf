// Renders the Chrome Web Store images and the README hero into store/, from
// real output only: pages of the PDFs and Word files the unit tests write to
// out/, the PDF the Chrome end-to-end test exports (typeset with the optional
// script fonts, so its Tamil and Chinese lines render), and the built popup
// driven against a mock chatgpt.com (as in the e2e test).
//
//   npm run build && npm test && npm run e2e && node scripts/store-assets.mjs
//
// Needs Poppler's pdftoppm on PATH, and LibreOffice (soffice) for the Word page.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { chatgptExport, claudeExport, SAMPLE_CHATS } from './sample-export.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const EXT = join(ROOT, '.output', 'chrome-mv3');
const OUT = join(ROOT, 'out');
const STORE = join(ROOT, 'store');
const CONV_ID = '68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f';
const TITLE = 'Softmax, charts and a quick literature check';

for (const f of ['e2e.pdf', 'sample-dark.pdf', 'reading-dyslexia.pdf', 'sample-chatgpt.docx'])
  if (!existsSync(join(OUT, f))) throw new Error(`out/${f} is missing: run npm test and npm run e2e first`);
if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build the extension first: npm run build');

const tmp = mkdtempSync(join(tmpdir(), 'c2p-store-'));
mkdirSync(STORE, { recursive: true });
const url = (p) => pathToFileURL(p).href;

// ---- pages ------------------------------------------------------------------
const pages = (pdf, name, last = 2) => {
  execFileSync('pdftoppm', ['-r', '120', '-png', '-f', '1', '-l', String(last), join(OUT, pdf), join(tmp, name)]);
  return Array.from({ length: last }, (_, i) => join(tmp, `${name}-${i + 1}.png`));
};
const light = pages('e2e.pdf', 'light');
const dark = pages('sample-dark.pdf', 'dark');
const [dyslexia] = pages('reading-dyslexia.pdf', 'dyslexia', 1);
const looks = Object.fromEntries(['academic', 'editorial', 'terminal'].map((look) => [look, pages(`sample-look-${look}.pdf`, look, 1)[0]]));
// `soffice --version` waits on a window on Windows, so look for the binary instead of probing it.
const soffice =
  process.env.SOFFICE ??
  ['C:/Program Files/LibreOffice/program/soffice.exe', '/Applications/LibreOffice.app/Contents/MacOS/soffice', '/usr/bin/soffice'].find(existsSync) ??
  'soffice';
execFileSync(
  soffice,
  // A throwaway profile, so a running LibreOffice or a first-run dialog can't block the conversion.
  [
    '--headless',
    '--norestore',
    `-env:UserInstallation=${url(join(tmp, 'lo-profile'))}`,
    '--convert-to',
    'pdf',
    '--outdir',
    tmp,
    join(OUT, 'sample-chatgpt.docx'),
  ],
  { stdio: 'ignore', timeout: 180_000 },
);
execFileSync('pdftoppm', ['-r', '120', '-png', '-f', '1', '-l', '2', join(tmp, 'sample-chatgpt.pdf'), join(tmp, 'word')]);
const word = [join(tmp, 'word-1.png'), join(tmp, 'word-2.png')];

// ---- popup ------------------------------------------------------------------
const fixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'chatgpt-conversation.json'), 'utf8');
const ctx = await chromium.launchPersistentContext(join(tmp, 'profile'), {
  // PW_CHANNEL=msedge uses the installed Edge instead of Playwright's own Chromium.
  channel: process.env.PW_CHANNEL ?? 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
await ctx.route('https://chatgpt.com/**', (route) => {
  const u = new URL(route.request().url());
  if (u.pathname === '/api/auth/session') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"accessToken":"t"}' });
  if (u.pathname === `/backend-api/conversation/${CONV_ID}`) return route.fulfill({ status: 200, contentType: 'application/json', body: fixture });
  if (u.pathname === '/backend-api/conversations') {
    const titles = [
      TITLE,
      'Token bucket rate limiter',
      'Kalman filter intuition',
      'Prime sieve in Python',
      'Trip plan: Kyoto in spring',
      'Cover letter, second draft',
      'Why is my Docker build slow?',
      'Recipe ideas for Sunday',
    ];
    const items = titles.map((title, i) => ({
      id: `00000000-0000-4000-8000-00000000000${i}`,
      title,
      update_time: new Date(Date.UTC(2026, 11, 12 - i, 9)).toISOString(),
    }));
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items, total: items.length }) });
  }
  if (u.pathname.startsWith('/backend-api/')) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>${TITLE} - ChatGPT</title><body></body>` });
});
let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;
await sw.evaluate(() => chrome.storage.local.set({ consent: 1 })); // as after the first-run question
const chat = await ctx.newPage();
await chat.goto(`https://chatgpt.com/c/${CONV_ID}`);
await chat.waitForTimeout(800);
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: 'https://chatgpt.com/*' }))[0]?.id);

async function popupShot(name, { scheme = 'light', height = 600, prepare } = {}) {
  const page = await ctx.newPage();
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width: 360, height });
  await page.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  await page.waitForSelector('#export:not([disabled])', { timeout: 15_000 });
  if (prepare) await prepare(page);
  await page.waitForTimeout(500);
  const path = join(tmp, `${name}.png`);
  // Twice the pixels, so the popup stays sharp when the slides scale it.
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height, deviceScaleFactor: 2, mobile: false });
  await page.waitForTimeout(300);
  await page.screenshot({ path });
  await page.close();
  return path;
}
const popupLight = await popupShot('popup-light');
const popupDark = await popupShot('popup-dark', { scheme: 'dark' });
const popupReading = await popupShot('popup-reading', {
  height: 640,
  prepare: async (p) => {
    await p.selectOption('select[name="profile"]', 'dyslexia');
    await p.click('#adjust summary');
    await p.evaluate(() => document.querySelector('#reading-title').scrollIntoView());
  },
});
const popupMany = await popupShot('popup-many', {
  height: 640,
  prepare: async (p) => {
    await p.click('label:has(input[value="many"])');
    await p.waitForSelector('#chats-list li[data-title]');
    for (const i of [0, 1, 2, 3]) await p.check(`#chats-list input[value="00000000-0000-4000-8000-00000000000${i}"]`);
  },
});
// The data export page, searching a small sample history.
const history = await ctx.newPage();
await history.emulateMedia({ colorScheme: 'light' });
await history.setViewportSize({ width: 1120, height: 760 });
await history.goto(`chrome-extension://${extId}/archive.html`);
const asFile = (name, bytes) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
await history.setInputFiles('#file', [asFile('chatgpt.zip', chatgptExport(0, SAMPLE_CHATS)), asFile('claude.zip', claudeExport())]);
await history.waitForSelector('#list li');
await history.fill('#search', 'water');
await history.waitForTimeout(500);
for (const i of [0, 1, 4]) await history.locator('#list input').nth(i).check();
const historyCdp = await ctx.newCDPSession(history);
await historyCdp.send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 760, deviceScaleFactor: 2, mobile: false });
await history.mouse.move(0, 0);
await history.waitForTimeout(300);
const historyShot = join(tmp, 'history.png');
await history.screenshot({ path: historyShot });

// ---- pictures for the website -------------------------------------------------
const SITE = join(ROOT, 'site', 'img');
mkdirSync(SITE, { recursive: true });
const pictures = { 'pdf-1': light[0], 'pdf-2': light[1], word: word[0], dyslexia, dark: dark[0], popup: popupLight, history: historyShot, ...looks };
const frame = await ctx.newPage();
for (const [name, file] of Object.entries(pictures)) {
  const bytes = readFileSync(file);
  // Width and height are in the PNG header.
  const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  const width = Math.min(w, name === 'history' ? 1800 : name === 'popup' ? 720 : 900);
  await frame.setViewportSize({ width, height: Math.round((h * width) / w) });
  await frame.setContent(`<body style="margin:0"><img style="display:block;width:100%" src="data:image/png;base64,${bytes.toString('base64')}"></body>`);
  await frame.locator('img').evaluate((img) => img.decode());
  await frame.screenshot({ path: join(SITE, `${name}.jpg`), type: 'jpeg', quality: 84 });
}
await ctx.close();

// ---- slides -------------------------------------------------------------------
const icons = Object.fromEntries(
  [...readFileSync(join(ROOT, 'src', 'brand', 'icons.ts'), 'utf8').matchAll(/^ {2}"(\w+)": ("<svg[^\n]*"),?$/gm)]
    .filter(([, k]) => ['chatgpt', 'claude', 'gemini', 'perplexity', 'grok', 'deepseek'].includes(k))
    .map(([, k, v]) => [k, JSON.parse(v)]),
);
const fonts = (f) => url(join(ROOT, 'public', 'fonts', f));
const CSS = `
@font-face { font-family: "Inter Tight"; src: url("${fonts('InterTight-Bold.ttf')}"); font-weight: 700; }
@font-face { font-family: "Inter Tight"; src: url("${fonts('InterTight-SemiBold.ttf')}"); font-weight: 600; }
@font-face { font-family: "Inter"; src: url("${fonts('Inter-Regular.ttf')}"); font-weight: 400; }
@font-face { font-family: "Inter"; src: url("${fonts('Inter-Medium.ttf')}"); font-weight: 500; }
@font-face { font-family: "Inter"; src: url("${fonts('Inter-SemiBold.ttf')}"); font-weight: 600; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { width: var(--w); height: var(--h); overflow: hidden; position: relative; font-family: Inter, sans-serif; color: #1d1d1f;
  -webkit-font-smoothing: antialiased; letter-spacing: -0.01em;
  background: radial-gradient(1200px 700px at 0% 0%, #e3f4ec 0%, transparent 55%), radial-gradient(900px 700px at 100% 100%, #e6edfb 0%, transparent 60%), #f5f5f7; }
body.dark { color: #f5f5f7; background: radial-gradient(1000px 700px at 0% 0%, #0d2a20 0%, transparent 55%), radial-gradient(900px 700px at 100% 100%, #111a33 0%, transparent 60%), #000; }
.eyebrow { font: 600 17px/1 Inter, sans-serif; color: #0e9f6e; letter-spacing: 0; margin: 0 0 16px; }
body.dark .eyebrow { color: #19c37d; }
h1 { font: 700 58px/1.04 "Inter Tight", sans-serif; letter-spacing: -0.035em; margin: 0; text-wrap: balance; }
p.sub { font: 400 21px/1.42 Inter, sans-serif; color: #6e6e73; margin: 20px 0 0; letter-spacing: -0.012em; }
body.dark p.sub { color: #a1a1a6; }
.copy { position: absolute; left: 80px; top: 92px; width: 500px; }
.paper { position: absolute; border-radius: 6px; box-shadow: 0 0 0 0.5px rgba(0,0,0,.12), 0 24px 60px rgba(0,0,0,.16), 0 4px 14px rgba(0,0,0,.06); }
body.dark .paper { box-shadow: 0 0 0 0.5px rgba(255,255,255,.12), 0 24px 60px rgba(0,0,0,.6); }
.popup { position: absolute; border-radius: 16px; box-shadow: 0 0 0 0.5px rgba(0,0,0,.14), 0 30px 70px rgba(0,0,0,.22), 0 6px 18px rgba(0,0,0,.08); }
body.dark .popup { box-shadow: 0 0 0 0.5px rgba(255,255,255,.16), 0 30px 70px rgba(0,0,0,.7); }
.logos { display: flex; gap: 12px; margin-top: 36px; }
.logos span { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; background: #fff; box-shadow: 0 0 0 0.5px rgba(0,0,0,.08), 0 4px 12px rgba(0,0,0,.06); color: #1d1d1f; }
.logos svg { width: 24px; height: 24px; }
.brand { display: flex; align-items: center; gap: 12px; font: 600 20px/1 "Inter Tight", sans-serif; margin: 0 0 40px; }
.brand img { width: 44px; height: 44px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 30px; }
.chips span { font: 500 15px/1 Inter, sans-serif; padding: 9px 14px; border-radius: 99px; background: rgba(255,255,255,.75); box-shadow: 0 0 0 0.5px rgba(0,0,0,.08); color: #3a3a3c; }
body.dark .chips span { background: rgba(255,255,255,.08); color: #e5e5ea; box-shadow: none; }
`;
const icon = url(join(ROOT, 'public', 'icon', '128.png'));
const logos = `<div class="logos">${Object.values(icons)
  .map((svg) => `<span>${svg}</span>`)
  .join('')}</div>`;

const slides = {
  'screenshot-1-hero': {
    w: 1280,
    h: 800,
    html: `<div class="copy"><div class="brand"><img src="${icon}" alt="">Chat2PDF</div>
      <h1>Every AI chat, beautifully typeset.</h1>
      <p class="sub">Save ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek conversations as PDF, Word, web pages and Markdown, right on your device.</p>${logos}</div>
      <img class="paper" src="${url(light[0])}" style="left:700px;top:60px;width:500px">
      <img class="popup" src="${url(popupLight)}" style="left:600px;top:258px;width:300px">`,
  },
  'screenshot-2-pdf': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="width:430px"><p class="eyebrow">PDF</p><h1>Math, code and tables, typeset for real.</h1>
      <p class="sub">Vector equations, highlighted code, citations and images. Selectable text, clickable links and a bookmark for every message.</p></div>
      <img class="paper" src="${url(light[1])}" style="left:560px;top:110px;width:440px;transform:rotate(-2deg)">
      <img class="paper" src="${url(light[0])}" style="left:760px;top:60px;width:450px">`,
  },
  'screenshot-3-word': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="width:430px"><p class="eyebrow">Word</p><h1>Equations you can edit in Word.</h1>
      <p class="sub">Native headings, tables and lists. LaTeX becomes real Word equations, not pictures, and the fonts travel with the file.</p></div>
      <img class="paper" src="${url(word[1])}" style="left:560px;top:110px;width:440px;transform:rotate(-2deg)">
      <img class="paper" src="${url(word[0])}" style="left:760px;top:60px;width:450px">`,
  },
  'screenshot-4-reading': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="width:440px"><p class="eyebrow">Reading comfort</p><h1>Made for every reader.</h1>
      <p class="sub">Presets for dyslexia, ADHD, low vision and visual stress, with a live preview. Fonts, spacing and page colour carry into the PDF and the Word file.</p>
      <div class="chips"><span>Lexend</span><span>Atkinson Hyperlegible</span><span>OpenDyslexic</span><span>Cream page</span><span>Bold, not italics</span></div></div>
      <img class="paper" src="${url(dyslexia)}" style="left:720px;top:60px;width:480px">
      <img class="popup" src="${url(popupReading)}" style="left:590px;top:250px;width:300px">`,
  },
  'screenshot-5-private': {
    w: 1280,
    h: 800,
    dark: true,
    html: `<div class="copy" style="width:440px"><p class="eyebrow">Private by design</p><h1>Your chats never leave your device.</h1>
      <p class="sub">Typst runs inside the extension and typesets everything locally. No account, no analytics, no uploads. Light or dark pages, A4 or Letter.</p></div>
      <img class="paper" src="${url(dark[1])}" style="left:560px;top:110px;width:440px;transform:rotate(-2deg)">
      <img class="paper" src="${url(dark[0])}" style="left:760px;top:60px;width:450px">
      <img class="popup" src="${url(popupDark)}" style="left:470px;top:440px;width:250px">`,
  },
  'feature-several-chats': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="width:470px"><p class="eyebrow">Several chats</p><h1>Your history, in one file.</h1>
      <p class="sub">Search your ChatGPT or Claude chats, tick the ones you want and get a single ZIP: every chat typeset, dated and linked from an index page.</p></div>
      <img class="paper" src="${url(dyslexia)}" style="left:900px;top:150px;width:330px;transform:rotate(5deg)">
      <img class="paper" src="${url(word[0])}" style="left:850px;top:110px;width:330px;transform:rotate(1deg)">
      <img class="paper" src="${url(light[0])}" style="left:790px;top:80px;width:340px;transform:rotate(-3deg)">
      <img class="popup" src="${url(popupMany)}" style="left:610px;top:150px;width:330px">`,
  },
  'feature-looks': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="left:60px;top:58px;width:1160px;text-align:center"><p class="eyebrow">Looks</p><h1 style="font-size:50px">One chat, set like a paper, a magazine or a terminal.</h1></div>
      <img class="paper" src="${url(looks.academic)}" style="left:64px;top:236px;width:368px">
      <img class="paper" src="${url(looks.editorial)}" style="left:456px;top:236px;width:368px">
      <img class="paper" src="${url(looks.terminal)}" style="left:848px;top:236px;width:368px">`,
  },
  'feature-history': {
    w: 1280,
    h: 800,
    html: `<div class="copy" style="left:60px;top:64px;width:1160px;text-align:center"><p class="eyebrow">Your data export</p><h1 style="font-size:50px">Search everything you ever asked.</h1>
      <p class="sub" style="margin-top:14px">Open the file ChatGPT or Claude emails you. Read any chat, or export the ones you want to keep.</p></div>
      <img class="popup" src="${url(historyShot)}" style="left:140px;top:262px;width:1000px">`,
  },
  'promo-small-440x280': {
    w: 440,
    h: 280,
    html: `<div style="position:absolute;left:36px;top:40px"><img src="${icon}" style="width:64px;height:64px" alt="">
      <div style="font:700 38px/1.05 'Inter Tight',sans-serif;letter-spacing:-.035em;margin-top:22px">Chat2PDF</div>
      <div style="font:500 17px/1.35 Inter,sans-serif;color:#6e6e73;margin-top:8px;width:360px">AI chats to beautiful PDF, Word<br>and Markdown, on your device.</div></div>`,
  },
  'promo-marquee-1400x560': {
    w: 1400,
    h: 560,
    html: `<div class="copy" style="top:96px;width:560px"><div class="brand"><img src="${icon}" alt="">Chat2PDF</div>
      <h1 style="font-size:56px">Every AI chat, beautifully typeset.</h1>${logos}</div>
      <img class="paper" src="${url(light[1])}" style="left:770px;top:70px;width:380px;transform:rotate(-2deg)">
      <img class="paper" src="${url(light[0])}" style="left:960px;top:40px;width:390px">
      <img class="popup" src="${url(popupLight)}" style="left:700px;top:250px;width:250px">`,
  },
};

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chromium' });
for (const [name, s] of Object.entries(slides)) {
  const file = join(tmp, `${name}.html`);
  writeFileSync(
    file,
    `<!doctype html><html><head><meta charset="utf-8"><style>:root{--w:${s.w}px;--h:${s.h}px}${CSS}</style></head><body class="${s.dark ? 'dark' : ''}">${s.html}</body></html>`,
  );
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  await page.goto(url(file));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  // The store wants 24-bit images without transparency; JPEG keeps them small.
  await page.screenshot({ path: join(STORE, `${name}.jpg`), type: 'jpeg', quality: 92 });
  await page.close();
  console.log(`store/${name}.jpg`);
}
await browser.close();
rmSync(tmp, { recursive: true, force: true });
