import { type Archive, type ArchiveChat, breathe, openArchive, searchChats, splitMatches } from '@/archive/open';
import { runBatch } from '@/batch';
import { siteIcon, svgDataUrl } from '@/brand';
import { runExport } from '@/engine/run';
import { type BatchItem, type Skipped, zipBatch } from '@/export/batch';
import { locale, pickLocale, RTL, setLocale, t, tm, translatePage, translator } from '@/i18n';
import { LOOKS } from '@/model/looks';
import { PROFILES, type Profile } from '@/model/reading';
import { storedOptions } from '@/model/stored-options';
import { type ExportOptions, type Format, SOURCES } from '@/model/types';
import { drawLooks, drawSample, paintLooks } from '@/ui/looks';

// A page of its own, not part of the popup: browsers close a popup when a file dialog opens.
// Everything runs here, engine included, so nothing needs a ChatGPT or Claude tab.

/** True in the web version (src/web), which has no popup and offers sample chats. */
const web = 'web' in document.documentElement.dataset;

// In the browser's language, like the popup. ?lang=ja picks one, for screenshots and tests.
const forced = new URLSearchParams(location.search).get('lang');
setLocale(pickLocale(forced ? [forced] : (navigator.languages ?? [navigator.language])));
document.documentElement.lang = locale();
if (RTL.has(locale())) document.documentElement.dir = 'rtl';
document.title = `${t('Export your whole history')} – Chat2PDF`;
translatePage(document.body);
/** Dates and numbers: as the page's language writes them, or as the browser does when the page is in English. */
const region = locale() === 'en' ? undefined : locale();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('work');
const list = $<HTMLUListElement>('list');
const button = $<HTMLButtonElement>('export');
const search = $<HTMLInputElement>('search');
const when = $<HTMLSelectElement>('when');

/** A ZIP is built in memory, so a long history is saved in parts of about this size. */
const PART_BYTES = 250 * 1024 * 1024;
const PART_CHATS = 500;

const number = (n: number) => n.toLocaleString(region);
const chatCount = (n: number) => (n === 1 ? t('1 chat') : t('{n} chats', { n: number(n) }));
const messageCount = (n: number) => (n === 1 ? t('1 message') : t('{n} messages', { n: number(n) }));
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
};
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const logo = (source: ArchiveChat['source']) => svgDataUrl(siteIcon(source, dark ? '#f5f5f7' : '#1d1d1f'));

// ---------- opening a file ----------

let archive: Archive | undefined;
const selected = new Set<string>();

async function openFiles(files: File[]) {
  if (!files.length) return;
  const opening = $('opening');
  const problem = $('problem');
  problem.hidden = true;
  opening.hidden = false;
  $('drop').classList.add('busy');
  const say = (found: number, fraction: number) => {
    opening.querySelector('p')!.textContent = found ? t('Reading… {n} chats so far', { n: number(found) }) : t('Reading the file…');
    opening.querySelector<HTMLElement>('.bar')!.style.width = `${Math.round(fraction * 100)}%`;
  };
  say(0, 0.02);
  try {
    archive = await openArchive(files, say);
    showArchive(archive);
  } catch (e) {
    problem.textContent = tm(e instanceof Error ? e.message : String(e));
    problem.hidden = false;
  }
  opening.hidden = true;
  $('drop').classList.remove('busy');
  $<HTMLInputElement>('file').value = '';
}

$('file').addEventListener('change', (e) => openFiles([...((e.target as HTMLInputElement).files ?? [])]));
const sample = $<HTMLButtonElement>('sample');
sample.hidden = !web;
sample.addEventListener('click', async () => {
  sample.disabled = true;
  const files = await Promise.all(
    ['chatgpt', 'claude'].map(async (name) => {
      const res = await fetch(`sample/${name}.zip`);
      return new File([await res.blob()], `${name}.zip`);
    }),
  );
  sample.disabled = false;
  await openFiles(files);
});
// The whole page accepts a drop; a near miss would otherwise make the browser leave it.
let dragging = 0;
const over = (on: boolean) => $('drop').classList.toggle('over', on);
addEventListener('dragenter', () => over(++dragging > 0));
addEventListener('dragleave', () => over(--dragging > 0));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragging = 0;
  over(false);
  if (!running && !form.hidden) reset();
  if (!running) openFiles([...(e.dataTransfer?.files ?? [])]);
});

