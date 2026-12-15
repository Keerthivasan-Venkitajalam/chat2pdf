// Renders public/icon/*.png from the SVG below with the Playwright Chromium.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#14b885"/>
      <stop offset="0.55" stop-color="#0b8a68"/>
      <stop offset="1" stop-color="#0a4f45"/>
    </linearGradient>
    <linearGradient id="page" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#e8f6ef"/>
    </linearGradient>
    <filter id="lift" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2.5" stdDeviation="2.5" flood-color="#04261d" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect x="16" y="16" width="96" height="96" rx="24" fill="url(#bg)"/>
  <!-- A page whose lower-left corner is a speech-bubble tail: a chat, typeset. -->
  <path filter="url(#lift)" fill="url(#page)" d="M45 30h26l15 15v38a5 5 0 0 1-5 5H55l-12 11v-11.4a5 5 0 0 1-3-4.6V35a5 5 0 0 1 5-5z"/>
  <path fill="#a8e6cf" d="M71 30v10a5 5 0 0 0 5 5h10z"/>
  <!-- A heading, then lines of text. -->
  <rect x="48" y="51" width="22" height="5.5" rx="2.75" fill="#0b8a68"/>
  <rect x="48" y="61.5" width="30" height="3.8" rx="1.9" fill="#7fcfb2"/>
  <rect x="48" y="68.5" width="27" height="3.8" rx="1.9" fill="#7fcfb2"/>
  <rect x="48" y="75.5" width="18" height="3.8" rx="1.9" fill="#7fcfb2"/>
</svg>`;

mkdirSync('public/icon', { recursive: true });
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  // The Chrome Web Store asks for 96 px of artwork and clear space around it in the 128 px icon;
  // the smaller sizes use the artwork edge to edge.
  const art = size === 128 ? svg : svg.replace('viewBox="0 0 128 128"', 'viewBox="16 16 96 96"');
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${art.replace('<svg ', `<svg width="${size}" height="${size}" `)}`);
  writeFileSync(`public/icon/${size}.png`, await page.screenshot({ omitBackground: true }));
}
await browser.close();
console.log('icons written to public/icon');
