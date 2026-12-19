import { adapterFor, originsFor } from '@/adapters';
import { siteIcon, svgDataUrl } from '@/brand';
import { giveConsent, hasConsent } from '@/consent';
import type { RuntimeMessage } from '@/messaging';
import { FONTS, normaliseReading, PROFILES, TINTS, wordAnchorRuns, type Profile, type ReadingOptions } from '@/model/reading';
import { locale, pickLocale, RTL, setLocale, t, tm, translatePage } from '@/i18n';
import { CITE_STYLES, type CiteInput, citation } from '@/model/cite';
import { FORMATS, storedOptions } from '@/model/stored-options';
import { type ChatSummary, SOURCES, type ExportOptions, type Format } from '@/model/types';
import { installSpringEasings, revealPanel, Spring, SPRINGS, springDetails } from '@/ui/spring';

installSpringEasings();
// The popup in the browser's language (English when there is no translation).
// ?lang=ja picks a language directly, for screenshots and tests.
const forced = new URLSearchParams(location.search).get('lang');
setLocale(pickLocale(forced ? [forced] : (navigator.languages ?? [navigator.language])));
document.documentElement.lang = locale();
if (RTL.has(locale())) document.documentElement.dir = 'rtl';
translatePage(document.body);

const form = document.querySelector<HTMLFormElement>('#form')!;
const button = document.querySelector<HTMLButtonElement>('#export')!;
const chatLabel = document.querySelector<HTMLElement>('#chat')!;
const siteLabel = document.querySelector<HTMLElement>('#site')!;
const status = document.querySelector<HTMLElement>('#status')!;
const statusMsg = status.querySelector<HTMLElement>('.msg')!;
const bar = status.querySelector<HTMLElement>('.bar')!;
const profileHelp = document.querySelector<HTMLElement>('#profile-help')!;
const preview = document.querySelector<HTMLElement>('#preview')!;
const previewBody = preview.querySelector<HTMLElement>('.body')!;
const picker = document.querySelector<HTMLElement>('#picker')!;
const pickerList = document.querySelector<HTMLUListElement>('#picker-list')!;
const pickerCount = document.querySelector<HTMLElement>('#picker-count')!;
const scope = document.querySelector<HTMLFieldSetElement>('#scope')!;
const chats = document.querySelector<HTMLElement>('#chats')!;
const chatsList = document.querySelector<HTMLUListElement>('#chats-list')!;
const chatsCount = document.querySelector<HTMLElement>('#chats-count')!;
const chatsSearch = document.querySelector<HTMLInputElement>('#chats-search')!;
const archiveLink = document.querySelector<HTMLAnchorElement>('#archive')!;
const chatsMore = document.querySelector<HTMLButtonElement>('#chats-more')!;

let tabId: number | undefined;
let jobId: string | undefined;

/** The progress bar follows each new value with a spring instead of jumping to it. */
const progress = new Spring(0, (v) => (bar.style.transform = `scaleX(${v})`), SPRINGS.smooth);
springDetails(document.querySelector<HTMLDetailsElement>('#adjust')!);

async function loadOptions(): Promise<ExportOptions> {
  const { options } = await browser.storage.local.get('options');
  return storedOptions(options);
}

function readForm(): ExportOptions {
  const data = new FormData(form);
  const checked = (name: string) => data.get(name) === 'on';
  const format = data.get('format') as Format;
  return {
    format: FORMATS.includes(format) ? format : 'pdf',
    theme: data.get('theme') === 'dark' ? 'dark' : 'light',
    look: data.get('look') === 'studio' ? 'studio' : 'classic',
    paper: data.get('paper') === 'us-letter' ? 'us-letter' : 'a4',
    includeReasoning: checked('includeReasoning'),
    includeToolCalls: checked('includeToolCalls'),
    includeTimestamps: checked('includeTimestamps'),
    contents: checked('contents'),
    includeQuestions: checked('includeQuestions'),
    hideSecrets: checked('hideSecrets'),
    pageBreaks: checked('pageBreaks'),
    renderDiagrams: checked('renderDiagrams'),
    extraFonts: checked('extraFonts'),
    messageIds: data.get('messages') === 'choose' ? [...pickerList.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value) : undefined,
    reading: readReading(data),
  };
}

