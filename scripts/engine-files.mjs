// Files the export engine loads at run time, for the extension and the web version alike.
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { licenseText } from './licenses.mjs';
import { policyPage } from './policy.mjs';

export function engineFiles() {
  const modules = resolve(import.meta.dirname, '..', 'node_modules');
  const mermaid = resolve(modules, 'mermaid/dist');
  return [
    { contents: licenseText(), relativeDest: 'licenses.txt' },
    { contents: policyPage(), relativeDest: 'privacy.html' },
    // The 28 MB compiler ships as a plain file and is fetched with runtime.getURL.
    // (Imported with ?url, Firefox/Safari background bundles would inline it as base64.)
    { absoluteSrc: resolve(modules, '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm'), relativeDest: 'typst/compiler.wasm' },
    // Mermaid's own prebuilt ES-module build, unmodified, loaded with import() only when a
    // chat has diagrams. (Bundled, it would be inlined into Firefox's single background
    // script, past the 5 MB that addons.mozilla.org's validator can parse.)
    { absoluteSrc: resolve(mermaid, 'mermaid.esm.min.mjs'), relativeDest: 'mermaid/mermaid.esm.min.mjs' },
    ...readdirSync(resolve(mermaid, 'chunks/mermaid.esm.min'))
      .filter((f) => f.endsWith('.mjs'))
      .map((f) => ({ absoluteSrc: resolve(mermaid, 'chunks/mermaid.esm.min', f), relativeDest: `mermaid/chunks/mermaid.esm.min/${f}` })),
  ];
}
