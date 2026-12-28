import './looks.css';
import { type Look, STUDIO, type StudioPalette, studioApplies, themeFor } from '../model/looks';
import { FONTS, normaliseReading, TINTS, wordAnchorRuns } from '../model/reading';
import type { ExportOptions } from '../model/types';

// The looks as small pages to choose from, and one larger sample that follows every setting.
// The popup and the data export page both use them.

type Colours = Pick<StudioPalette, 'page' | 'ink' | 'muted' | 'border' | 'raised' | 'accent'> & { user: string };
type LookOptions = Pick<ExportOptions, 'look' | 'theme' | 'reading'>;

const CLASSIC: Record<'light' | 'dark', Colours> = {
  light: { page: '#ffffff', ink: '#1f2328', muted: '#57606a', border: '#d0d7de', raised: '#f6f7f8', accent: '#0d8a6a', user: '#2f6fdf' },
  dark: { page: '#17181c', ink: '#e6e7eb', muted: '#a0a3ad', border: '#30333b', raised: '#212227', accent: '#3fc79f', user: '#7ea8ff' },
};

function coloursOf(o: LookOptions): Colours {
  const theme = themeFor(o);
  if (theme) return theme.palette;
  if (studioApplies(o)) return { ...STUDIO[o.theme], accent: STUDIO[o.theme].ink, user: STUDIO[o.theme].muted };
  const c = CLASSIC[o.theme];
  if (o.reading.highContrast) {
    const [page, ink] = o.theme === 'dark' ? ['#000000', '#ffffff'] : ['#ffffff', '#000000'];
    return { ...c, page, ink, muted: ink, border: '#808080', accent: ink, user: ink };
  }
  return o.reading.minimal ? { ...c, accent: c.ink, user: c.ink } : c;
}

function paint(el: HTMLElement, c: Colours) {
  for (const [name, colour] of Object.entries(c)) el.style.setProperty(`--p-${name}`, colour);
}

// ---------- the small pages ----------

/** Rectangle: x, y, width, height, colour, and its roundness. */
type Box = [number, number, number, number, keyof Colours, number?];
/** Text: x, y of its baseline, the text, its size and class. */
type Word = [number, number, string, number, string];

/** Lines of text, `gap` apart, in one column. */
const lines = (x: number, y: number, widths: number[], gap = 3.6): Box[] => widths.map((w, i) => [x, y + i * gap, w, 1, 'muted', 0.5]);

// Every page is 60 by 80. "Aa" is set in the look's own title font.
const PAGES: Record<Look, { boxes: Box[]; words: Word[]; frame?: [number, number, number, number] }> = {
  classic: {
    words: [[7, 17.5, 'Aa', 12, 'classic']],
    boxes: [
      [7, 22, 24, 1, 'muted', 0.5],
      [7, 28, 46, 9, 'raised', 2],
      [7, 28, 1.4, 9, 'user'],
      [12, 32, 28, 1, 'ink', 0.5],
      [7, 42.5, 4, 4, 'accent', 1.2],
      [13, 43.7, 13, 1.7, 'accent', 0.8],
      ...lines(7, 50, [46, 43, 30]),
      [7, 61.5, 46, 12, 'raised', 2],
      [11, 65, 18, 1, 'accent', 0.5],
      [11, 69, 26, 1, 'muted', 0.5],
    ],
  },
  studio: {
    words: [
      [7, 17.5, 'Aa', 12, 'studio'],
      [7, 28.5, 'YOU', 4, 'mono'],
      [7, 46, 'AI', 4, 'mono'],
    ],
    boxes: [
      [7, 21.6, 46, 0.5, 'border'],
      [7, 31, 46, 8, 'raised', 1.5],
      [10.5, 34.5, 26, 1, 'ink', 0.5],
      ...lines(7, 49.5, [46, 41, 34]),
      [7, 61.5, 46, 12, 'raised', 1.5],
      [10.5, 65, 14, 1, 'ink', 0.5],
      [10.5, 69, 28, 1, 'muted', 0.5],
    ],
  },
  academic: {
    words: [
      [30, 18.5, 'Aa', 14, 'academic'],
      [7, 34, '1', 5, 'numeral'],
    ],
    boxes: [
      [20, 22.5, 20, 0.9, 'muted', 0.4],
      [7, 27, 46, 0.4, 'border'],
      [11, 31.3, 14, 1.6, 'ink', 0.6],
      ...lines(7, 38, [46, 46, 46, 46, 28], 3.3),
      [14, 57.5, 32, 0.9, 'ink'],
      [16, 60.5, 9, 0.9, 'ink', 0.4],
      [34, 60.5, 9, 0.9, 'ink', 0.4],
      [14, 63.2, 32, 0.4, 'ink'],
      [16, 66, 11, 0.9, 'muted', 0.4],
      [34, 66, 7, 0.9, 'muted', 0.4],
      [16, 69, 8, 0.9, 'muted', 0.4],
      [34, 69, 9, 0.9, 'muted', 0.4],
      [14, 72, 32, 0.9, 'ink'],
    ],
  },
  editorial: {
    words: [[6.5, 27.5, 'Aa', 22, 'editorial']],
    boxes: [
      [7, 7, 46, 1.5, 'ink'],
      [7, 36, 46, 0.5, 'ink'],
      [7, 40.6, 8, 1.6, 'ink', 0.6],
      [20, 40, 33, 2.4, 'ink', 0.6],
      [20, 44.4, 21, 2.4, 'ink', 0.6],
      [7, 52.6, 9, 1.6, 'accent', 0.6],
      ...lines(20, 53, [33, 31, 33, 24]),
      [20, 68.6, 0.9, 5.4, 'accent'],
      [23.5, 69.4, 27, 1, 'ink', 0.5],
      [23.5, 72.6, 20, 1, 'ink', 0.5],
    ],
  },
  terminal: {
    words: [
      [7, 16.5, 'Aa', 11, 'mono strong'],
      [7, 30.5, '>', 5, 'mono user'],
      [7, 41.5, '#', 5, 'mono accent'],
    ],
    boxes: [
      ...Array.from({ length: 12 }, (_, i): Box => [7 + i * 3.94, 21, 2.4, 0.6, 'muted']),
      [12.5, 28, 26, 1.1, 'ink'],
      [12.5, 39, 16, 1.1, 'accent'],
      ...lines(7, 46.5, [46, 38, 42]).map((b): Box => [b[0], b[1], b[2], b[3], 'muted']),
      [12, 65, 10, 1.1, 'user'],
      [24, 65, 20, 1.1, 'ink'],
      [12, 69.2, 18, 1.1, 'accent'],
    ],
    frame: [7.3, 60.8, 45.4, 12.6],
  },
};