const READING_KEYS = [
  'font',
  'tint',
  'size',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'boldEmphasis',
  'shortLines',
  'highContrast',
  'wordAnchors',
  'minimal',
  'separateTurns',
] as const;

function readReading(data: FormData): ReadingOptions {
  const num = (k: string) => Number(data.get(`r.${k}`));
  const on = (k: string) => data.get(`r.${k}`) === 'on';
  return normaliseReading({
    profile: data.get('profile') as Profile,
    font: data.get('r.font') as ReadingOptions['font'],
    tint: data.get('r.tint') as ReadingOptions['tint'],
    size: num('size'),
    lineHeight: num('lineHeight'),
    letterSpacing: num('letterSpacing'),
    wordSpacing: num('wordSpacing'),
    boldEmphasis: on('boldEmphasis'),
    shortLines: on('shortLines'),
    highContrast: on('highContrast'),
    wordAnchors: on('wordAnchors'),
    minimal: on('minimal'),
    separateTurns: on('separateTurns'),
  });
}

function writeReading(r: ReadingOptions) {
  (form.elements.namedItem('profile') as HTMLSelectElement).value = r.profile;
  for (const key of READING_KEYS) {
    const el = form.elements.namedItem(`r.${key}`) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!r[key];
    else el.value = String(r[key]);
  }
  updateReadingUi(r);
}

const SAMPLE = 'Tokens refill at a steady rate, so a short burst is fine but a long one is not. This is *important*: keep the bucket small.';

/** Shows each slider's value and a live preview with the real fonts. */
function updateReadingUi(r: ReadingOptions) {
  const fmt: Record<string, string> = {
    'r.size': `${Math.round(r.size * 100)}%`,
    'r.lineHeight': r.lineHeight.toFixed(2),
    'r.letterSpacing': `${r.letterSpacing.toFixed(2)} em`,
    'r.wordSpacing': `${Math.round(r.wordSpacing)}%`,
  };
  for (const o of form.querySelectorAll<HTMLOutputElement>('output[data-for]')) o.textContent = fmt[o.dataset.for!] ?? '';
  // Filled part of each slider track (Firefox draws it natively).
  form.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((el) => {
    const min = Number(el.min),
      max = Number(el.max);
    el.style.setProperty('--p', `${((Number(el.value) - min) / (max - min)) * 100}%`);
  });
  profileHelp.textContent = t(r.profile === 'custom' ? 'Your own settings.' : PROFILES[r.profile].description);

  const s = preview.style;
  s.fontFamily = `"${FONTS[r.font].family}", system-ui, sans-serif`;
  s.fontSize = `${Math.round(13 * r.size)}px`;
  s.lineHeight = String(r.lineHeight);
  s.letterSpacing = `${r.letterSpacing}em`;
  s.wordSpacing = `${((r.wordSpacing - 100) / 100) * 0.25}em`;
  s.background = TINTS[r.tint].hex;
  s.color = r.highContrast ? '#000' : '#1f2328';
  s.maxWidth = r.shortLines ? '30em' : '';
  preview.classList.toggle('minimal', r.minimal);
  previewBody.replaceChildren();
  for (const part of SAMPLE.split(/(\*[^*]+\*)/)) {
    const emphasis = part.startsWith('*');
    const text = emphasis ? part.slice(1, -1) : part;
    const holder = emphasis ? document.createElement(r.boldEmphasis ? 'strong' : 'em') : document.createDocumentFragment();
    for (const run of r.wordAnchors ? wordAnchorRuns(text) : [{ text, anchor: false }]) {
      if (run.anchor) {
        const b = document.createElement('b');
        b.textContent = run.text;
        holder.append(b);
      } else holder.append(run.text);
    }
    previewBody.append(holder);
  }
}

