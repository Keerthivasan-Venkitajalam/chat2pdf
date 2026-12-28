// End-to-end test: loads the built extension into Chromium, serves mock
// chatgpt.com, claude.ai, grok.com and chat.deepseek.com sites (sessions,
// conversation APIs, file downloads), drives the popup, and checks the files
// that get downloaded.
//
//   npm run build && npm run e2e
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { chromium } from 'playwright';
import { makePng } from './png.mjs';
import { chatgptExport, claudeExport } from './sample-export.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const EXT = join(ROOT, '.output', 'chrome-mv3');
const OUT = join(ROOT, 'out');
const CONV_ID = '68ee1d2a-1111-4c2b-9a77-0f0f0f0f0f0f';
const CLAUDE_ID = '4b7c2a10-5d6e-4f80-9a1b-2c3d4e5f6a7b';
const CHAT_B = '68ee1d2a-2222-4c2b-9a77-0f0f0f0f0f0f';
const CHAT_GONE = '68ee1d2a-3333-4c2b-9a77-0f0f0f0f0f0f';
const CHAT_OLD = '68ee1d2a-4444-4c2b-9a77-0f0f0f0f0f0f';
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
  // PW_CHANNEL=msedge uses the installed Edge instead of Playwright's own Chromium.
  channel: process.env.PW_CHANNEL ?? 'chromium',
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
    // History for "Several chats": two good chats, one deleted since, newest first.
    if (url.pathname === '/backend-api/conversations') {
      seen.list = (seen.list ?? 0) + 1;
      const offset = Number(url.searchParams.get('offset'));
      const chat = (id, title, day) => ({ id, title, update_time: `2026-12-${day}T09:00:00.000000Z` });
      const items = [
        chat(CONV_ID, 'Softmax, charts and a quick literature check', '12'),
        chat(CHAT_B, 'Softmax: follow-up / notes?', '11'),
        chat(CHAT_GONE, 'Deleted chat', '10'),
      ];
      for (let i = 0; i < 47; i++) items.push(chat(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Older chat ${i + 1}`, '01'));
      return json({ items: offset ? [chat(CHAT_OLD, 'Oldest chat of all', '01')] : items, total: 51, limit: 50, offset });
    }
    if (url.pathname === `/backend-api/conversation/${CHAT_B}` || url.pathname === `/backend-api/conversation/${CHAT_OLD}`) {
      // The first read of chat B is rate-limited, as ChatGPT does under load.
      if (url.pathname.endsWith(CHAT_B) && !seen.limited) {
        seen.limited = 1;
        return json({ detail: 'Too many requests' }, 429);
      }
      return json({ ...JSON.parse(fixture), title: url.pathname.endsWith(CHAT_B) ? 'Softmax: follow-up / notes?' : 'Oldest chat of all' });
    }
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
  // In GitHub Actions, a failed check also becomes an annotation on the run.
  if (!ok && process.env.GITHUB_ACTIONS) console.log(`::error title=e2e::${String(label).replace(/\r?\n/g, ' ')}`);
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

  // Nothing is read before the person agrees, whichever way an export is started.
  const asked = await sw.evaluate(async (id) => {
    const ask = (message) => chrome.tabs.sendMessage(id, message);
    const options = { format: 'pdf' };
    return {
      ping: await ask({ type: 'c2p:ping' }),
      refused: await Promise.all([
        ask({ type: 'c2p:start', options }),
        ask({ type: 'c2p:outline' }),
        ask({ type: 'c2p:list' }),
        ask({ type: 'c2p:start-batch', options, chats: [] }),
        self.c2pExportTab(id),
      ]),
    };
  }, tabId);
  check(
    asked.ping.conversation && asked.refused.every((r) => r.ok === false && r.error.includes('agree')) && !seen.auth && !seen.conversation,
    `before consent, every way to read a chat is refused and the site is not contacted (${asked.refused.filter((r) => !r.ok).length} of ${asked.refused.length})`,
  );
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  const openPopup = async (id) => {
    await popup.goto(`chrome-extension://${extId}/popup.html?tab=${id}`);
    await popup.locator('#agree:visible, #export:not([disabled]):visible').first().waitFor({ timeout: 15_000 });
    if (await popup.isVisible('#agree')) {
      check(!(await popup.isVisible('#export')) && !(await popup.textContent('#chat'))?.includes('Softmax'), 'the first popup only explains and asks');
      await popup.screenshot({ path: join(OUT, 'e2e-consent.png') });
      await popup.click('#agree');
    }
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

  // ---- Copy: rich text on the clipboard, for Docs, Notion, Word ----
  // Extension pages can't be granted clipboard access in automation, so record what the popup writes.
  await popup.evaluate(() => {
    navigator.clipboard.write = async ([item]) => {
      const read = async (type) => (item.types.includes(type) ? (await item.getType(type)).text() : '');
      window.__clip = { types: item.types, html: await read('text/html'), text: await read('text/plain') };
    };
  });
  await popup.click('#copy');
  let copyState;
  for (let i = 0; i < 300 && !['done', 'error'].includes(copyState); i++) {
    await popup.waitForTimeout(200);
    copyState = await popup.getAttribute('#status', 'data-state');
  }
  check(copyState === 'done', `Copy: ${await popup.textContent('#status .msg')}`);
  const clip = await popup.evaluate(() => window.__clip ?? { html: '', text: '' });
  check(clip.html.includes('softmax') && clip.html.includes('<h1'), 'Copy puts the chat on the clipboard as HTML');
  check(!clip.html.includes('@font-face'), 'Copy leaves fonts out of the clipboard');
  check(
    clip.text.includes('softmax') && !/<(h1|p|div|math|span)\b/.test(clip.text),
    `Copy also puts plain text on the clipboard (${clip.text.length} characters)`,
  );
  check(/\$[^$\n]*\\[a-z]+/.test(clip.text), 'plain text keeps math as TeX');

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
  await popup.selectOption('select[name="profile"]', 'standard');

  // ---- Looks and the phone page ----
  await popup.click('label:has(input[value="pdf"])');
  check((await popup.locator('.looks svg').count()) === 5, 'popup draws a small page for each look');
  await popup.click('label:has(input[value="editorial"])');
  check((await popup.$eval('#preview', (el) => getComputedStyle(el).fontFamily)).includes('Source Serif 4'), 'the sample shows the Editorial look');
  check((await popup.textContent('#look-help'))?.includes('magazine'), 'popup describes the look');
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: join(OUT, 'e2e-popup-look.png') });
  await popup.click('label:has(input[value="phone"])');
  const lookPdf = await exportOnce('PDF export (Editorial, phone page)', async () => {});
  if (lookPdf) {
    const latin = readFileSync(lookPdf).toString('latin1');
    check(/SourceSerif4/.test(latin) && /LibertinusMath/.test(latin), 'Editorial PDF embeds its text and formula fonts');
    check(/\/MediaBox\s*\[\s*0 0 255\.\d+ 510\.\d+/.test(latin), 'the page is 90 by 180 mm');
    copyFileSync(lookPdf, join(OUT, 'e2e-look.pdf'));
  }
  const lookDocx = await exportOnce('Word export (Academic)', async () => {
    await popup.click('label:has(input[value="academic"])');
    await popup.click('label:has(input[value="a4"])');
    await popup.click('label:has(input[value="docx"])');
  });
  if (lookDocx) {
    const files = unzipSync(new Uint8Array(readFileSync(lookDocx)));
    check(strFromU8(files['word/fontTable.xml'] ?? new Uint8Array()).includes('Libertinus Serif'), 'Academic .docx embeds its font');
    copyFileSync(lookDocx, join(OUT, 'e2e-look.docx'));
  }
  // Back to the standard look for the remaining checks.
  await popup.click('label:has(input[value="classic"])');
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

  // Not a conversation page: no single chat to export, but the history can be.
  await page.goto('https://chatgpt.com/');
  await page.waitForTimeout(500);
  await popup.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`);
  for (let i = 0; i < 50 && (await popup.textContent('#chat'))?.includes('Looking'); i++) await popup.waitForTimeout(100);
  check((await popup.textContent('#chat'))?.includes('Pick chats below'), 'home page offers several chats instead');
  check(await popup.isDisabled('input[name="scope"][value="this"]'), '"This chat" is off on the home page');
  await popup.waitForSelector('#chats-list li[data-title]');
  check(await popup.isDisabled('#export'), 'Export disabled until a chat is picked');
  const rows = () => popup.$$eval('#chats-list li[data-title]:not([hidden])', (els) => els.length);
  check((await rows()) === 50, 'first page of the history is listed');
  await popup.click('#chats-more');
  await popup.waitForSelector(`#chats-list input[value="${CHAT_OLD}"]`);
  check((await rows()) === 51 && !(await popup.isVisible('#chats-more')), 'older chats load, and the end is recognised');
  await popup.fill('#chats-search', 'OLDER chat 4');
  // Words match separately: 4, 14, 24, 34 and 40 to 47.
  check((await rows()) === 12, `search narrows the list (${await rows()})`);
  await popup.fill('#chats-search', '');
  for (const id of [CHAT_OLD, CHAT_GONE, CHAT_B, CONV_ID]) await popup.check(`#chats-list input[value="${id}"]`);
  await popup.setViewportSize({ width: 360, height: 760 });
  check((await popup.textContent('#export')) === 'Export 4 Chats', 'button counts the chats');
  await popup.screenshot({ path: join(OUT, 'e2e-popup-several.png') });

  // The export bar must cover whatever scrolls under it (the format labels once showed through).
  // A short window puts the Appearance and Paper controls right beneath it.
  await popup.setViewportSize({ width: 360, height: 620 });
  // Let the spring-animated panels settle, then scroll a control to sit right under the bar, so
  // the check does not depend on how far the list happened to push the page.
  await popup.waitForTimeout(900);
  await popup.evaluate(() => {
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const mid = dock.top + dock.height / 2;
    const labels = [...document.querySelectorAll('.segmented label')].filter((l) => l.checkVisibility());
    // The nearest control below the bar's middle can always be scrolled up into it.
    const label = labels.find((l) => l.getBoundingClientRect().top > mid) ?? labels.at(-1);
    const r = label.getBoundingClientRect();
    document.scrollingElement.scrollBy(0, r.top + r.height / 2 - mid);
  });
  await popup.waitForTimeout(200);
  const covered = await popup.evaluate(() => {
    const dock = document.querySelector('.dock').getBoundingClientRect();
    return [...document.querySelectorAll('.segmented label')]
      .filter((l) => l.checkVisibility())
      .map((l) => ({ name: l.textContent.trim(), r: l.getBoundingClientRect() }))
      .map(({ name, r }) => ({ name, x: r.left + r.width / 2, y: r.top + r.height / 2 }))
      .filter(({ y }) => y > dock.top && y < dock.bottom)
      .map(({ name, x, y }) => ({ name, through: !document.elementFromPoint(x, y)?.closest('.dock') }));
  });
  const through = covered.filter((c) => c.through).map((c) => c.name);
  check(covered.length > 0 && !through.length, `export bar covers the controls under it (${through.join(', ') || covered.map((c) => c.name).join(', ')})`);
  await popup.setViewportSize({ width: 360, height: 760 });

  const runBatch = async (during) => {
    const since = Date.now();
    await popup.click('#export');
    const messages = new Set();
    let state;
    for (let i = 0; i < 1200 && !['done', 'error'].includes(state); i++) {
      await popup.waitForTimeout(100);
      messages.add(await popup.textContent('#status .msg'));
      state = await popup.getAttribute('#status', 'data-state');
      await during?.([...messages].at(-1));
    }
    return { state, messages: [...messages], file: state === 'done' ? await downloadedFile(since) : undefined };
  };
  const batch = await runBatch();
  check(batch.state === 'done', `several chats: ${batch.messages.at(-1)}`);
  check(
    batch.messages.some((m) => m.includes('asked to slow down')),
    'a rate limit is waited out',
  );
  if (batch.file) {
    const files = unzipSync(new Uint8Array(readFileSync(batch.file)));
    const names = Object.keys(files).sort();
    check(
      JSON.stringify(names) ===
        JSON.stringify([
          '2026-12-01 Oldest chat of all.pdf',
          '2026-12-11 Softmax follow-up notes.pdf',
          '2026-12-12 Softmax, charts and a quick literature check.pdf',
          'index.html',
        ]),
      `ZIP holds the chats and an index (${names.join(', ')})`,
    );
    check(
      names.filter((n) => n.endsWith('.pdf')).every((n) => strFromU8(files[n].subarray(0, 5)) === '%PDF-' && files[n].length > 50_000),
      'every PDF in the ZIP is complete',
    );
    const index = strFromU8(files['index.html']);
    check(
      index.includes('Deleted chat') && index.includes('not found') && index.includes('Softmax: follow-up / notes?'),
      'index lists every chat and why one is missing',
    );
    const view = await ctx.newPage();
    await view.setContent(index);
    await view.screenshot({ path: join(OUT, 'e2e-batch-index.png') });
    await view.close();
  }
  // Stop after the first chat: what is finished is saved.
  let pressed = false;
  const stopped = await runBatch(async (m) => {
    if (pressed || !m?.startsWith('Chat 2 of')) return;
    pressed = true;
    await popup.click('#export');
  });
  const kept = stopped.file ? Object.keys(unzipSync(new Uint8Array(readFileSync(stopped.file)))) : [];
  check(
    pressed && stopped.state === 'done' && kept.includes('index.html') && kept.length >= 2 && kept.length < 4,
    `Stop saves what is done (${kept.length - 1} of 4 chats)`,
  );

  // ---------- The official data exports, with no ChatGPT or Claude tab involved ----------
  console.log('\nData exports');
  check((await popup.getAttribute('#archive', 'href')) === '/archive.html' && (await popup.isVisible('#archive')), 'popup links to the data export page');
  const sites = { ...seen };
  const archive = await ctx.newPage();
  const problems = [];
  archive.on('pageerror', (e) => problems.push(e.message));
  await archive.goto(`chrome-extension://${extId}/archive.html`);
  const asFile = (name, bytes) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
  await archive.setInputFiles('#file', asFile('holiday.zip', zipSync({ 'a.txt': strToU8('hi') })));
  await archive.waitForSelector('#problem:not([hidden])');
  check((await archive.textContent('#problem'))?.includes('There are no chats in this file'), 'a ZIP without chats is explained');
  await archive.setInputFiles('#file', [asFile('chatgpt.zip', chatgptExport()), asFile('data-batch-0000.zip', claudeExport())]);
  await archive.waitForSelector('#list li');
  check((await archive.textContent('#summary')) === '252 chats', `opens two exports at once (${await archive.textContent('#summary')})`);
  check((await archive.textContent('#about'))?.startsWith('From ChatGPT and Claude, '), `says what they hold (${await archive.textContent('#about')})`);
  check((await archive.locator('#list input').count()) === 200, 'long lists are drawn a part at a time');
  await archive.locator('#list li.more').scrollIntoViewIfNeeded();
  for (let i = 0; i < 40 && (await archive.locator('#list input').count()) < 252; i++) await archive.waitForTimeout(100);
  check((await archive.locator('#list input').count()) === 252, 'and continue on scrolling');
  const find = async (words) => {
    await archive.fill('#search', words);
    await archive.waitForTimeout(500); // the search waits for a pause in typing
    return archive.locator('#list li b').allTextContents();
  };
  check((await find('PHOTOSYNTHESIS')).join() === 'Older chat 7', 'search reads the messages, not only titles');
  check((await archive.locator('#list mark').allTextContents()).join() === 'photosynthesis', 'and marks what it found');
  check((await find('least light')).join() === 'Which plants need the least light?', 'an untitled chat is named by its first question');
  check((await find('no such words')).length === 0 && (await archive.textContent('#list'))?.includes('No chats match'), 'says when nothing matches');
  check(await archive.isDisabled('#export'), 'Export is off until a chat is chosen');

  await find('softmax');
  const reading = ctx.waitForEvent('page');
  await archive.locator('#list li').first().hover();
  await archive.locator('.read').first().click();
  const tab = await reading;
  await tab.waitForSelector('math');
  check(tab.url().startsWith('blob:') && (await tab.locator('img').count()) >= 2, 'Read opens a chat as a page, with its equations and images');
  await tab.close();

  await archive.locator('#list input').first().check();
  await find('token bucket');
  await archive.locator('#list input').first().check();
  await archive.selectOption('select[name="format"]', 'pdf');
  check((await archive.textContent('#export')) === 'Export 2 Chats', 'the choice is kept across searches');
  let download = archive.waitForEvent('download', { timeout: 120_000 });
  await archive.click('#export');
  const both = await download;
  const bothPath = join(OUT, 'e2e-archive.zip');
  await both.saveAs(bothPath);
  const inside = unzipSync(new Uint8Array(readFileSync(bothPath)));
  const pdfs = Object.keys(inside).filter((n) => n.endsWith('.pdf'));
  check(/^ChatGPT and Claude chats .+ \(2 chats\)\.zip$/.test(both.suggestedFilename()), `saves one ZIP (${both.suggestedFilename()})`);
  check(
    pdfs.length === 2 && pdfs.every((n) => strFromU8(inside[n].subarray(0, 5)) === '%PDF-' && inside[n].length > 50_000),
    `with both PDFs (${pdfs.join(', ')})`,
  );
  check(!strFromU8(inside['index.html']).includes('could not be loaded'), 'and the images that came with the export');

  // One chat is saved as the file itself.
  await archive.click('#none');
  await archive.locator('#list input').first().check();
  await archive.selectOption('select[name="format"]', 'docx');
  download = archive.waitForEvent('download', { timeout: 120_000 });
  await archive.click('#export');
  const one = await download;
  check(one.suggestedFilename() === 'Token bucket rate limiter.docx', `one chat is saved as itself (${one.suggestedFilename()})`);
  check(JSON.stringify(seen) === JSON.stringify(sites), 'neither site was contacted');
  check(!problems.length, `no errors on the page (${problems.join('; ') || 'none'})`);
} finally {
  await ctx.close();
  rmSync(tmp, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll end-to-end checks passed');
process.exit(failures ? 1 : 0);
