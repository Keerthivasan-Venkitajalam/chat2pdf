import { type Archive, type ArchiveChat, breathe, openArchive, searchChats, splitMatches } from '@/archive/open';
import { runBatch } from '@/batch';
import { siteIcon, svgDataUrl } from '@/brand';
import { runExport } from '@/engine/run';
import { type BatchItem, type Skipped, zipBatch } from '@/export/batch';
import { PROFILES, type Profile } from '@/model/reading';
import { storedOptions } from '@/model/stored-options';
import { type ExportOptions, type Format, SOURCES } from '@/model/types';

// A page of its own, not part of the popup: browsers close a popup when a file dialog opens.
// Everything runs here, engine included, so nothing needs a ChatGPT or Claude tab.

/** True in the web version (src/web), which has no popup and offers sample chats. */
const web = 'web' in document.documentElement.dataset;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('work');
const list = $<HTMLUListElement>('list');
const button = $<HTMLButtonElement>('export');
const search = $<HTMLInputElement>('search');
const when = $<HTMLSelectElement>('when');

/** A ZIP is built in memory, so a long history is saved in parts of about this size. */
const PART_BYTES = 250 * 1024 * 1024;
const PART_CHATS = 500;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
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
    opening.querySelector('p')!.textContent = found ? `Reading… ${plural(found, 'chat')} so far` : 'Reading the file…';
    opening.querySelector<HTMLElement>('.bar')!.style.width = `${Math.round(fraction * 100)}%`;
  };
  say(0, 0.02);
  try {
    archive = await openArchive(files, say);
    showArchive(archive);
  } catch (e) {
    problem.textContent = e instanceof Error ? e.message : String(e);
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

const siteNames = (chats: ArchiveChat[]) =>
  (['chatgpt', 'claude'] as const)
    .filter((s) => chats.some((c) => c.source === s))
    .map((s) => SOURCES[s].name)
    .join(' and ');
const year = (c: ArchiveChat) => (c.updated ? new Date(c.updated).getFullYear() : undefined);

function showArchive({ chats, unreadable }: Archive) {
  $('start').hidden = true;
  form.hidden = false;
  $('summary').textContent = plural(chats.length, 'chat');
  const sites = siteNames(chats);
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const [first, last] = [day(chats.findLast((c) => c.updated)?.updated), day(chats[0].updated)];
  $('about').textContent =
    `From ${sites}${first ? (first === last ? `, ${first}` : `, ${first} to ${last}`) : ''}.${unreadable ? ` ${plural(unreadable, 'chat')} could not be read.` : ''}`;
  const years = [...new Set(chats.map(year))].filter((y) => y !== undefined);
  when.replaceChildren(el('option', { value: '' }, 'All years'), ...years.map((y) => el('option', { value: String(y) }, String(y))));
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
  if (!hits.length) list.append(el('li', { className: 'empty' }, 'No chats match.'));
  updateCount();
}

const marked = (text: string) => splitMatches(text, search.value).map((part, i) => (i % 2 ? el('mark', {}, part) : part));

function addRows() {
  more.disconnect();
  list.querySelector('.more')?.remove();
  const from = list.childElementCount;
  for (const { chat, excerpt } of hits.slice(from, from + ROWS)) {
    const date = chat.updated ? new Date(chat.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const text = el(
      'span',
      { className: 'text' },
      el('b', {}, ...marked(chat.title)),
      el('small', {}, ...(excerpt ? marked(excerpt) : [plural(chat.messages, 'message')])),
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
        el('button', { type: 'button', className: 'read', value: chat.id, title: 'Open this chat in a new tab' }, 'Read'),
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
  $('count').textContent =
    `${shown.length === total ? plural(total, 'chat') : `${shown.length.toLocaleString()} of ${plural(total, 'chat')}`}${selected.size ? `, ${selected.size.toLocaleString()} selected` : ''}`;
  if (running) return;
  $('hint').hidden = $('status').dataset.state === 'done';
  button.disabled = !selected.size;
  button.textContent = selected.size ? `Export ${plural(selected.size, 'chat')}` : 'Export';
  $('hint').textContent =
    selected.size > PART_CHATS
      ? `Saved as several ZIPs of up to ${PART_CHATS} chats, each with an index page.`
      : selected.size > 1
        ? 'Saved as one ZIP with an index page.'
        : web
          ? ''
          : 'Fonts, spacing and colours follow the settings in the toolbar popup.';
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
    const out = await runExport(await archive.load(chat), { ...options, format: 'html' }, () => {});
    const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: out.mimeType }));
    if (tab) tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    report(err instanceof Error ? err.message : String(err), undefined, 'error');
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
function showSettingsFor(format: Format) {
  for (const row of form.querySelectorAll<HTMLElement>('[data-formats]')) row.hidden = !row.dataset.formats!.split(' ').includes(format);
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
    button.textContent = 'Stopping…';
    return;
  }
  if (!archive || !selected.size) return;
  const from = archive;
  const chosen = from.chats.filter((c) => selected.has(c.id));
  const settings = { ...options };
  const site = siteNames(chosen);
  running = true;
  $('hint').hidden = true;
  stopping = false;
  button.textContent = chosen.length > 1 ? 'Stop and save' : 'Exporting…';
  button.disabled = chosen.length === 1;
  $<HTMLButtonElement>('another').disabled = true;

  let items: BatchItem[] = [];
  let size = 0;
  let parts = 0;
  const files: string[] = [];
  const saveZip = (skipped: Skipped[], final: boolean) => {
    const zip = zipBatch(items, skipped, site);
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
        step('Reading…', 0.02);
        return from.load(chat);
      },
      render: async (chat, conv, step) => {
        const out = await runExport(conv, settings, step);
        if (chosen.length === 1) {
          save(out.bytes, out.filename, out.mimeType);
          files.push([out.filename, ...out.notes].join(' · '));
          return;
        }
        items.push({ chat, filename: out.filename, bytes: out.bytes, notes: out.notes });
        size += out.bytes.length;
        if (size > PART_BYTES || items.length >= PART_CHATS) saveZip([], false);
      },
      report: (message, fraction) => report(chosen.length === 1 ? message.replace(/^Chat 1 of 1: /, '') : message, fraction),
      stopped: () => stopping,
      sleep: breathe, // nothing is fetched, so there is no site to be gentle with
    });
    if (!done) throw new Error(skipped[0]?.reason ?? 'Nothing was exported.');
    if (chosen.length > 1 && (items.length || skipped.length)) saveZip(skipped, true);
    const missed = skipped.length ? ` ${plural(skipped.length, 'chat')} ${skipped.length === 1 ? 'was' : 'were'} left out; the index says why.` : '';
    report(
      chosen.length === 1 ? `Saved ${files[0]}` : `Saved ${plural(done, 'chat')} in ${files.length === 1 ? files[0] : plural(files.length, 'ZIP')}.${missed}`,
      1,
      'done',
    );
  } catch (err) {
    console.error('[Chat2PDF] archive export failed', err);
    report(err instanceof Error ? err.message : String(err), undefined, 'error');
  }
  running = false;
  $<HTMLButtonElement>('another').disabled = false;
  updateCount();
});

addEventListener('beforeunload', (e) => running && e.preventDefault());

$<HTMLImageElement>('chatgpt-logo').src = logo('chatgpt');
$<HTMLImageElement>('claude-logo').src = logo('claude');
loadSettings();
