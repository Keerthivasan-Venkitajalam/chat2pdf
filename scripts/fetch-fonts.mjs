// Collects the fonts the PDF engine embeds into public/fonts.
// Text fonts come from npm packages; the math and emoji fonts are the ones the
// Typst project ships, fetched once from jsDelivr. All are OFL-licensed.
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'fonts');

const fromNpm = [
  ['@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf', 'Inter-Regular.ttf'],
  ['@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf', 'Inter-Italic.ttf'],
  ['@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf', 'Inter-Medium.ttf'],
  ['@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf', 'Inter-SemiBold.ttf'],
  // Display cut of Inter for titles, names and headings.
  ['@expo-google-fonts/inter-tight/600SemiBold/InterTight_600SemiBold.ttf', 'InterTight-SemiBold.ttf'],
  ['@expo-google-fonts/inter-tight/700Bold/InterTight_700Bold.ttf', 'InterTight-Bold.ttf'],
  ['@expo-google-fonts/inter/600SemiBold_Italic/Inter_600SemiBold_Italic.ttf', 'Inter-SemiBoldItalic.ttf'],
  ['@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf', 'Inter-Bold.ttf'],
  ['@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf', 'Inter-BoldItalic.ttf'],
  ['@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf', 'JetBrainsMono-Regular.ttf'],
  ['@expo-google-fonts/jetbrains-mono/400Regular_Italic/JetBrainsMono_400Regular_Italic.ttf', 'JetBrainsMono-Italic.ttf'],
  ['@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf', 'JetBrainsMono-Bold.ttf'],
  // Reading-comfort fonts. Atkinson Hyperlegible: designed for low vision
  // (Braille Institute). Lexend: designed to reduce visual stress in reading.
  ['@expo-google-fonts/atkinson-hyperlegible/400Regular/AtkinsonHyperlegible_400Regular.ttf', 'AtkinsonHyperlegible-Regular.ttf'],
  ['@expo-google-fonts/atkinson-hyperlegible/400Regular_Italic/AtkinsonHyperlegible_400Regular_Italic.ttf', 'AtkinsonHyperlegible-Italic.ttf'],
  ['@expo-google-fonts/atkinson-hyperlegible/700Bold/AtkinsonHyperlegible_700Bold.ttf', 'AtkinsonHyperlegible-Bold.ttf'],
  ['@expo-google-fonts/atkinson-hyperlegible/700Bold_Italic/AtkinsonHyperlegible_700Bold_Italic.ttf', 'AtkinsonHyperlegible-BoldItalic.ttf'],
  ['@expo-google-fonts/lexend/400Regular/Lexend_400Regular.ttf', 'Lexend-Regular.ttf'],
  ['@expo-google-fonts/lexend/600SemiBold/Lexend_600SemiBold.ttf', 'Lexend-SemiBold.ttf'],
  ['@expo-google-fonts/lexend/700Bold/Lexend_700Bold.ttf', 'Lexend-Bold.ttf'],
  // The Editorial look: Source Serif 4 for text (Latin, Greek and Cyrillic).
  ['@expo-google-fonts/source-serif-4/400Regular/SourceSerif4_400Regular.ttf', 'SourceSerif4-Regular.ttf'],
  ['@expo-google-fonts/source-serif-4/400Regular_Italic/SourceSerif4_400Regular_Italic.ttf', 'SourceSerif4-Italic.ttf'],
  ['@expo-google-fonts/source-serif-4/700Bold/SourceSerif4_700Bold.ttf', 'SourceSerif4-Bold.ttf'],
  ['@expo-google-fonts/source-serif-4/700Bold_Italic/SourceSerif4_700Bold_Italic.ttf', 'SourceSerif4-BoldItalic.ttf'],
];

const assets = 'https://cdn.jsdelivr.net/gh/typst/typst-assets@v0.13.1/files/fonts/';
const devAssets = 'https://cdn.jsdelivr.net/gh/typst/typst-dev-assets@v0.13.1/files/fonts/';
// Release 4.005R of Adobe's repository, by commit.
const sourceSerif = 'https://cdn.jsdelivr.net/gh/adobe-fonts/source-serif@2823e993c53fca27c5c8749f529b56a5a7c77b6b/OTF/';
const fromCdn = [
  [`${assets}NewCMMath-Regular.otf`, 'NewCMMath-Regular.otf'],
  [`${assets}NewCMMath-Bold.otf`, 'NewCMMath-Bold.otf'],
  [`${assets}LibertinusSerif-Regular.otf`, 'LibertinusSerif-Regular.otf'],
  [`${assets}LibertinusSerif-Italic.otf`, 'LibertinusSerif-Italic.otf'],
  [`${assets}LibertinusSerif-Bold.otf`, 'LibertinusSerif-Bold.otf'],
  [`${assets}LibertinusSerif-BoldItalic.otf`, 'LibertinusSerif-BoldItalic.otf'],
  [`${devAssets}TwitterColorEmoji.ttf`, 'TwitterColorEmoji.ttf'],
  // Formulas in the serif looks, drawn to match Libertinus Serif. (The copy on Google Fonts has no
  // MATH table, so formulas can't be set with it.)
  ['https://cdn.jsdelivr.net/gh/alerque/libertinus@v6.9/LibertinusMath-Regular.otf', 'LibertinusMath-Regular.otf'],
  // The display cut of Source Serif 4, for titles and questions in the Editorial look.
  [`${sourceSerif}SourceSerif4Display-Semibold.otf`, 'SourceSerif4Display-Semibold.otf'],
  [`${sourceSerif}SourceSerif4Display-It.otf`, 'SourceSerif4Display-Italic.otf'],
  // OpenDyslexic (OFL), heavier letter bottoms; preferred by some dyslexic readers.
  ...['Regular', 'Bold', 'Italic', 'Bold-Italic'].map((w) => [
    `https://cdn.jsdelivr.net/gh/antijingoist/opendyslexic@1824da5c0e41dc3e13ffc7f3a636dcaf695d61b7/compiled/OpenDyslexic-${w}.otf`,
    `OpenDyslexic-${w}.otf`,
  ]),
];

