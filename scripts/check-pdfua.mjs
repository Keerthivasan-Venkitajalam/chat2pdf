// Checks every PDF the test suite typesets against PDF/UA-1 (ISO 14289-1), using Typst's own
// checker: the native Typst CLI of the same version as the bundled WebAssembly compiler, run with
// --pdf-standard ua-1. (The WebAssembly API cannot switch that mode on, so the extension's PDFs
// are tagged but do not carry the PDF/UA identifier; this check proves they would pass.)
//
//   npm run check:pdfua
//
// The CLI is downloaded once into .tools/ from the Typst GitHub release and SHA-256 verified.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';

const VERSION = '0.14.2';
const ASSETS = {
  'win32-x64': ['typst-x86_64-pc-windows-msvc.zip', '51353994ac83218c3497052e89b2c432c53b9d4439cdc1b361e2ea4798ebfc13'],
  'linux-x64': ['typst-x86_64-unknown-linux-musl.tar.xz', 'a6044cbad2a954deb921167e257e120ac0a16b20339ec01121194ff9d394996d'],
  'darwin-arm64': ['typst-aarch64-apple-darwin.tar.xz', '470aa49a2298d20b65c119a10e4ff8808550453e0cb4d85625b89caf0cedf048'],
  'darwin-x64': ['typst-x86_64-apple-darwin.tar.xz', '4e91d8e1e33ab164f949c5762e01ee3faa585c8615a2a6bd5e3677fa8506b249'],
};

const root = join(import.meta.dirname, '..');
const tools = join(root, '.tools', `typst-${VERSION}`);
const dumps = join(root, 'out', 'typst-dump');

async function typstBinary() {
  const asset = ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) throw new Error(`No pinned Typst CLI for ${process.platform}-${process.arch}`);
  const [name, sha256] = asset;
  const dir = join(tools, name.replace(/\.(zip|tar\.xz)$/, ''));
  const exe = join(dir, process.platform === 'win32' ? 'typst.exe' : 'typst');
  if (existsSync(exe)) return exe;
  mkdirSync(tools, { recursive: true });
  const res = await fetch(`https://github.com/typst/typst/releases/download/v${VERSION}/${name}`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) throw new Error(`${name}: SHA-256 ${got} does not match the pinned ${sha256}`);
  if (name.endsWith('.zip')) {
    for (const [path, data] of Object.entries(unzipSync(bytes))) {
      if (path.endsWith('/')) continue;
      mkdirSync(dirname(join(tools, path)), { recursive: true });
      writeFileSync(join(tools, path), data);
    }
  } else {
    const archive = join(tools, name);
    writeFileSync(archive, bytes);
    execFileSync('tar', ['-xJf', archive, '-C', tools], { stdio: 'inherit' });
    rmSync(archive);
  }
  return exe;
}

const exe = await typstBinary();
rmSync(dumps, { recursive: true, force: true });
console.log('Typesetting the test documents…');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const tests = spawnSync(
  npx,
  [
    'vitest',
    'run',
    'tests/render.test.ts',
    'tests/formats.test.ts',
    'tests/sites.test.ts',
    'tests/sites2.test.ts',
    'tests/reading.test.ts',
    'tests/looks.test.ts',
  ],
  {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, C2P_TYPST_DUMP: dumps },
  },
);
if (tests.status !== 0) process.exit(tests.status ?? 1);

const fontDirs = [join(root, 'public', 'fonts'), join(root, 'out', '.font-cache')].filter(existsSync);
let failed = 0;
const docs = readdirSync(dumps);
for (const doc of docs) {
  const dir = join(dumps, doc);
  const r = spawnSync(
    exe,
    ['compile', '--root', '.', '--ignore-system-fonts', ...fontDirs.flatMap((d) => ['--font-path', d]), '--pdf-standard', 'ua-1', 'main.typ', 'ua.pdf'],
    { cwd: dir, encoding: 'utf8' },
  );
  const title = /title: "((?:[^"\\]|\\.)*)"/.exec(readFileSync(join(dir, 'config.typ'), 'utf8'))?.[1] ?? doc;
  const problems = `${r.stderr}`.split('\n').filter((l) => /^(error|warning)/.test(l));
  if (r.status !== 0 || problems.length) {
    failed++;
    console.log(`✗ ${title}\n${[...new Set(problems)].map((l) => `    ${l}`).join('\n')}`);
  } else console.log(`✓ ${title}`);
}
console.log(`\n${docs.length - failed} of ${docs.length} documents pass PDF/UA-1 (Typst ${VERSION}).`);
process.exit(failed ? 1 : 0);