function writeForm(o: ExportOptions) {
  writeReading(o.reading);
  for (const [key, value] of Object.entries(o)) {
    if (key === 'reading' || key === 'messageIds') continue;
    const fields = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[name="${key}"]`);
    fields.forEach((el) => {
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!value;
      else if (el instanceof HTMLInputElement && el.type === 'radio') el.checked = el.value === value;
      else el.value = String(value);
    });
  }
  applyFormat(o.format);
  button.textContent = exportLabel();
}

const FORMAT_NAMES: Record<Format, string> = { pdf: 'PDF', docx: 'Word', html: 'Web Page', markdown: 'Markdown', json: 'JSON', txt: 'Text' };

/** Shows only the options that apply to the chosen format. */
function applyFormat(format: Format) {
  document.body.dataset.format = format;
  for (const el of document.querySelectorAll<HTMLElement>('[data-formats]')) el.hidden = !el.dataset.formats!.split(' ').includes(format);
}

/** Persisted options: everything but the per-chat message choice. */
const storable = (o: ExportOptions): ExportOptions => ({ ...o, messageIds: undefined });
const exportLabel = () =>
  many()
    ? selected.size === 1
      ? t('Export 1 Chat')
      : selected.size
        ? t('Export {n} Chats', { n: selected.size })
        : t('Export Chats')
    : t('Export {format}', { format: t(FORMAT_NAMES[readForm().format]) });

function showStatus(message: string, fraction?: number, state: 'running' | 'done' | 'error' = 'running') {
  status.hidden = false;
  status.dataset.state = state;
  statusMsg.textContent = message;
  if (fraction !== undefined) {
    const f = Math.min(1, Math.max(0, fraction));
    // A new job starts from empty rather than sliding backwards.
    if (f < progress.value - 0.05) progress.set(f);
    else progress.to(f);
  }
  // A batch can be stopped; what is finished by then is saved.
  const stoppable = state === 'running' && batchRunning;
  if (state !== 'running') batchRunning = false;
  button.classList.toggle('stop', stoppable);
  if (stoppable) {
    if (button.textContent !== t('Stopping…')) {
      button.disabled = false;
      button.textContent = t('Stop and Save');
    }
    return;
  }
  button.disabled = state === 'running' || (many() && !canExportMany());
  button.textContent = state === 'running' ? t('Exporting…') : exportLabel();
}

/** Makes sure our content script is in the tab (it isn't in tabs opened before install). */
async function ping(
  id: number,
): Promise<{ conversation: boolean; list?: boolean; busy: boolean; job?: string; batch?: boolean; experimental?: boolean } | undefined> {
  const send = () => browser.tabs.sendMessage(id, { type: 'c2p:ping' } satisfies RuntimeMessage);
  try {
    return await send();
  } catch {
    try {
      await browser.scripting.executeScript({ target: { tabId: id }, files: ['/content-scripts/content.js'] });
      return await send();
    } catch {
      return undefined;
    }
  }
}

/** Asks to read a site that is not allowed at install, then carries on. */
function askForSite(site: string, origins: string[]) {
  chatLabel.textContent = t('Chat2PDF needs your permission to read {site} chats. It asks once, and nothing leaves your device.', { site });
  const allow = Object.assign(document.createElement('button'), { type: 'button', className: 'allow', textContent: t('Allow on {site}', { site }) });
  allow.addEventListener('click', async () => {
    // Called first in the click, so the browser treats it as the user's request.
    const granted = await browser.permissions.request({ origins }).catch(() => false);
    if (!granted) {
      chatLabel.textContent = t("Without permission Chat2PDF can't read {site}. You can allow it any time from here.", { site });
      return;
    }
    allow.remove();
    await init();
  });
  chatLabel.after(allow);
}

/** Shows the keyboard shortcut, if one is assigned (users can change it in the browser's shortcut settings). */
async function showShortcut() {
  const command = (await browser.commands?.getAll?.())?.find((c) => c.name === 'export-chat');
  const footer = document.querySelector('footer')!;
  if (!command?.shortcut || footer.querySelector('kbd')) return;
  const kbd = document.createElement('kbd');
  kbd.textContent = command.shortcut;
  footer.append(document.createElement('br'), kbd, ' exports with these settings, from the page.');
}

async function init() {
  showShortcut().catch(() => {});
  writeForm(await loadOptions());

  // ?tab=<id> or ?tabUrl=<match pattern> let automated tests drive the popup as a normal page.
  const params = new URLSearchParams(location.search);
  const override = Number(params.get('tab'));
  const byUrl = params.get('tabUrl');
  const tab = override
    ? await browser.tabs.get(override)
    : byUrl
      ? (await browser.tabs.query({ url: byUrl }))[0]
      : (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  tabId = tab?.id;
  const adapter = tab?.url ? adapterFor(tab.url) : undefined;
  if (!tabId || !adapter) {
    chatLabel.textContent = t('Open a ChatGPT, Claude, Gemini, Perplexity, Grok or DeepSeek conversation, or a Gemini Notebook, to export it.');
    archiveLink.hidden = false;
    return;
  }
  const site = SOURCES[adapter.source].name;
  // Sites beyond ChatGPT and Claude are asked for the first time they are used.
  const origins = originsFor(adapter.source);
  if (origins.length && !(await browser.permissions.contains({ origins }))) {
    askForSite(site, origins);
    return;
  }
  const state = await ping(tabId);
  if (!state) {
    chatLabel.textContent = t('Reload the {site} tab, then try again.', { site });
  } else if (!state.conversation && !state.list) {
    chatLabel.textContent = t('Open a {site} conversation (not the home page).', { site });
  } else {
    const title = (tab.title ?? '').replace(/\s*[-|]\s*(ChatGPT|Claude|Gemini|Perplexity|Grok|DeepSeek)$/i, '').trim();
    chatLabel.textContent = state.conversation ? title || t('{site} conversation', { site }) : t('Pick chats below, or open one to export it.');
    scope.hidden = !state.list;
    chatLabel.title = chatLabel.textContent;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    const logo = Object.assign(document.createElement('img'), {
      src: svgDataUrl(siteIcon(adapter.source, dark ? '#f5f5f7' : '#1d1d1f')),
      alt: '',
      width: 13,
      height: 13,
    });
    siteLabel.replaceChildren(logo, state.experimental ? t('{site} · experimental', { site }) : site);
    siteLabel.title = state.experimental ? t('{site} is read from the page, so a site redesign can break it.', { site }) : '';
    button.disabled = state.busy;
    if (!state.conversation) {
      // On the site's home page there is no open chat, but the history can still be exported.
      for (const r of scope.querySelectorAll<HTMLInputElement>('input')) {
        r.checked = r.value === 'many';
        r.disabled = r.value === 'this';
      }
      setScope();
    }
    if (state.busy) {
      // Reopened while an export runs: follow it, and let a batch be stopped.
      jobId = state.job;
      batchRunning = !!state.batch;
      showStatus(batchRunning ? t('Exporting several chats…') : t('An export is already running in this tab.'));
    }
  }
}

form.addEventListener('change', async (e) => {
  const target = e.target as HTMLInputElement | HTMLSelectElement;
  if (target.name === 'profile' && target.value !== 'custom') {
    // A preset fills in every individual setting.
    writeReading(PROFILES[target.value as Exclude<Profile, 'custom'>].options);
  } else if (target.name.startsWith('r.')) {
    // Changing any individual setting makes it a custom profile.
    (form.elements.namedItem('profile') as HTMLSelectElement).value = 'custom';
  }
  // A finished export's message is about the old settings.
  if (status.dataset.state !== 'running') status.hidden = true;
  if (target.name === 'messages') {
    revealPanel(picker, target.value === 'choose');
    if (target.value === 'choose') await loadPicker();
    else button.disabled = !tabId || (!status.hidden && status.dataset.state === 'running');
  }
  if (target.closest('#picker')) updatePickerCount();
  if (target.name === 'scope') setScope();
  if (target.closest('#chats-list')) {
    if ((target as HTMLInputElement).checked) selected.add(target.value);
    else selected.delete(target.value);
    updateChatCount();
  }
  const options = readForm();
  updateReadingUi(options.reading);
  applyFormat(options.format);
  if (!button.disabled || status.hidden) button.textContent = exportLabel();
  await browser.storage.local.set({ options: storable(options) });
});

// ---------- several chats ----------

/** A batch stays in memory until the ZIP is written, so keep it to a sensible size. */
const MAX_CHATS = 100;

const known = new Map<string, ChatSummary>();
const selected = new Set<string>();
let nextPage: string | undefined;
let chatsLoaded = false;
let batchRunning = false;

const many = () => document.body.dataset.scope === 'many';
const canExportMany = () => selected.size > 0 && selected.size <= MAX_CHATS;

function setScope() {
  const value = (form.elements.namedItem('scope') as RadioNodeList).value;
  document.body.dataset.scope = value;
  revealPanel(chats, value === 'many');
  archiveLink.hidden = value !== 'many';
  if (value === 'many') {
    if (!chatsLoaded) loadChats();
    updateChatCount();
  } else {
    button.disabled = !tabId;
    button.textContent = exportLabel();
  }
}

async function loadChats() {
  if (!tabId) return;
  const note = (text: string) => Object.assign(document.createElement('li'), { className: 'empty', textContent: text });
  if (!chatsLoaded) chatsList.replaceChildren(note('Reading your chats…'));
  chatsMore.disabled = true;
  try {
    const res = await browser.tabs.sendMessage(tabId, { type: 'c2p:list', cursor: nextPage } satisfies RuntimeMessage);
    if (!res?.ok) throw new Error(res?.error ?? 'The page did not respond. Reload it and try again.');
    if (!chatsLoaded) chatsList.replaceChildren();
    chatsLoaded = true;
    // A site that ignores the page number would repeat itself; stop when nothing is new.
    const fresh = (res.chats as ChatSummary[]).filter((c) => !known.has(c.id));
    for (const c of fresh) known.set(c.id, c);
    nextPage = fresh.length ? res.next : undefined;
    chatsList.append(...fresh.map(chatRow));
    if (!known.size) chatsList.replaceChildren(note('No chats found.'));
    filterChats();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (chatsLoaded) showStatus(message, undefined, 'error');
    else chatsList.replaceChildren(note(message));
  }
  chatsMore.disabled = false;
  chatsMore.hidden = !nextPage;
  updateChatCount();
}

function chatRow(c: ChatSummary): HTMLLIElement {
  const li = document.createElement('li');
  li.dataset.title = c.title.toLocaleLowerCase();
  const label = document.createElement('label');
  const when = c.updated ? new Date(c.updated) : undefined;
  label.append(
    Object.assign(document.createElement('input'), { type: 'checkbox', value: c.id }),
    Object.assign(document.createElement('span'), { className: 'text', textContent: c.title, title: c.title }),
    Object.assign(document.createElement('span'), {
      className: 'when',
      textContent: when
        ? when.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            ...(when.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
          })
        : '',
    }),
  );
  li.append(label);
  return li;
}

function filterChats() {
  const words = chatsSearch.value.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  for (const li of chatsList.querySelectorAll<HTMLLIElement>('li[data-title]')) li.hidden = !words.every((w) => li.dataset.title!.includes(w));
}

function updateChatCount() {
  chatsCount.textContent =
    selected.size > MAX_CHATS
      ? t('{n} selected; at most {max} at a time', { n: selected.size, max: MAX_CHATS })
      : known.size
        ? t('{n} of {total} selected', { n: selected.size, total: `${known.size}${nextPage ? '+' : ''}` })
        : '';
  if (!many() || (!status.hidden && status.dataset.state === 'running')) return;
  button.disabled = !canExportMany();
  button.textContent = exportLabel();
}

chatsSearch.addEventListener('input', filterChats);
chatsMore.addEventListener('click', loadChats);
// Enter in the search field must not start the export.
chatsSearch.addEventListener('keydown', (e) => e.key === 'Enter' && e.preventDefault());
chats.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-chats]')?.dataset.chats;
  if (!action) return;
  // "Select all" means the chats shown, so a search can be selected in one go.
  for (const box of chatsList.querySelectorAll<HTMLInputElement>(action === 'all' ? 'li:not([hidden]) input' : 'input')) {
    box.checked = action === 'all';
    if (box.checked) selected.add(box.value);
    else selected.delete(box.value);
  }
  updateChatCount();
});

// ---------- message picker ----------

let pickerLoaded = false;

async function loadPicker() {
  if (pickerLoaded || !tabId) return;
  pickerList.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('Reading the conversation…') }));
  pickerCount.textContent = '';
  try {
    const res = await browser.tabs.sendMessage(tabId, { type: 'c2p:outline' } satisfies RuntimeMessage);
    if (!res?.ok) throw new Error(res?.error ?? 'The page did not respond.');
    pickerList.replaceChildren(
      ...res.messages.map((m: { id: string; role: string; label: string; preview: string }) => {
        const li = document.createElement('li');
        li.className = m.role;
        const label = document.createElement('label');
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', value: m.id, checked: true });
        const role = Object.assign(document.createElement('span'), { className: 'role', textContent: m.label });
        const text = Object.assign(document.createElement('span'), { className: 'text', textContent: m.preview, title: m.preview });
        label.append(box, role, text);
        li.append(label);
        return li;
      }),
    );
    pickerLoaded = true;
  } catch (e) {
    pickerList.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty', textContent: e instanceof Error ? e.message : String(e) }));
  }
  updatePickerCount();
}

function updatePickerCount() {
  const boxes = [...pickerList.querySelectorAll<HTMLInputElement>('input')];
  const n = boxes.filter((b) => b.checked).length;
  pickerCount.textContent = boxes.length ? t('{n} of {total} selected', { n, total: boxes.length }) : '';
  if (!picker.hidden) button.disabled = n === 0 || (!status.hidden && status.dataset.state === 'running');
}

picker.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset.pick;
  if (!action) return;
  for (const b of pickerList.querySelectorAll<HTMLInputElement>('input')) b.checked = action === 'all';
  updatePickerCount();
});

// Sliders update the preview while dragging.
form.addEventListener('input', (e) => {
  if ((e.target as HTMLInputElement).type !== 'range') return;
  (form.elements.namedItem('profile') as HTMLSelectElement).value = 'custom';
  updateReadingUi(readForm().reading);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!tabId) return;
  if (batchRunning) {
    button.disabled = true;
    button.textContent = t('Stopping…');
    await browser.tabs.sendMessage(tabId, { type: 'c2p:stop' } satisfies RuntimeMessage).catch(() => {});
    return;
  }
  const options = readForm();
  await browser.storage.local.set({ options: storable(options) });
  batchRunning = many();
  showStatus(t('Starting…'), 0.02);
  try {
    const request: RuntimeMessage = many()
      ? // In list order (most recent first), whatever order they were ticked in.
        { type: 'c2p:start-batch', options, chats: [...known.values()].filter((c) => selected.has(c.id)) }
      : { type: 'c2p:start', options };
    const res = await browser.tabs.sendMessage(tabId, request);
    if (!res?.ok) throw new Error(res?.error ?? 'The page did not respond. Reload it and try again.');
    jobId = res.jobId;
  } catch (err) {
    showStatus(err instanceof Error ? err.message : String(err), undefined, 'error');
  }
});

browser.runtime.onMessage.addListener((raw) => {
  const msg = raw as RuntimeMessage;
  if (msg.type === 'c2p:progress' && msg.jobId === jobId) {
    showStatus(tm(msg.message), msg.fraction, msg.state);
    if (msg.state === 'done') countSuccess().catch(() => {});
  }
  return false;
});

// ---------- copy ----------

const copyButton = document.querySelector<HTMLButtonElement>('#copy')!;
// Copy is usable whenever Export is, except while a batch runs.
new MutationObserver(() => (copyButton.disabled = button.disabled || batchRunning || many())).observe(button, {
  attributes: true,
  attributeFilter: ['disabled'],
});

/** Plain text for apps that don't take HTML: block elements become lines. */
function plainText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of doc.querySelectorAll('style, script, .anchor')) el.remove();
  // Math as its TeX source, which reads better as text than MathML pieces.
  for (const el of doc.querySelectorAll('math')) {
    const tex = el.querySelector('annotation')?.textContent?.trim();
    const dollars = el.getAttribute('display') === 'block' ? '$$' : '$';
    el.replaceWith(tex ? dollars + tex + dollars : (el.textContent ?? ''));
  }
  for (const el of doc.querySelectorAll('br')) el.replaceWith('\n');
  for (const el of doc.querySelectorAll('p, h1, h2, h3, h4, li, pre, tr, blockquote, figure, div')) el.append('\n');
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

copyButton.addEventListener('click', async () => {
  if (!tabId) return;
  const options = readForm();
  await browser.storage.local.set({ options: storable(options) });
  copyButton.disabled = true;
  showStatus(t('Copying…'), 0.3);
  // The clipboard is written now, while the click still counts as the user's, with the
  // content filled in when the page has rendered it.
  const html = browser.tabs.sendMessage(tabId, { type: 'c2p:copy', options } satisfies RuntimeMessage).then((res) => {
    if (!res?.ok) throw new Error(res?.error ?? 'The page did not respond. Reload it and try again.');
    return res.html as string;
  });
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': html.then((h) => new Blob([h], { type: 'text/html' })),
        'text/plain': html.then((h) => new Blob([plainText(h)], { type: 'text/plain' })),
      }),
    ]);
    showStatus(t('Copied. Paste it into Google Docs, Notion, Word or an email.'), 1, 'done');
    copyButton.textContent = t('Copied');
    copyButton.classList.add('done');
    setTimeout(() => {
      copyButton.textContent = t('Copy');
      copyButton.classList.remove('done');
    }, 2500);
    countSuccess().catch(() => {});
  } catch (e) {
    const failed = await html.then(
      () => undefined,
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    showStatus(failed ?? t('Could not copy: {error}', { error: e instanceof Error ? e.message : String(e) }), undefined, 'error');
  } finally {
    copyButton.disabled = button.disabled;
  }
});

// ---------- continue in another AI, and cite ----------

const handoffButton = document.querySelector<HTMLButtonElement>('#handoff')!;
const citeButton = document.querySelector<HTMLButtonElement>('#cite')!;
const citeMenu = document.querySelector<HTMLElement>('#cite-menu')!;
new MutationObserver(() => {
  handoffButton.disabled = copyButton.disabled;
  citeButton.disabled = copyButton.disabled;
}).observe(copyButton, { attributes: true, attributeFilter: ['disabled'] });

handoffButton.addEventListener('click', async () => {
  if (!tabId) return;
  const options = readForm();
  showStatus(t('Preparing the chat for another assistant…'), 0.3);
  const res = browser.tabs.sendMessage(tabId, { type: 'c2p:handoff', options } satisfies RuntimeMessage).then((r) => {
    if (!r?.ok) throw new Error(r?.error ?? 'The page did not respond. Reload it and try again.');
    return r as { text: string; tokens: number; omitted: number; incomplete?: string };
  });
  try {
    // Written while the click still counts as the user's; the text follows when ready.
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': res.then((r) => new Blob([r.text], { type: 'text/plain' })) })]);
    const r = await res;
    showStatus(
      `${t('Copied (about {tokens} tokens).', { tokens: r.tokens.toLocaleString(locale()) })}${r.omitted ? ` ${t('{n} earlier messages left out to fit.', { n: r.omitted })}` : ''} ${t('Paste it into a new chat in any assistant.')}${r.incomplete ? ` ${r.incomplete}` : ''}`,
      1,
      'done',
    );
  } catch (e) {
    const failed = await res.then(
      () => undefined,
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );
    showStatus(failed ?? t('Could not copy: {error}', { error: e instanceof Error ? e.message : String(e) }), undefined, 'error');
  }
});

let citeInput: Promise<CiteInput> | undefined;
citeButton.addEventListener('click', () => {
  const open = citeMenu.hidden;
  citeMenu.hidden = !open;
  citeButton.setAttribute('aria-expanded', String(open));
  if (!open || !tabId) return;
  citeInput ??= browser.tabs.sendMessage(tabId, { type: 'c2p:cite' } satisfies RuntimeMessage).then((r) => {
    if (!r?.ok) throw new Error(r?.error ?? 'The page did not respond.');
    return r.cite as CiteInput;
  });
  citeInput.catch(() => (citeInput = undefined));
  citeMenu.replaceChildren(
    ...CITE_STYLES.map(([style, label]) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip-button', textContent: label });
      b.title = t('Copy a {style} reference', { style: label });
      b.addEventListener('click', async () => {
        const text = citeInput!.then((c) => citation(c, style));
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
          showStatus(t('{style} reference copied: {text}', { style: label, text: (await text).split('\n')[0].slice(0, 120) }), 1, 'done');
        } catch (e) {
          showStatus(t('Could not make the reference: {error}', { error: e instanceof Error ? e.message : String(e) }), undefined, 'error');
        }
      });
      return b;
    }),
  );
});

// ---------- asking for a rating, once ----------

/** Review pages of the store each build was installed from (the extension id tells them apart). */
const REVIEW_PAGES: Record<string, string> = {
  plifcjbfllcnlioifgfieofdehgeeoca: 'https://chromewebstore.google.com/detail/plifcjbfllcnlioifgfieofdehgeeoca/reviews',
  fhmeflboljcgmljmbmdnpnjdfbgleeka: 'https://microsoftedge.microsoft.com/addons/detail/fhmeflboljcgmljmbmdnpnjdfbgleeka',
  'chat2pdf@chat2pdf.dev': 'https://addons.mozilla.org/firefox/addon/chat2pdf-export/reviews/',
};
const nudge = document.querySelector<HTMLElement>('#nudge')!;
/** Shown after a few good exports, never before the user has seen the product work, and never again once closed. */
const NUDGE_AFTER = 3;

async function countSuccess() {
  const { exports = 0, nudged = false } = (await browser.storage.local.get(['exports', 'nudged'])) as { exports?: number; nudged?: boolean };
  await browser.storage.local.set({ exports: exports + 1 });
  const review = REVIEW_PAGES[browser.runtime.id];
  if (nudged || exports + 1 < NUDGE_AFTER || !review) return;
  document.querySelector<HTMLAnchorElement>('#rate')!.href = review;
  nudge.hidden = false;
}
nudge.addEventListener('click', async (e) => {
  if (!(e.target as HTMLElement).closest('a, button')) return;
  await browser.storage.local.set({ nudged: true });
  nudge.hidden = true;
});

const start = () => init().catch((e) => showStatus(String(e?.message ?? e), undefined, 'error'));
const consent = document.querySelector<HTMLElement>('#consent')!;

// Nothing is read before the first yes.
hasConsent().then((agreed) => {
  if (agreed) return start();
  consent.hidden = false;
  document.body.classList.add('asking');
  consent.querySelector('button')!.addEventListener('click', async () => {
    await giveConsent();
    consent.hidden = true;
    document.body.classList.remove('asking');
    await start();
    button.focus();
  });
});
