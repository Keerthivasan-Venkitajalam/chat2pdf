// End-to-end test: loads the built extension into Chromium, serves mock
// chatgpt.com, claude.ai, grok.com and chat.deepseek.com sites (sessions,
// conversation APIs, file downloads), drives the popup, and checks the files
// that get downloaded.
//
//   npm run build && npm run e2e
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright';
import { makePng } from './png.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const EXT = join(ROOT, '.output', 'chrome-mv3');
const OUT = join(ROOT, 'out');
const CONV_ID = '68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f';
const CLAUDE_ID = '4b7c2a10-5d6e-4f80-9a1b-2c3d4e5f6a7b';
const fixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'chatgpt-conversation.json'), 'utf8');
const claudeFixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'claude-conversation.json'), 'utf8');
const GROK_ID = '0b6f3c2e-8a41-4d0e-9f7b-5c1a2d3e4f50';
const DEEPSEEK_ID = '7d0c5b1e-2f3a-4c5d-8e9f-0a1b2c3d4e5f';
const grokFixture = JSON.parse(readFileSync(join(ROOT, 'tests', 'fixtures', 'grok-conversation.json'), 'utf8'));
const deepseekFixture = readFileSync(join(ROOT, 'tests', 'fixtures', 'deepseek-history.json'), 'utf8');

if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build the extension first: npm run build');
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), 'c2p-e2e-'));
const profile = join(tmp, 'profile');
mkdirSync(profile, { recursive: true });

const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});

const seen = { auth: 0, conversation: 0, files: 0, claude: 0, grok: 0, grokAssets: 0, deepseek: 0 };
await ctx.route('https://grok.com/**', async (route) => {
  const url = new URL(route.request().url());
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (url.pathname === `/rest/app-chat/conversations_v2/${GROK_ID}`) return json(grokFixture.meta);
  if (url.pathname === `/rest/app-chat/conversations/${GROK_ID}/responses`) {
    seen.grok++;
    return json({ responses: grokFixture.responses });
  }
  if (url.pathname.startsWith('/rest/')) return json({ error: 'not found' }, 404);
  return route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><title>Kalman filter intuition - Grok</title><body><h1>Mock Grok</h1><div id="response-r1"></div><div id="response-r2"></div></body>`,
  });
});
await ctx.route('https://assets.grok.com/**', (route) => {
  seen.grokAssets++;
  return route.fulfill({
    status: 200,
    contentType: 'image/png',
    headers: { 'access-control-allow-origin': 'https://grok.com', 'access-control-allow-credentials': 'true' },
    body: Buffer.from(makePng(300, 200)),
  });
});
await ctx.route('https://chat.deepseek.com/**', async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === '/api/v0/chat/history_messages') {
    if (route.request().headers().authorization !== 'Bearer ds-token') return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
    if (url.searchParams.get('chat_session_id') !== DEEPSEEK_ID) return route.fulfill({ status: 404, body: '' });
    seen.deepseek++;
    return route.fulfill({ status: 200, contentType: 'application/json', body: deepseekFixture });
  }
  return route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><title>Prime sieve in Python - DeepSeek</title><script>localStorage.setItem('userToken', JSON.stringify({ value: 'ds-token' }))</script><body><h1>Mock DeepSeek</h1></body>`,
  });
});
await ctx.route('https://claude.ai/**', async (route) => {
  const url = new URL(route.request().url());
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (url.pathname === '/api/organizations') return json([{ uuid: 'org-1', name: 'Personal', capabilities: ['chat'] }]);
  if (url.pathname === `/api/organizations/org-1/chat_conversations/${CLAUDE_ID}`) {
    seen.claude++;
    return route.fulfill({ status: 200, contentType: 'application/json', body: claudeFixture });
  }
  if (url.pathname.startsWith('/api/org-1/files/')) return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(makePng(360, 200)) });
  if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
  return route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><title>Token bucket rate limiter - Claude</title><body style="font:16px system-ui;padding:40px"><h1>Mock Claude</h1></body>`,
  });
});
await ctx.route('https://chatgpt.com/**', async (route) => {
  const url = new URL(route.request().url());
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (url.pathname === '/api/auth/session') return json({ accessToken: 'test-token', user: { name: 'Test' } });
  if (url.pathname.startsWith('/backend-api/')) {
    if (route.request().headers().authorization !== 'Bearer test-token') return json({ detail: 'unauthorized' }, 401);
    seen.auth++;
    if (url.pathname === `/backend-api/conversation/${CONV_ID}`) {
      seen.conversation++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: fixture });
    }
    const file = /\/backend-api\/files\/(file-[A-Z0-9]+)\/download/.exec(url.pathname);
    if (file) return json({ status: 'success', download_url: `https://chatgpt.com/test-files/${file[1]}.png`, file_name: `${file[1]}.png` });
    return json({ detail: 'not found' }, 404);
  }
  if (url.pathname.startsWith('/test-files/')) {
    seen.files++;
    const big = url.pathname.includes('CHART');
    return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(makePng(big ? 640 : 400, big ? 400 : 240)) });
  }
  return route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: `<!doctype html><title>Softmax, charts and a quick literature check - ChatGPT</title>
      <body style="font:16px system-ui;padding:40px;background:#fff"><h1>Mock ChatGPT</h1><p>Conversation ${CONV_ID}</p></body>`,
  });
});

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
};