function drawPage(look: Look): SVGSVGElement {
  const node = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const svg = node('svg', { viewBox: '0 0 60 80', 'aria-hidden': 'true' });
  const { boxes, words, frame } = PAGES[look];
  if (frame) svg.append(node('rect', { x: frame[0], y: frame[1], width: frame[2], height: frame[3], class: 'frame' }));
  for (const [x, y, width, height, colour, rx = 0] of boxes) svg.append(node('rect', { x, y, width, height, rx, class: `c-${colour}` }));
  for (const [x, y, text, size, name] of words) {
    const e = node('text', { x, y, 'font-size': size, class: name });
    e.textContent = text;
    svg.append(e);
  }
  return svg;
}

const pagesIn = (group: Element) => [...group.querySelectorAll<HTMLInputElement>('input[name="look"]')];

/** Draws a small page above each label of a group of look radio buttons. */
export function drawLooks(group: Element): void {
  for (const input of pagesIn(group)) input.after(drawPage(input.value as Look));
}

/** Shows the small pages in the colours the reading settings and the light or dark choice give them. */
export function paintLooks(group: Element, o: LookOptions): void {
  for (const input of pagesIn(group)) {
    const look = input.value as Look;
    // A page colour or a comfort setting belongs to the sample below; these show what sets the looks apart.
    paint(input.parentElement!, coloursOf({ look, theme: o.theme, reading: normaliseReading(undefined) }));
  }
}

// ---------- the sample ----------

const QUESTION = 'Why does a token bucket allow bursts?';
const ANSWER = 'Tokens refill at a steady rate, so a short burst is fine but a long one is not. This is *important*: keep the bucket small.';
const CODE = 'if bucket.take(1): send()';

const p = (className: string, ...kids: Array<Node | string>) => {
  const e = document.createElement('p');
  e.className = className;
  e.append(...kids);
  return e;
};

/** Draws one question and answer in the chosen look, fonts, colours and spacing. */
export function drawSample(box: HTMLElement, o: LookOptions, you: string): void {
  const r = o.reading;
  const theme = themeFor(o);
  const look = theme?.look ?? (studioApplies(o) ? 'studio' : 'classic');
  box.className = `preview look-${look}`;
  box.classList.toggle('minimal', r.minimal);
  const colours = coloursOf(o);
  paint(box, r.tint === 'none' || o.theme === 'dark' ? colours : { ...colours, page: TINTS[r.tint].hex, raised: 'rgba(0, 0, 0, 0.05)' });

  const generic = look === 'terminal' ? 'monospace' : theme?.serif || r.font === 'libertinus' ? 'serif' : 'system-ui, sans-serif';
  const own = theme?.ownFonts;
  const text = `"${own ? theme.fonts.text : FONTS[r.font].family}", ${generic}`;
  const s = box.style;
  s.fontFamily = text;
  s.setProperty('--p-label', own && look === 'editorial' ? '"Inter", system-ui, sans-serif' : look === 'studio' ? '"JetBrains Mono", monospace' : text);
  s.fontSize = `${Math.round(13 * r.size * (own ? { academic: 1.08, editorial: 1.02, terminal: 0.88 }[theme.look] : 1) * 10) / 10}px`;
  s.lineHeight = String(theme && r.lineHeight === 1.45 ? theme.lineHeight : r.lineHeight);
  s.letterSpacing = `${r.letterSpacing}em`;
  s.wordSpacing = `${((r.wordSpacing - 100) / 100) * 0.25}em`;
  s.setProperty('--p-measure', r.shortLines ? '30em' : 'none');

  const prose = (words: string): Array<Node | string> =>
    words.split(/(\*[^*]+\*)/).map((part) => {
      const emphasis = part.startsWith('*');
      const plain = emphasis ? part.slice(1, -1) : part;
      const holder = emphasis ? document.createElement(r.boldEmphasis ? 'strong' : 'em') : document.createDocumentFragment();
      for (const run of r.wordAnchors ? wordAnchorRuns(plain) : [{ text: plain, anchor: false }]) {
        if (run.anchor) {
          const b = document.createElement('b');
          b.textContent = run.text;
          holder.append(b);
        } else holder.append(run.text);
      }
      return holder;
    });
  box.replaceChildren(
    p('who user', you),
    p('body question', ...prose(QUESTION)),
    p('who', 'ChatGPT'),
    p('body', ...prose(ANSWER)),
    Object.assign(document.createElement('code'), { textContent: CODE }),
  );
}
