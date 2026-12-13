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

/** Vite plugin. */
export const noEval = {
  name: 'chat2pdf:no-string-eval',
  transform(code, id) {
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
