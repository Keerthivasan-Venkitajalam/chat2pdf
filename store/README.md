# Store listing kit

Everything the Chrome Web Store, Microsoft Edge Add-ons and Firefox Add-ons (AMO) forms ask for, in one place. The images are rendered from real output by `scripts/store-assets.mjs` (see the top of that file for what it needs). Rerun it after a design change rather than editing the images.

## Images

| File | Size | Use |
|---|---|---|
| `screenshot-1-hero.jpg` | 1280 × 800 | Screenshot 1 (also the README hero) |
| `screenshot-2-pdf.jpg` | 1280 × 800 | Screenshot 2: PDF output |
| `screenshot-3-word.jpg` | 1280 × 800 | Screenshot 3: Word output, rendered by LibreOffice |
| `screenshot-4-reading.jpg` | 1280 × 800 | Screenshot 4: reading comfort |
| `screenshot-5-private.jpg` | 1280 × 800 | Screenshot 5: privacy, dark pages |
| `feature-history.jpg` | 1280 × 800 | Searching and exporting an official data export (README; optional) |
| `feature-several-chats.jpg` | 1280 × 800 | Several chats at once (README; optional for stores that take more than five) |
| `promo-small-440x280.jpg` | 440 × 280 | Chrome small promo tile |
| `promo-marquee-1400x560.jpg` | 1400 × 560 | Chrome marquee promo tile |
| `../public/icon/128.png` | 128 × 128 | Store icon |

All are 24-bit JPEG without transparency, as the Chrome Web Store requires.

## Listing

**Name:** Chat2PDF

**Short description** (129 of 132 characters):

> Export ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek chats to typeset PDF, Word, web pages and Markdown, on your device.

**Category:** Productivity (Chrome: Workflow & planning tools)

**Description:**

> Chat2PDF turns a whole AI conversation into a real document, not a screenshot.
>
> • PDF typeset by Typst: vector math, highlighted code, tables, images, citations, a bookmark for every message, page numbers, selectable text and clickable links. Light or dark pages, A4 or Letter. Accessible (PDF/UA-1 tagging).
> • Word (.docx) with native headings, tables and lists. LaTeX becomes real, editable Word equations.
> • A self-contained web page, Markdown (with images in a ZIP), JSON or plain text.
> • Works with ChatGPT and Claude, plus Gemini, Perplexity, Grok and DeepSeek (experimental). Long chats are never cut off: the extension reads the same data the chat page uses.
> • Reading comfort: presets for dyslexia, ADHD, low vision and visual stress, with a live preview. Choose the font (Lexend, Atkinson Hyperlegible, OpenDyslexic and more), size, spacing and page colour.
> • Press Alt+Shift+P to export the open chat with your last settings, without opening the popup.
> • Open the data export that ChatGPT or Claude emails you: search your whole history, read any chat, and export what you want to keep.
> • Export several chats at once from ChatGPT and Claude: search your history, tick up to 100 chats and get one ZIP with an index page.
> • Pick which messages to export, and whether to include reasoning, tool output and timestamps.
>
> Private by design: everything happens on your device. No account, no analytics, no uploads. The only optional network request downloads a font file when a chat uses a script the bundled fonts don't cover (for example Tamil or Chinese), and you can turn it off.
>
> Open source (MIT).

## Single purpose

> Export the user's AI chat conversations from the site open in the current tab to document files (PDF, Word, web page, Markdown, JSON or text).

## Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Saves the user's export settings (format, theme, reading-comfort choices) and caches downloaded font files. |
| `downloads` | Saves the exported file to the user's Downloads folder. |
| `offscreen` | Runs the Typst typesetter (WebAssembly) in an offscreen document, because the service worker cannot host it. |
| `scripting` | Adds the exporter to chat tabs that were already open before the extension was installed, so the user doesn't have to reload them. |
| Host access: chatgpt.com (and chat.openai.com), claude.ai, gemini.google.com, perplexity.ai (and www.), grok.com, chat.deepseek.com | Reads the conversation open in the tab, through the same requests the chat page makes with the user's existing session, when the user presses Export. When the user chooses "Several chats", it also reads the list of their chats and the ones they tick. |
| Host access: *.oaiusercontent.com, *.googleusercontent.com, assets.grok.com | Downloads the images inside that conversation so they appear in the exported file. |

**Remote code:** None. All code ships in the package. The WebAssembly typesetter is bundled. Font files downloaded on demand are data, not code.

## Privacy practices (Chrome "Data usage" form)

- **Data collected:** none. Leave every category unticked. The conversation is processed in the extension and saved as a local file; it is never sent to the developer or any third party.
- **Certifications:** tick all three. The developer does not sell or transfer user data to third parties, does not use it for unrelated purposes, and does not use it to determine creditworthiness or for lending.
- **Privacy policy URL:** the repository's `PRIVACY.md`.

Firefox: the manifest already declares `data_collection_permissions: { required: ['none'] }`. AMO also asks for the source code archive (`npx wxt zip -b firefox` produces it) and build instructions (README, Install).

## Test instructions for reviewers

1. Sign in to chatgpt.com (any free account) and open any conversation.
2. Click the Chat2PDF toolbar icon, choose PDF, press **Export PDF**.
3. A progress card appears on the page and the PDF is saved to Downloads.
4. Repeat with Word or Markdown, or try **Reading comfort → Dyslexia-friendly**.
