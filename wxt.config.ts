import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'wxt';
import { engineFiles } from './scripts/engine-files.mjs';
import { noEval } from './scripts/no-eval.mjs';
import { CORE_MATCHES, OPTIONAL_ASSET_HOSTS, OPTIONAL_MATCHES } from './src/adapters/sites';

// The Chrome Web Store rejects a package whose description is longer than 132 characters.
// Name chat sites sparingly here and in the store listing: the Chrome Web Store rejects a list of
// product names as keyword spam.
// The name and description are translated in public/_locales (English is the default).
for (const dir of readdirSync('public/_locales')) {
  const m = JSON.parse(readFileSync(`public/_locales/${dir}/messages.json`, 'utf8'));
  if (m.extDescription.message.length > 132)
    throw new Error(`The ${dir} description is ${m.extDescription.message.length} characters; the Chrome Web Store allows 132.`);
}

// Asked for at install: ChatGPT and Claude and the hosts their files come from. The other sites
// are optional, asked for the first time they are used, so the install prompt stays short.
const HOSTS = [...CORE_MATCHES, 'https://*.oaiusercontent.com/*', 'https://images.openai.com/*'];
const OPTIONAL_HOSTS = [...OPTIONAL_MATCHES, ...OPTIONAL_ASSET_HOSTS];
// Automated tests can't answer a permission prompt, so their builds ask for every site at install.
const ALL_AT_INSTALL = process.env.C2P_ALL_HOSTS === '1';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Sources zip for addons.mozilla.org review: everything needed to rebuild, no test output.
  zip: { excludeSources: ['out/**', 'coverage/**', 'tests/.generated/**', 'deep-research-prompt.md', 'sbom.cdx.json'] },
  vite: () => ({ plugins: [noEval] }),
  hooks: {
    'build:publicAssets': (_wxt, files) => {
      files.push(...engineFiles());
    },
  },
  manifest: ({ browser, manifestVersion, mode }) => {
    const chromium = browser !== 'firefox' && browser !== 'safari';
    const csp = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
    return {
      name: '__MSG_extName__',
      short_name: '__MSG_extShortName__',
      description: '__MSG_extDescription__',
      default_locale: 'en',
      // Safari has no downloads API; files are then saved from the page instead.
      permissions: ['storage', 'scripting', ...(browser === 'safari' ? [] : ['downloads']), ...(chromium ? ['offscreen'] : [])],
      host_permissions: ALL_AT_INSTALL || mode === 'e2e' ? [...HOSTS, ...OPTIONAL_HOSTS] : HOSTS,
      ...(ALL_AT_INSTALL || mode === 'e2e'
        ? {}
        : manifestVersion === 3
          ? { optional_host_permissions: OPTIONAL_HOSTS }
          : { optional_permissions: OPTIONAL_HOSTS }),
      // The PDF engine is a WebAssembly build of the Typst compiler.
      content_security_policy: manifestVersion === 3 ? { extension_pages: csp } : (csp as any),
      // offscreen.getContexts, and :has() in the styles.
      ...(chromium ? { minimum_chrome_version: '116' } : {}),
      action: { default_title: '__MSG_actionTitle__' },
      commands: {
        'export-chat': { suggested_key: { default: 'Alt+Shift+P' }, description: '__MSG_exportCommand__' },
      },
      icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
      ...(browser === 'firefox'
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'chat2pdf@chat2pdf.dev',
                // The first version that knows data_collection_permissions. (The end-to-end test runs an older one.)
                strict_min_version: mode === 'e2e' ? '121.0' : '140.0',
                // Required for new add-ons on addons.mozilla.org: no data leaves the device.
                data_collection_permissions: { required: ['none'] },
              },
            },
          }
        : {}),
    };
  },
});
