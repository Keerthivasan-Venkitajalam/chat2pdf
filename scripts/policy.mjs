// PRIVACY.md as HTML, for the page inside the extension and the one on the website.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toHtml } from 'hast-util-to-html';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toHast } from 'mdast-util-to-hast';

export const policyHtml = () => toHtml(toHast(fromMarkdown(readFileSync(resolve(import.meta.dirname, '..', 'PRIVACY.md'), 'utf8').replace(/\r\n/g, '\n'))));

export const policyPage = () => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chat2PDF privacy policy</title>
<style>:root{color-scheme:light dark}body{margin:0;background:light-dark(#fff,#000);color:light-dark(#1d1d1f,#f5f5f7);font:16px/1.6 -apple-system,BlinkMacSystemFont,Inter,"Segoe UI",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:56px 24px 80px}h1{font-size:34px;line-height:1.1;letter-spacing:-.03em;margin:0 0 24px}code{font-size:.92em}</style></head>
<body><main>${policyHtml()}</main></body></html>
`;
