// Builds the website into out/site: the landing page, the privacy policy, and the web version of the
// data export page (the extension's own page and engine, running at a normal address).
//
//   npm run fonts && npm run build:site          then: npx vite preview --outDir out/site
//
// Deployed to GitHub Pages by .github/workflows/pages.yml. Every path is relative, so it works in a
// subfolder such as user.github.io/chat2pdf/.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'vite';
import { engineFiles } from './engine-files.mjs';
import { noEval } from './no-eval.mjs';
import { policyHtml } from './policy.mjs';
import { chatgptExport, claudeExport, SAMPLE_CHATS } from './sample-export.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'out', 'site');
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const REPO = 'https://github.com/Keerthivasan-Venkitajalam/chat2pdf';
/** Store pages. A button appears on the landing page once the store has approved the listing (`live`). */
const STORES = [
  { name: 'Add to Chrome', url: 'https://chromewebstore.google.com/detail/plifcjbfllcnlioifgfieofdehgeeoca', live: true },
  { name: 'Add to Firefox', url: 'https://addons.mozilla.org/firefox/addon/chat2pdf-export/', live: false },
  { name: 'Add to Edge', url: 'https://microsoftedge.microsoft.com/addons/detail/fhmeflboljcgmljmbmdnpnjdfbgleeka', live: false },
];

if (!existsSync(join(ROOT, 'public', 'fonts', 'Inter-Regular.ttf'))) throw new Error('Run "npm run fonts" first');
rmSync(OUT, { recursive: true, force: true });

// ---- the web version -----------------------------------------------------------
// Only this site, plus the font files for scripts the bundled fonts lack. Nothing can be sent anywhere else.
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: https://cdn.jsdelivr.net",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

await build({
  configFile: false,
  root: join(ROOT, 'src', 'entrypoints', 'archive'),
  base: './',
  publicDir: join(ROOT, 'public'),
  resolve: { alias: { '@': join(ROOT, 'src') } },
  logLevel: 'warn',
  build: { outDir: join(OUT, 'app'), emptyOutDir: true, target: 'es2023', chunkSizeWarningLimit: 5000 },
  plugins: [
    noEval,
    {
      name: 'chat2pdf:web-page',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) =>
          html
            .replace('<html lang="en">', '<html lang="en" data-web>')
            .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${APP_CSP}" />`)
            .replace('./main.ts', '../../web/main.ts')
            .replace('href="/licenses.txt"', 'href="licenses.txt"')
            .replace(
              '<p class="fine"><span>The file is read',
              '<p class="fine"><a href="../">About Chat2PDF</a> · <a href="../privacy.html">Privacy policy</a></p>\n        <p class="fine"><span>The file is read',
            ),
      },
    },
  ],
});
for (const f of engineFiles()) {
  const to = join(OUT, 'app', f.relativeDest);
  mkdirSync(dirname(to), { recursive: true });
  if ('contents' in f) writeFileSync(to, f.contents);
  else cpSync(f.absoluteSrc, to);
}
mkdirSync(join(OUT, 'app', 'sample'));
writeFileSync(join(OUT, 'app', 'sample', 'chatgpt.zip'), chatgptExport(0, SAMPLE_CHATS));
writeFileSync(join(OUT, 'app', 'sample', 'claude.zip'), claudeExport());

// ---- the landing page and the privacy policy -------------------------------------
cpSync(join(ROOT, 'site'), OUT, { recursive: true });
const stores = STORES.filter((store) => store.live).map(({ name, url }) => `<a class="btn" href="${url}">${name}</a>`);
// Until every store lists it, the release stays one click away for the other browsers.
if (stores.length < STORES.length) stores.push(`<a class="btn" href="${REPO}/releases/latest">${stores.length ? 'Other browsers' : 'Get the extension'}</a>`);
const buttons = stores.join('\n      ');
const fill = (file, values) => {
  const path = join(OUT, file);
  let html = readFileSync(path, 'utf8');
  for (const [slot, text] of Object.entries({ VERSION: version, REPO, ...values })) html = html.replaceAll(`{{${slot}}}`, () => text);
  const left = /\{\{\w+\}\}/.exec(html);
  if (left) throw new Error(`${file}: nothing fills ${left[0]}`);
  writeFileSync(path, html);
};
fill('index.html', { BUTTONS: buttons });
fill('privacy.html', { POLICY: policyHtml() });
// GitHub Pages would otherwise run Jekyll, which skips some files.
writeFileSync(join(OUT, '.nojekyll'), '');
console.log(`out/site ready (Chat2PDF ${version})`);