function reset() {
  archive = undefined;
  selected.clear();
  list.replaceChildren();
  form.hidden = true;
  $('start').hidden = false;
}
$('another').addEventListener('click', () => {
  reset();
  $('file').focus();
});

// ---------- the list ----------

const siteNames = (chats: ArchiveChat[]) => {
  const names = (['chatgpt', 'claude'] as const).filter((s) => chats.some((c) => c.source === s)).map((s) => SOURCES[s].name);
  return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(names);
};
const year = (c: ArchiveChat) => (c.updated ? new Date(c.updated).getFullYear() : undefined);

function showArchive({ chats, unreadable }: Archive) {
  $('start').hidden = true;
  form.hidden = false;
  $('summary').textContent = chatCount(chats.length);
  const sites = siteNames(chats);
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(region, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const [first, last] = [day(chats.findLast((c) => c.updated)?.updated), day(chats[0].updated)];
  const about = !first
    ? t('From {sites}.', { sites })
    : first === last
      ? t('From {sites}, {date}.', { sites, date: first })
      : t('From {sites}, {from} to {to}.', { sites, from: first, to: last });
  const lost = unreadable === 1 ? t('1 chat could not be read.') : t('{n} chats could not be read.', { n: number(unreadable) });
  $('about').textContent = unreadable ? `${about} ${lost}` : about;
  const years = [...new Set(chats.map(year))].filter((y) => y !== undefined);
  when.replaceChildren(el('option', { value: '' }, t('All years')), ...years.map((y) => el('option', { value: String(y) }, String(y))));
  when.hidden = years.length < 2;
  search.value = '';
  showList();
  search.focus();
}

/** The chats the search and year leave, in the order shown. */
let shown: ArchiveChat[] = [];
/** Rows are added as the list is scrolled: a history can have tens of thousands. */
const ROWS = 200;
let hits: ReturnType<typeof searchChats> = [];
const more = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && addRows(), { root: list, rootMargin: '600px' });

function showList() {
  if (!archive) return;
  const inYear = when.value ? archive.chats.filter((c) => String(year(c)) === when.value) : archive.chats;
  hits = searchChats(inYear, search.value);
  shown = hits.map((h) => h.chat);
  list.replaceChildren();
  list.scrollTop = 0;
  addRows();
  if (!hits.length) list.append(el('li', { className: 'empty' }, t('No chats match.')));
  updateCount();
}

const marked = (text: string) => splitMatches(text, search.value).map((part, i) => (i % 2 ? el('mark', {}, part) : part));

