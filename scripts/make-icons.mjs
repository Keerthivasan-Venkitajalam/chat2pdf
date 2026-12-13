// Renders public/icon/*.png from the SVG below with the Playwright Chromium.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#12b886"/><stop offset="1" stop-color="#0b7a63"/></linearGradient></defs>
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#g)"/>
  <path d="M38 22h38l22 22v58a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z" fill="#fff"/>
  <path d="M76 22v16a6 6 0 0 0 6 6h16z" fill="#c7f0e1"/>
  <rect x="44" y="58" width="40" height="7" rx="3.5" fill="#0e9f6e"/>
  <rect x="44" y="72" width="30" height="7" rx="3.5" fill="#86d9bc"/>
  <rect x="44" y="86" width="36" height="7" rx="3.5" fill="#86d9bc"/>
</svg>`;

mkdirSync('public/icon', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  // The Chrome Web Store asks for 96 px of artwork and clear space around it in the 128 px icon.
  const art = size === 128 ? svg.replace('viewBox="0 0 128 128"', 'viewBox="-16 -16 160 160"') : svg;
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${art.replace('<svg ', `<svg width="${size}" height="${size}" `)}`);
  writeFileSync(`public/icon/${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
console.log('icons written to public/icon');