try {
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  check(!!extId, `extension loaded (${extId})`);

  const page = await ctx.newPage();
  await page.goto(`https://chatgpt.com/c/${CONV_ID}`);
  await page.waitForTimeout(800);
  const tabOf = (pattern) => sw.evaluate(async (p) => (await chrome.tabs.query({ url: p }))[0]?.id, pattern);
  const tabId = await tabOf('https://chatgpt.com/*');
  check(typeof tabId === 'number', 'found the ChatGPT tab');

  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  const openPopup = async (id) => {
    await popup.goto(`chrome-extension://${extId}/popup.html?tab=${id}`);
    await popup.waitForSelector('#export:not([disabled])', { timeout: 15_000 });
  };
  await openPopup(tabId);
  check((await popup.textContent('#chat'))?.includes('Softmax'), 'popup shows the chat title');
  await popup.screenshot({ path: join(OUT, 'e2e-popup.png') });

  // Playwright routes browser downloads to its own temp folder, so ask the
  // downloads API where the file went.
  const downloadedFile = async (since) => {
    for (let i = 0; i < 100; i++) {
      const items = await sw.evaluate(async () =>
        (await chrome.downloads.search({ orderBy: ['-startTime'], limit: 10 })).map((d) => ({
          filename: d.filename,
          state: d.state,
          start: d.startTime,
          error: d.error,
        })),
      );
      // Playwright saves under GUID names; the newest download is ours, and
      // the content checks below verify its type.
      const hit = items.find((d) => Date.parse(d.start) >= since - 1000);
      if (hit?.state === 'complete') return hit.filename;
      if (hit?.state === 'interrupted') throw new Error(`download interrupted: ${hit.error}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  const exportOnce = async (label, setup) => {
    const since = Date.now();
    await setup();
    await popup.click('#export');
    // (waitForFunction needs eval, which the extension CSP blocks.)
    let state;
    for (let i = 0; i < 900 && !['done', 'error'].includes(state); i++) {
      await popup.waitForTimeout(200);
      state = await popup.getAttribute('#status', 'data-state');
    }
    const msg = await popup.textContent('#status .msg');
    check(state === 'done', `${label}: ${msg}`);
    const file = state === 'done' ? await downloadedFile(since) : undefined;
    check(!!file && existsSync(file), `${label}: file written (${file ? basename(file) : 'nothing'})`);
    return file;
  };

  const t0 = Date.now();
  const pdfPath = await exportOnce('PDF export', async () => {
    await popup.check('input[name="includeReasoning"]');
    await popup.check('input[name="extraFonts"]');
  });
  console.log(`  took ${((Date.now() - t0) / 1000).toFixed(1)} s (includes first WASM load and font downloads)`);
  if (pdfPath) {
    const pdf = readFileSync(pdfPath);
    check(pdf.subarray(0, 5).toString() === '%PDF-', 'PDF header is valid');
    const latin = pdf.toString('latin1');
    check((latin.match(/\/Type\s*\/Page[^s]/g) ?? []).length >= 3, 'PDF has several pages');
    check(/NotoSansTamil/.test(latin), 'Tamil font was fetched and embedded');
    copyFileSync(pdfPath, join(OUT, 'e2e.pdf'));
  }
  await page.bringToFront();
  await page.screenshot({ path: join(OUT, 'e2e-page-toast.png'), timeout: 10_000 }).catch(() => {});
  await popup.bringToFront();

  const docxCheck = (path, label, expect) => {
    const files = unzipSync(new Uint8Array(readFileSync(path)));
    const xml = strFromU8(files['word/document.xml'] ?? new Uint8Array());
    check(!!files['word/document.xml'] && xml.includes('<m:oMath') && !xml.includes('<undefined'), `${label}: Word document with native equations`);
    check(xml.includes(expect), `${label}: contains "${expect}"`);
    check(
      Object.keys(files).some((f) => f.startsWith('word/media/') && !f.endsWith('/')),
      `${label}: images embedded`,
    );
  };

  const docxPath = await exportOnce('Word export (ChatGPT)', () => popup.click('label:has(input[value="docx"])'));
  if (docxPath) {
    docxCheck(docxPath, 'ChatGPT .docx', 'What softmax does');
    copyFileSync(docxPath, join(OUT, 'e2e-chatgpt.docx'));
  }

  const t1 = Date.now();
  const zipPath = await exportOnce('Markdown export', () => popup.click('label:has(input[value="markdown"])'));
  console.log(`  took ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  if (zipPath) {
    const zip = readFileSync(zipPath);
    check(zip.subarray(0, 2).toString() === 'PK', 'ZIP header is valid');
    check(zip.includes(Buffer.from('conversation.md')) && zip.includes(Buffer.from('assets/image-01.png')), 'ZIP has the Markdown and images');
    copyFileSync(zipPath, join(OUT, 'e2e.zip'));
  }

  // ---- Reading comfort ----
  await popup.click('label:has(input[value="pdf"])');
  await popup.selectOption('select[name="profile"]', 'dyslexia');
  await popup.click('#adjust summary');
  await popup.setViewportSize({ width: 360, height: 980 });
  check((await popup.inputValue('select[name="r.font"]')) === 'lexend', 'Dyslexia preset sets the font to Lexend');
  check((await popup.inputValue('select[name="r.tint"]')) === 'cream', 'Dyslexia preset sets a cream page');
  check((await popup.textContent('#profile-help'))?.includes('bold instead of italics'), 'popup explains the preset');
  const previewFont = await popup.$eval('#preview', (el) => getComputedStyle(el).fontFamily);
  check(previewFont.includes('Lexend'), `preview uses the chosen font (${previewFont})`);
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: join(OUT, 'e2e-popup-reading.png') });
  // Changing one setting turns the preset into "Custom".
  await popup.check('input[name="r.wordAnchors"]');
  check((await popup.inputValue('select[name="profile"]')) === 'custom', 'editing a setting switches to Custom');
  check((await popup.$$eval('#preview b', (els) => els.length)) > 3, 'preview shows bold word beginnings');
  await popup.uncheck('input[name="r.wordAnchors"]');

  const readingPdf = await exportOnce('PDF export (dyslexia-friendly)', async () => {});
  if (readingPdf) {
    const latin = readFileSync(readingPdf).toString('latin1');
    check(/Lexend/.test(latin), 'dyslexia PDF embeds Lexend');
    copyFileSync(readingPdf, join(OUT, 'e2e-dyslexia.pdf'));
  }
  const readingDocx = await exportOnce('Word export (dyslexia-friendly)', () => popup.click('label:has(input[value="docx"])'));
  if (readingDocx) {
    const files = unzipSync(new Uint8Array(readFileSync(readingDocx)));
    check(strFromU8(files['word/styles.xml']).includes('w:ascii="Lexend"'), 'dyslexia .docx uses Lexend');
    check(
      Object.keys(files).some((f) => f.startsWith('word/fonts/') && !f.endsWith('/')),
      'dyslexia .docx embeds the font file',
    );
    check(strFromU8(files['word/document.xml']).includes('w:background w:color="FBF5E6"'), 'dyslexia .docx has the cream page colour');
    copyFileSync(readingDocx, join(OUT, 'e2e-dyslexia.docx'));
  }
  // Back to the standard look for the remaining checks.
  await popup.selectOption('select[name="profile"]', 'standard');
  await popup.setViewportSize({ width: 360, height: 600 });

  // ---- keyboard shortcut: the same handler, called directly (tests can't press extension shortcuts) ----
  const command = await sw.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === 'export-chat'));
  check(!!command, `keyboard shortcut is registered (${command?.shortcut || 'no key assigned in this profile'})`);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get('options')).options?.format);
  const pressedAt = Date.now();
  const started = await sw.evaluate((id) => self.c2pExportTab(id), tabId);
  check(started?.ok === true, `shortcut starts an export without the popup (${started?.error ?? started?.jobId})`);
  const shortcutFile = started?.ok ? await downloadedFile(pressedAt) : undefined;
  check(
    saved === 'docx' && !!shortcutFile && readFileSync(shortcutFile).subarray(0, 2).toString() === 'PK',
    `shortcut exports with the saved settings (${saved})`,
  );
  const elsewhere = await sw.evaluate(async () => {
    const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
    const res = await self.c2pExportTab(tab.id);
    await chrome.tabs.remove(tab.id);
    return res;
  });
  check(elsewhere.ok === false, `shortcut does nothing on other pages (${elsewhere.error})`);

  check(seen.conversation >= 5 && seen.files >= 10, `mock ChatGPT API was used (conversation ×${seen.conversation}, files ×${seen.files})`);

  // ---- Claude ----
  const claudePage = await ctx.newPage();
  await claudePage.goto(`https://claude.ai/chat/${CLAUDE_ID}`);
  await claudePage.waitForTimeout(800);
  const claudeTab = await tabOf('https://claude.ai/*');
  await openPopup(claudeTab);
  check((await popup.textContent('#site')) === 'Claude', 'popup recognises Claude');
  check((await popup.textContent('#chat'))?.includes('Token bucket'), 'popup shows the Claude chat title');
  const claudePdf = await exportOnce('PDF export (Claude)', () => popup.click('label:has(input[value="pdf"])'));
  if (claudePdf) {
    const pdf = readFileSync(claudePdf);
    check(pdf.subarray(0, 5).toString() === '%PDF-', 'Claude PDF header is valid');
    copyFileSync(claudePdf, join(OUT, 'e2e-claude.pdf'));
  }
  const claudeDocx = await exportOnce('Word export (Claude)', () => popup.click('label:has(input[value="docx"])'));
  if (claudeDocx) {
    docxCheck(claudeDocx, 'Claude .docx', 'static backoff');
    copyFileSync(claudeDocx, join(OUT, 'e2e-claude.docx'));
  }
  check(seen.claude >= 2, `mock Claude API was used (×${seen.claude})`);
  await claudePage.close();

  // ---- New formats and choosing messages (ChatGPT) ----
  await page.bringToFront();
  await openPopup(tabId);
  const htmlPath = await exportOnce('Web page export (ChatGPT)', () => popup.click('label:has(input[value="html"])'));
  if (htmlPath) {
    const html = readFileSync(htmlPath, 'utf8');
    check(html.startsWith('<!doctype html>') && html.includes('<math'), 'web page has native MathML');
    check(/<img src="data:image\/png;base64,/.test(html), 'web page embeds images');
    check(!/<(img|script|link)[^>]+(src|href)="https?:/.test(html), 'web page loads nothing from the network');
    copyFileSync(htmlPath, join(OUT, 'e2e-chatgpt.html'));
  }
  const txtPath = await exportOnce('Text export (ChatGPT)', () => popup.click('label:has(input[value="txt"])'));
  if (txtPath) check(readFileSync(txtPath, 'utf8').includes('\nYou:\n'), 'text transcript has speaker labels');

  await popup.click('label:has(input[value="json"])');
  await popup.setViewportSize({ width: 360, height: 900 });
  await popup.selectOption('select[name="messages"]', 'choose');
  await popup.waitForSelector('#picker-list input', { timeout: 20_000 });
  const total = await popup.$$eval('#picker-list input', (els) => els.length);
  check(total >= 4, `message picker lists the chat (${total} messages)`);
  await popup.click('button[data-pick="none"]');
  check(await popup.isDisabled('#export'), 'Export disabled with no messages chosen');
  await popup.locator('#picker-list input').nth(0).check();
  await popup.locator('#picker-list input').nth(1).check();
  check((await popup.textContent('#picker-count'))?.startsWith('2 of'), 'picker counts the choice');
  await popup.screenshot({ path: join(OUT, 'e2e-popup-picker.png'), timeout: 10_000 }).catch(() => {});
  const jsonPath = await exportOnce('JSON export (2 chosen messages)', async () => {});
  if (jsonPath) {
    const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
    check(data.messages?.length === 2, `JSON has only the chosen messages (${data.messages?.length})`);
  }
  await popup.selectOption('select[name="messages"]', 'all');
  await popup.click('label:has(input[value="pdf"])');
  await popup.setViewportSize({ width: 360, height: 600 });

  // ---- Grok (with a Mermaid diagram drawn by the engine) ----
  const grokPage = await ctx.newPage();
  await grokPage.goto(`https://grok.com/c/${GROK_ID}`);
  await grokPage.waitForTimeout(800);
  const grokTab = await tabOf('https://grok.com/*');
  await openPopup(grokTab);
  check((await popup.textContent('#site'))?.startsWith('Grok'), 'popup recognises Grok');
  const grokHtml = await exportOnce('Web page export (Grok)', () => popup.click('label:has(input[value="html"])'));
  if (grokHtml) {
    const html = readFileSync(grokHtml, 'utf8');
    const svg = /<figure class="diagram"><img src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html);
    const drawn = svg ? Buffer.from(svg[1], 'base64').toString('utf8') : '';
    check(drawn.includes('<svg') && drawn.includes('Predict') && drawn.includes('Update'), 'Mermaid diagram drawn in the browser');
    check(!/<foreignObject/i.test(drawn), 'diagram uses plain SVG text (no HTML labels)');
    check(html.includes('[1]</a>') && !html.includes('grok:render'), 'Grok citations became links');
    copyFileSync(grokHtml, join(OUT, 'e2e-grok.html'));
  }
  const grokPdf = await exportOnce('PDF export (Grok, diagram + contents page)', async () => {
    await popup.click('label:has(input[value="pdf"])');
    await popup.check('input[name="contents"]');
  });
  if (grokPdf) {
    const msg = await popup.textContent('#status .msg');
    check(!/diagram/.test(msg ?? ''), 'no diagram fell back to source');
    copyFileSync(grokPdf, join(OUT, 'e2e-grok.pdf'));
  }
  const grokDocx = await exportOnce('Word export (Grok)', () => popup.click('label:has(input[value="docx"])'));
  if (grokDocx) {
    const files = unzipSync(new Uint8Array(readFileSync(grokDocx)));
    const xml = strFromU8(files['word/document.xml']);
    check(!xml.includes('flowchart LR') && (xml.match(/<w:drawing>/g) ?? []).length >= 3, 'Word has the diagram as a picture');
    copyFileSync(grokDocx, join(OUT, 'e2e-grok.docx'));
  }
  await popup.uncheck('input[name="contents"]').catch(() => {});
  check(seen.grok >= 3 && seen.grokAssets >= 2, `mock Grok API was used (×${seen.grok}, assets ×${seen.grokAssets})`);
  await grokPage.close();

  // ---- DeepSeek ----
  const dsPage = await ctx.newPage();
  await dsPage.goto(`https://chat.deepseek.com/a/chat/s/${DEEPSEEK_ID}`);
  await dsPage.waitForTimeout(800);
  const dsTab = await tabOf('https://chat.deepseek.com/*');
  await openPopup(dsTab);
  check((await popup.textContent('#site'))?.startsWith('DeepSeek'), 'popup recognises DeepSeek');
  const dsMd = await exportOnce('Markdown export (DeepSeek)', () => popup.click('label:has(input[value="markdown"])'));
  if (dsMd) {
    const md = readFileSync(dsMd, 'utf8');
    check(
      md.includes('[[1]](https://en.wikipedia.org/wiki/Sieve_of_Eratosthenes)') && !md.includes('EDITED-AWAY'),
      'DeepSeek Markdown has linked citations and the right branch',
    );
  }
  const dsPdf = await exportOnce('PDF export (DeepSeek)', () => popup.click('label:has(input[value="pdf"])'));
  if (dsPdf) copyFileSync(dsPdf, join(OUT, 'e2e-deepseek.pdf'));
  check(seen.deepseek >= 2, `mock DeepSeek API was used (×${seen.deepseek})`);
  await dsPage.close();

  // Not a conversation page: the popup should say so and keep Export disabled.
  await page.goto('https://chatgpt.com/');
  await page.waitForTimeout(500);
  await popup.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  for (let i = 0; i < 50 && (await popup.textContent('#chat'))?.includes('Looking'); i++) await popup.waitForTimeout(100);
  check((await popup.textContent('#chat'))?.includes('Open a ChatGPT conversation'), 'home page is rejected politely');
  check(await popup.isDisabled('#export'), 'Export disabled off-conversation');
} finally {
  await ctx.close();
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