function addRows() {
  more.disconnect();
  list.querySelector('.more')?.remove();
  const from = list.childElementCount;
  for (const { chat, excerpt } of hits.slice(from, from + ROWS)) {
    const date = chat.updated ? new Date(chat.updated).toLocaleDateString(region, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const text = el(
      'span',
      { className: 'text' },
      el('b', {}, ...marked(chat.title)),
      el('small', {}, ...(excerpt ? marked(excerpt) : [messageCount(chat.messages)])),
    );
    list.append(
      el(
        'li',
        {},
        el(
          'label',
          {},
          el('input', { type: 'checkbox', value: chat.id, checked: selected.has(chat.id) }),
          el('img', { src: logo(chat.source), alt: SOURCES[chat.source].name, width: 16, height: 16 }),
          text,
          el('time', { dateTime: chat.updated ?? '' }, date),
        ),
        el('button', { type: 'button', className: 'read', value: chat.id, title: t('Open this chat in a new tab') }, t('Read')),
      ),
    );
  }
  if (list.childElementCount < hits.length) {
    const end = el('li', { className: 'more' });
    list.append(end);
    more.observe(end);
  }
}

function updateCount() {
  const total = archive?.chats.length ?? 0;
  const listed = shown.length === total ? chatCount(total) : t('{n} of {total} chats', { n: number(shown.length), total: number(total) });
  $('count').textContent = selected.size ? `${listed} · ${t('{n} selected', { n: number(selected.size) })}` : listed;
  if (running) return;
  $('hint').hidden = $('status').dataset.state === 'done';
  button.disabled = !selected.size;
  button.textContent = !selected.size ? t('Export') : selected.size === 1 ? t('Export 1 Chat') : t('Export {n} Chats', { n: number(selected.size) });
  $('hint').textContent =
    selected.size > PART_CHATS
      ? t('Saved as several ZIPs of up to {max} chats, each with an index page.', { max: PART_CHATS })
      : selected.size > 1
        ? t('Saved as one ZIP with an index page.')
        : web
          ? ''
          : t('Fonts, spacing and colours follow the settings in the toolbar popup.');
}

list.addEventListener('change', (e) => {
  const box = e.target as HTMLInputElement;
  if (box.checked) selected.add(box.value);
  else selected.delete(box.value);
  updateCount();
});
list.addEventListener('click', (e) => {
  const read = (e.target as HTMLElement).closest<HTMLButtonElement>('.read');
  if (read) readChat(read.value);
});

/** Opens a chat as the web page it would be exported as, with the chosen reading style. */
async function readChat(id: string) {
  const chat = archive?.chats.find((c) => c.id === id);
  if (!archive || !chat) return;
  const tab = open('about:blank'); // now, while this still counts as a click
  try {
    const out = await runExport(await archive.load(chat), { ...options, locale: locale(), format: 'html' }, () => {});
    const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: out.mimeType }));
    if (tab) tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    report(tm(err instanceof Error ? err.message : String(err)), undefined, 'error');
  }
}
// "Select all" means the chats shown, so a search can be selected in one go.
$('all').addEventListener('click', () => select(shown, true));
$('none').addEventListener('click', () => select(archive?.chats ?? [], false));
function select(chats: ArchiveChat[], on: boolean) {
  for (const c of chats) {
    if (on) selected.add(c.id);
    else selected.delete(c.id);
  }
  for (const box of list.querySelectorAll<HTMLInputElement>('input')) box.checked = selected.has(box.value);
  updateCount();
}

let typing: ReturnType<typeof setTimeout> | undefined;
search.addEventListener('input', () => {
  clearTimeout(typing);
  typing = setTimeout(showList, 140);
});
search.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault()); // must not start the export
when.addEventListener('change', showList);

// ---------- settings, shared with the popup ----------

let options: ExportOptions = storedOptions(undefined);
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement & HTMLSelectElement;
const CHOICES = ['format', 'theme', 'look', 'paper'] as const;
const SWITCHES = ['includeQuestions', 'includeReasoning', 'includeToolCalls', 'includeTimestamps', 'pageBreaks', 'hideSecrets'] as const;

async function loadSettings() {
  options = storedOptions((await browser.storage.local.get('options')).options);
  for (const name of CHOICES) field(name).value = options[name];
  for (const name of SWITCHES) field(name).checked = options[name];
  field('profile').querySelector<HTMLOptionElement>('[value=custom]')!.hidden = options.reading.profile !== 'custom';
  field('profile').value = options.reading.profile;
  showSettingsFor(options.format);
}
const looks = form.querySelector('.looks')!;
drawLooks(looks);
function showSettingsFor(format: Format) {
  for (const row of form.querySelectorAll<HTMLElement>('[data-formats]')) row.hidden = !row.dataset.formats!.split(' ').includes(format);
  // Word files are always light.
  const theme = format === 'docx' ? 'light' : options.theme;
  $('look-help').textContent = t(LOOKS[options.look ?? 'classic'].description);
  paintLooks(looks, { ...options, theme });
  drawSample($('preview'), { ...options, theme }, t('You'));
}
form.addEventListener('change', async (e) => {
  const target = e.target as HTMLInputElement;
  if (!target.name) return;
  if (target.name === 'profile') {
    if (target.value !== 'custom') options.reading = PROFILES[target.value as Exclude<Profile, 'custom'>].options;
  } else Object.assign(options, { [target.name]: target.type === 'checkbox' ? target.checked : target.value });
  showSettingsFor(options.format);
  await browser.storage.local.set({ options });
});

