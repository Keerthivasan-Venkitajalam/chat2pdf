// Opens the built website in real browsers, from a subfolder as on GitHub Pages: the landing page's
// links, and the web version from sample chats to a finished PDF.
//
//   npm run build:site && npm run e2e:site
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

const ROOT = resolve(import.meta.dirname, '..');
const SITE = join(ROOT, 'out', 'site');
const OUT = join(ROOT, 'out');
if (!existsSync(join(SITE, 'app', 'index.html'))) throw new Error('Build first: npm run build:site');
mkdirSync(OUT, { recursive: true });

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
};
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.startsWith('/chat2pdf/') ? join(SITE, path.slice('/chat2pdf'.length)) : '';
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!file || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}/chat2pdf/`;

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? '✓' : '✗'} ${label}`);
  if (!ok) failures++;
  // In GitHub Actions, a failed check also becomes an annotation on the run.
  if (!ok && process.env.GITHUB_ACTIONS) console.log(`::error title=e2e::${String(label).replace(/\r?\n/g, ' ')}`);
};

// PW_CHANNEL=msedge uses the installed Edge instead of Playwright's own browsers.
const channel = process.env.PW_CHANNEL;
for (const engine of channel ? [chromium] : [chromium, firefox, webkit]) {
  const name = channel ?? engine.name();
  if (!channel && !existsSync(engine.executablePath())) {
    console.log(`- ${name} is not installed, skipped`);
    continue;
  }
  console.log(name);
  const browser = await engine.launch({ channel });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const problems = [];
  const outside = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  page.on('request', (r) => /^(blob|data):/.test(r.url()) || r.url().startsWith(base) || outside.push(r.url()));

  await page.goto(base);
  const broken = [];
  for (const href of await page.locator('a').evaluateAll((as) => as.map((a) => a.href)))
    if (href.startsWith(base) && (await page.request.get(href)).status() !== 200) broken.push(href);
  check(!broken.length, `every link inside the site works (${broken.join(', ') || 'all'})`);
  await page.click('#picks button[value="adhd"]');
  check((await page.locator('#page p b').count()) > 10, 'the reading presets switch');
  await page.goto(`${base}privacy.html`);
  check((await page.textContent('h1')) === 'Chat2PDF privacy policy', 'the privacy policy is published');

  await page.goto(`${base}app/`);
  await page.click('#sample');
  await page.waitForSelector('#list li');
  check((await page.textContent('#summary')) === '12 chats', `sample chats open (${await page.textContent('#summary')})`);
  await page.fill('#search', 'softmax');
  await page.waitForTimeout(500);
  await page.locator('#list input').first().check();
  const began = Date.now();
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await page.click('#export');
  const saved = await download;
  const path = join(OUT, `e2e-site-${name}.pdf`);
  await saved.saveAs(path);
  const pdf = readFileSync(path);
  check(
    pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 50_000,
    `a PDF is typeset in the page (${pdf.length} bytes, ${((Date.now() - began) / 1000).toFixed(1)} s)`,
  );
  await page.selectOption('select[name="profile"]', 'dyslexia');
  await page.reload();
  await page.click('#sample');
  await page.waitForSelector('#list li');
  check((await page.inputValue('select[name="profile"]')) === 'dyslexia', 'settings are remembered');
  // The sample chat has Tamil and Chinese lines, whose fonts are fetched (and nothing is sent).
  const other = [...new Set(outside)].filter((url) => !url.startsWith('https://cdn.jsdelivr.net/fontsource/fonts/noto-sans-'));
  check(outside.length > 0 && !other.length, `other sites are asked for font files only (${other.join(', ') || `${outside.length} Noto fonts`})`);
  check(!problems.length, `no errors (${problems.join('; ') || 'none'})`);
  await browser.close();
}
server.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll website checks passed');
process.exit(failures ? 1 : 0);
