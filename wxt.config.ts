import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'wxt';
import { MATCHES } from './src/adapters';

// Extension pages forbid evaluating strings as code, and typst.ts does it in
// two places:
//  1. `new Function('m', 'return import(m)')` to reach Node-only modules. It
//     is never called in the browser, but constructing it already throws.
//  2. The Rust side asks the wasm-bindgen glue to build a few placeholder
//     functions from fixed source strings. Swap those for real closures.
const SAFE_FUNCTIONS = `
const __c2pKnown = { 'return 0': () => 0, 'return true': () => true, 'path|return path': (path) => path };
function __c2pFunction(body, args) {
  const key = args ? args + '|' + body : body;
  if (key in __c2pKnown) return __c2pKnown[key];
  const thrown = /^throw new Error\\('([^']*)'\\)$/.exec(body);
  if (thrown) return () => { throw new Error(thrown[1]); };
  return () => { throw new Error('Chat2PDF: refused to evaluate code: ' + body); };
}
`;

const noEval = {
  name: 'chat2pdf:no-string-eval',
  transform(code: string, id: string) {
    if (!id.includes('@myriaddreamin')) return;
    let out = code.replaceAll("new Function('m', 'return import(m)')", '((m) => import(/* @vite-ignore */ m))');
    if (id.includes('typst_ts_web_compiler.mjs')) {
      out = out
        .replace(
          'new Function(getStringFromWasm0(arg0, arg1), getStringFromWasm0(arg2, arg3))',
          '__c2pFunction(getStringFromWasm0(arg2, arg3), getStringFromWasm0(arg0, arg1))',
        )
        .replace('new Function(getStringFromWasm0(arg0, arg1))', '__c2pFunction(getStringFromWasm0(arg0, arg1))');
      if (/new Function\(/.test(out)) throw new Error('typst.ts glue changed: unpatched new Function() remains');
      out = SAFE_FUNCTIONS + out;
    }
    return out === code ? undefined : out;
  },
};

const HOSTS = [...MATCHES, 'https://*.oaiusercontent.com/*', 'https://*.googleusercontent.com/*', 'https://assets.grok.com/*'];

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Sources zip for addons.mozilla.org review: everything needed to rebuild, no test output.
  zip: { excludeSources: ['out/**', 'tests/.generated/**'] },
  vite: () => ({ plugins: [noEval] }),
  hooks: {
    // The 28 MB compiler ships as a plain file and is fetched with runtime.getURL.
    // (Imported with ?url, Firefox/Safari background bundles would inline it as base64.)
    'build:publicAssets': (_wxt, files) => {
      files.push({
        absoluteSrc: resolve('node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'),
        relativeDest: 'typst/compiler.wasm',
      });
      // Mermaid's own prebuilt ES-module build, unmodified, loaded with import() only when a
      // chat has diagrams. (Bundled, it would be inlined into Firefox's single background
      // script, past the 5 MB that addons.mozilla.org's validator can parse.)
      const mermaid = resolve('node_modules/mermaid/dist');
      files.push({ absoluteSrc: resolve(mermaid, 'mermaid.esm.min.mjs'), relativeDest: 'mermaid/mermaid.esm.min.mjs' });
      for (const f of readdirSync(resolve(mermaid, 'chunks/mermaid.esm.min'))) {
        if (f.endsWith('.mjs')) files.push({ absoluteSrc: resolve(mermaid, 'chunks/mermaid.esm.min', f), relativeDest: `mermaid/chunks/mermaid.esm.min/${f}` });
      }
    },
  },
  manifest: ({ browser, manifestVersion }) => {
    const chromium = browser !== 'firefox' && browser !== 'safari';
    const csp = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
    return {
      name: 'Chat2PDF – AI chats to PDF, Word & Markdown',
      short_name: 'Chat2PDF',
      description: 'Export ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek chats to typeset PDF, Word, HTML and Markdown. Runs entirely on your device.',
      // Safari has no downloads API; files are then saved from the page instead.
      permissions: ['storage', 'scripting', ...(browser === 'safari' ? [] : ['downloads']), ...(chromium ? ['offscreen'] : [])],
      host_permissions: HOSTS,
      // The PDF engine is a WebAssembly build of the Typst compiler.
      content_security_policy: manifestVersion === 3 ? { extension_pages: csp } : (csp as any),
      action: { default_title: 'Export this chat' },
      commands: {
        'export-chat': { suggested_key: { default: 'Alt+Shift+P' }, description: 'Export this chat with your last settings' },
      },
      icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
      ...(browser === 'firefox'
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'chat2pdf@chat2pdf.dev',
                strict_min_version: '115.0',
                // Required for new add-ons on addons.mozilla.org: no data leaves the device.
                data_collection_permissions: { required: ['none'] },
              },
            },
          }
        : {}),
    };
  },
});