// ---------- exporting ----------

let running = false;
let stopping = false;

function report(message: string, fraction?: number, state: 'running' | 'done' | 'error' = 'running') {
  const status = $('status');
  status.hidden = false;
  status.dataset.state = state;
  status.querySelector('p')!.textContent = message;
  if (fraction !== undefined) status.querySelector<HTMLElement>('.bar')!.style.width = `${Math.round(fraction * 100)}%`;
}

function save(bytes: Uint8Array, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  el('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (running) {
    stopping = true;
    button.disabled = true;
    button.textContent = t('Stopping…');
    return;
  }
  if (!archive || !selected.size) return;
  const from = archive;
  const chosen = from.chats.filter((c) => selected.has(c.id));
  const settings = { ...options, locale: locale() };
  const site = siteNames(chosen);
  running = true;
  $('hint').hidden = true;
  stopping = false;
  button.textContent = chosen.length > 1 ? t('Stop and Save') : t('Exporting…');
  button.disabled = chosen.length === 1;
  $<HTMLButtonElement>('another').disabled = true;

  let items: BatchItem[] = [];
  let size = 0;
  let parts = 0;
  const files: string[] = [];
  let saved = '';
  const saveZip = (skipped: Skipped[], final: boolean) => {
    const zip = zipBatch(items, skipped, site, new Date(), translator(locale()));
    parts++;
    const name = final && parts === 1 ? zip.filename : zip.filename.replace(/\.zip$/, `, part ${parts}.zip`);
    save(zip.bytes, name, 'application/zip');
    files.push(name);
    items = [];
    size = 0;
  };

  try {
    const { done, skipped } = await runBatch(chosen, {
      capture: async (chat, step) => {
        step('Reading conversation…', 0.02);
        return from.load(chat);
      },
      render: async (chat, conv, step) => {
        const out = await runExport(conv, settings, step);
        if (chosen.length === 1) {
          save(out.bytes, out.filename, out.mimeType);
          saved = tm(`Saved ${out.filename}${out.notes.length ? ` (${out.notes.join('; ')})` : ''}`);
          return;
        }
        items.push({ chat, filename: out.filename, bytes: out.bytes, notes: out.notes });
        size += out.bytes.length;
        if (size > PART_BYTES || items.length >= PART_CHATS) saveZip([], false);
      },
      report: (message, fraction) => report(tm(chosen.length === 1 ? message.replace(/^Chat 1 of 1: /, '') : message), fraction),
      stopped: () => stopping,
      sleep: breathe, // nothing is fetched, so there is no site to be gentle with
    });
    if (!done) throw new Error(skipped[0]?.reason ?? 'Nothing was exported.');
    if (chosen.length > 1 && (items.length || skipped.length)) saveZip(skipped, true);
    if (chosen.length > 1) {
      saved = files.length === 1 ? tm(`Saved ${files[0]}`) : t('Saved {n} chats in {parts} ZIPs.', { n: number(done), parts: number(files.length) });
      if (skipped.length)
        saved += ` ${skipped.length === 1 ? t('1 chat was left out; the index says why.') : t('{n} chats were left out; the index says why.', { n: number(skipped.length) })}`;
    }
    report(saved, 1, 'done');
  } catch (err) {
    console.error('[Chat2PDF] archive export failed', err);
    report(tm(err instanceof Error ? err.message : String(err)), undefined, 'error');
  }
  running = false;
  $<HTMLButtonElement>('another').disabled = false;
  updateCount();
});

addEventListener('beforeunload', (e) => running && e.preventDefault());

$<HTMLImageElement>('chatgpt-logo').src = logo('chatgpt');
$<HTMLImageElement>('claude-logo').src = logo('claude');
loadSettings();