const exists = (p) =>
  access(p).then(
    () => true,
    () => false,
  );

// Small Latin WOFF2 cuts embedded in exported web pages (other scripts use the reader's system fonts).
const webFonts = [
  '@fontsource/inter/files/inter-latin-400-normal.woff2',
  '@fontsource/inter/files/inter-latin-400-italic.woff2',
  '@fontsource/inter/files/inter-latin-600-normal.woff2',
  '@fontsource/inter/files/inter-latin-700-normal.woff2',
  '@fontsource/inter-tight/files/inter-tight-latin-600-normal.woff2',
  '@fontsource/inter-tight/files/inter-tight-latin-700-normal.woff2',
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2',
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff2',
  '@fontsource/libertinus-serif/files/libertinus-serif-latin-400-normal.woff2',
  '@fontsource/libertinus-serif/files/libertinus-serif-latin-400-italic.woff2',
  '@fontsource/libertinus-serif/files/libertinus-serif-latin-700-normal.woff2',
  // One file with every weight and optical size: display titles and text from the same font.
  '@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2',
  '@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-italic.woff2',
];
await mkdir(join(out, 'web'), { recursive: true });
for (const f of webFonts) await copyFile(join(root, 'node_modules', f), join(out, 'web', f.split('/').pop()));

await mkdir(out, { recursive: true });
for (const [src, name] of fromNpm) {
  await copyFile(join(root, 'node_modules', src), join(out, name));
}
// SHA-256 of every file fetched from the CDN: a changed or tampered file fails the build.
const SHA256 = {
  'NewCMMath-Regular.otf': 'bfd2f9b22caacd41b8b29cfe3f6d72f976f221a65362e07eda35cbae863721b7',
  'NewCMMath-Bold.otf': '8956f7ef6c212ea647fe689abb66a3f3359126abcbb673fb58f3ecf033c7d1a7',
  'LibertinusSerif-Regular.otf': 'fcf06307a77367394fcb0ccb241e59eea70dba3d732be309647611224679c733',
  'LibertinusSerif-Italic.otf': '9a393d63d6e05f620d3dc0190dfd35a8ede58c0808cf0fc9de7fcb9c723e4c24',
  'LibertinusSerif-Bold.otf': '0264914210ed51b3231ebc92ce529e9f2e166ba9eebf0cd4a579558690a27b64',
  'LibertinusSerif-BoldItalic.otf': '47a665259f09f554f5d133d7718cdad43ff462c6a6b2328f38023465e62d57ce',
  'LibertinusMath-Regular.otf': 'a9f24a58c4a6750f046e433f4cca0bf9c82b72354110ec9851bd184419811cbc',
  'TwitterColorEmoji.ttf': '11d45f5afc6a6a19f0c99831bc47f879e4157a8675cfaa436529f4ef227ddbcb',
  'SourceSerif4Display-Semibold.otf': '0f2b3699c57dd032db8c8d93b34f7dac72e60fa2638d209aa2e428dfb6eb6400',
  'SourceSerif4Display-Italic.otf': '653bba042213020d624a147c55d84662b3c20c1e12355bc691ae53c7051785ca',
  'OpenDyslexic-Regular.otf': '32f5840fb2bf844bdabafe372591ddfb9286e98117f5b21950aaf54ea856919a',
  'OpenDyslexic-Bold.otf': '5d690ea4c87ccb0d5d5d81487826a395e9b20a6c1d606f1f262c060d2bef4f03',
  'OpenDyslexic-Italic.otf': 'dfa0185bb0d47cb76cb5d082531822d0dca03152f5b6ec6c9f6e3f8d00b71782',
  'OpenDyslexic-Bold-Italic.otf': 'b50779f4f547917a648d38976a664cab8952563112ce03209ff568b1eb364090',
};
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

for (const [url, name] of fromCdn) {
  const dest = join(out, name);
  if ((await exists(dest)) && sha256(await readFile(dest)) === SHA256[name]) continue;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const got = sha256(bytes);
  if (got !== SHA256[name]) throw new Error(`${name}: SHA-256 ${got} does not match the pinned ${SHA256[name]}`);
  await writeFile(dest, bytes);
  console.log('fetched', name);
}
console.log('fonts ready in public/fonts');
