// The licence texts of everything that ships inside the extension, as one file (licenses.txt in the
// build). Most of these licences allow reuse on the condition that their text comes along.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const read = (...path) =>
  readFileSync(join(ROOT, ...path), 'utf8')
    .replace(/\r\n/g, '\n')
    .trim();

const FONTS = [
  ['Inter', 'Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)'],
  ['Inter Tight', 'Copyright 2022 The Inter Project Authors (https://github.com/rsms/inter-tight)'],
  ['JetBrains Mono', 'Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)'],
  ['Lexend', 'Copyright 2018 The Lexend Project Authors (https://github.com/googlefonts/lexend), with Reserved Font Name "RevReading Lexend"'],
  ['Atkinson Hyperlegible', 'Copyright 2020 Braille Institute of America, Inc.'],
  ['Libertinus Serif', 'Copyright 2012-2024 The Libertinus Project Authors (https://github.com/alerque/libertinus)'],
  ['Libertinus Math', 'Copyright 2012-2019 The Libertinus Project Authors (https://github.com/alerque/libertinus)'],
  ['Source Serif 4', 'Copyright 2014-2023 Adobe (http://www.adobe.com/), with Reserved Font Name "Source"'],
  ['OpenDyslexic', 'Copyright 2019 Abbie Gonzalez (https://abbiecod.es), with Reserved Font Name OpenDyslexic'],
];

/** Packages whose code is copied into the build, from the lockfile: everything that is not a development dependency. */
function packages() {
  const lock = JSON.parse(read('package-lock.json')).packages;
  const found = new Map();
  for (const [path, info] of Object.entries(lock)) {
    const dir = join(ROOT, path);
    if (!path || info.dev || !existsSync(dir)) continue;
    const name = path.split('node_modules/').pop();
    const manifest = JSON.parse(read(path, 'package.json'));
    const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f));
    const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
    const license = typeof manifest.license === 'string' ? manifest.license : (manifest.license?.type ?? info.license ?? 'see the package');
    const source = (typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url) ?? manifest.homepage ?? '';
    const text = files
      .sort()
      .map((f) => read(path, f))
      .join('\n\n');
    found.set(`${name}@${manifest.version}`, {
      source: source.replace(/^git\+/, '').replace(/\.git$/, ''),
      license,
      text: text || `Copyright ${author ?? `the ${name} authors`}. Licensed under ${license}.`,
    });
  }
  return [...found].sort(([a], [b]) => (a < b ? -1 : 1));
}

export function licenseText() {
  const rule = '='.repeat(80);
  const part = (title, ...body) => [rule, title, rule, '', ...body, ''].join('\n');
  const ofl = read('node_modules/@fontsource/inter/LICENSE');
  const all = packages();
  const apache = all.find(([name]) => name.startsWith('@myriaddreamin/typst.ts@'))[1].text;
  return [
    'Chat2PDF is MIT licensed. It contains the works below, each under its own licence.',
    '',
    part('Chat2PDF', read('LICENSE')),
    part(
      `Fonts under the SIL Open Font License 1.1: ${FONTS.map(([name]) => name).join(', ')}`,
      ...FONTS.map(([name, copyright]) => `${name}: ${copyright}`),
      '',
      ofl.slice(ofl.indexOf('-----')),
    ),
    part('New Computer Modern Math', '(C) 2019-2021 Antonis Tsolomitis. Released under the GUST Font License.', '', read('licenses/GUST-FONT-LICENSE.txt')),
    part(
      'Twemoji (TwitterColorEmoji.ttf)',
      'Copyright 2019 Twitter, Inc. and other contributors; font by Brad Erickson.',
      'Licensed under CC-BY 4.0: https://creativecommons.org/licenses/by/4.0/ (unchanged).',
    ),
    part(
      'Typst (typst/compiler.wasm, built by typst.ts)',
      'Copyright The Typst Project Developers. Licensed under the Apache License 2.0.',
      '',
      apache,
      '',
      read('licenses/TYPST-NOTICE.txt'),
    ),
    part(
      'Logos (drawn in documents to mark who wrote a message and what language a code block is in)',
      'Artwork files: LobeHub Icons, Copyright (c) 2023 LobeHub, MIT License; Simple Icons, CC0-1.0.',
      'The logos are trademarks of their owners, who are not affiliated with Chat2PDF.',
    ),
    ...all.map(([name, p]) => part(`${name} (${p.license})${p.source ? `\n${p.source}` : ''}`, p.text)),
  ].join('\n');
}

if (process.argv[1] === import.meta.filename) console.log(licenseText());
