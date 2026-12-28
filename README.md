<div align="center">

<img src="store/cover.jpg" alt="Chat2PDF — turn AI chats into documents you can actually read" width="720">

# Chat2PDF

### Every AI chat, typeset as a real document

ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek chats, and Gemini Notebook (NotebookLM) notebooks, to PDF, Word, web pages and Markdown. Free, open source, and everything happens on your device.

[![version](https://img.shields.io/badge/version-0.12.0-blue?style=for-the-badge)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-MIT-green?style=for-the-badge)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Typst](https://img.shields.io/badge/Typst-WASM-239DAD?style=for-the-badge)](https://typst.app)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/plifcjbfllcnlioifgfieofdehgeeoca?style=for-the-badge&logo=googlechrome&logoColor=white&label=Chrome%20Web%20Store&color=4285F4)](https://chromewebstore.google.com/detail/plifcjbfllcnlioifgfieofdehgeeoca)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox%20Add--ons-in%20review-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/firefox/addon/chat2pdf-export/)
[![Edge Add-ons](https://img.shields.io/badge/Edge%20Add--ons-in%20review-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/fhmeflboljcgmljmbmdnpnjdfbgleeka)
[![CI](https://img.shields.io/github/actions/workflow/status/Keerthivasan-Venkitajalam/chat2pdf/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Keerthivasan-Venkitajalam/chat2pdf/actions/workflows/ci.yml)
[![Ask DeepWiki](https://img.shields.io/badge/Ask-DeepWiki-1F6FEB?style=for-the-badge&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik00IDRoMTF2MmgtMTF6TTQgOWgxNnYyaC0xNnpNNCAxNGgxNnYyaC0xNnpNNCAxOWgxMXYyaC0xMXoiLz48L3N2Zz4=&logoColor=white)](https://deepwiki.com/Keerthivasan-Venkitajalam/chat2pdf)

[Web version](https://keerthivasan-venkitajalam.github.io/chat2pdf/app/) • [Website](https://keerthivasan-venkitajalam.github.io/chat2pdf/) • [Use it](#use-it) • [Formats](#formats) • [Reading comfort](#reading-comfort-dyslexia-adhd-low-vision-visual-stress-autism) • [How it works](#how-it-works) • [Privacy](PRIVACY.md)

</div>

---

<img alt="Chat2PDF: every AI chat, beautifully typeset. The popup next to an exported PDF of a ChatGPT conversation." src="store/screenshot-1-hero.jpg" width="900">

**[Open the web version](https://keerthivasan-venkitajalam.github.io/chat2pdf/app/)** · [Website](https://keerthivasan-venkitajalam.github.io/chat2pdf/) · [Get the extension](#use-it)

Export **ChatGPT, Claude, Gemini, Perplexity, Grok and DeepSeek** conversations to beautifully typeset **PDF**, editable **Word (.docx)**, a self-contained **web page**, **Markdown**, **JSON** and **plain text**, entirely on your device. Chrome, Edge, Brave and other Chromium browsers, Firefox, and Safari (via Xcode).

Chat2PDF reads conversations through the same data the chat page uses, so long chats are never cut off by lazy loading. PDFs are typeset by [Typst](https://typst.app) compiled to WebAssembly and running inside the extension. The result is a real document, not a screenshot: selectable text, vector math, clickable links, a bookmark per message, page numbers, running headers and an accessibility-tagged structure. Word files use native headings, tables, lists and **editable Word equations**. **Mermaid diagrams are drawn as real vector diagrams** in PDF, Word and web pages, not left as code.

<table>
<tr>
<td width="50%"><img alt="PDF: math, code and tables, typeset for real" src="store/screenshot-2-pdf.jpg"></td>
<td width="50%"><img alt="Word: equations you can edit in Word" src="store/screenshot-3-word.jpg"></td>
</tr>
<tr>
<td><img alt="Reading comfort: presets for dyslexia, ADHD, low vision and visual stress" src="store/screenshot-4-reading.jpg"></td>
<td><img alt="Private by design: your chats never leave your device" src="store/screenshot-5-private.jpg"></td>
</tr>
<tr>
<td><img alt="Several chats: search your history, tick chats, get one ZIP with an index page" src="store/feature-several-chats.jpg"></td>
<td><img alt="The data export page: a full-text search through a whole ChatGPT and Claude history, with matches marked" src="store/feature-history.jpg"></td>
</tr>
<tr>
<td colspan="2"><img alt="The same chat in the Academic, Editorial and Terminal looks" src="store/feature-looks.jpg"></td>
</tr>
</table>

<sub>Every image is real output: pages of exported PDFs and Word files and the built popup, composed by <code>scripts/store-assets.mjs</code>. Listing copy, permission justifications and privacy answers for the browser stores are in <a href="store/README.md">store/README.md</a>.</sub>

### What it is good at

- **Typeset, not printed.** Chat2PDF does not print the web page or take a screenshot. It typesets the conversation: real math, page breaks that respect code and images, bookmarks, a contents page, a tagged PDF.
- **Free, unlimited and local.** Every format is free with no daily limit, there is no account, and no server sees your chats. Many chat exporters cap free PDFs at a few a day or render them on their own servers; Chat2PDF typesets on your computer.
- **Safe to share.** API keys, tokens, private keys and passwords pasted into a chat are replaced with `[hidden secret]` before the file is written (on by default).
- **Made for studying and handouts.** Export only the answers, start each question on a new page, or copy the chat straight into Google Docs, Notion, Word or an email.
- **Cite this chat** in APA 7, MLA 9, Chicago or BibTeX, with one click.
- **Continue in another AI.** When a chat hits its length limit, copy it as one compact message (secrets hidden, about 100,000 tokens at most) and paste it into any assistant to carry on.
- **Never silently cut off.** The cover says "All 24 messages" (or "12 of 24" when you chose some), and if a site could not confirm the whole chat was read, the export says so instead of passing off part of it as the whole.
- **Diagrams drawn.** Mermaid diagrams become vector figures in PDF and web pages and pictures in Word. Markdown keeps the source, which GitHub and Obsidian draw natively.
- **Editable Word equations** (OMML), not images of formulas.
- **Reading comfort** for dyslexia, ADHD, low vision and visual stress, based on published guidance.
- **Your whole history.** Search and export everything in the data export that ChatGPT or Claude emails you.
- **Notes-ready Markdown** with front matter and tags, for Obsidian and other note apps. Several chats in Markdown come as an **Obsidian vault**: a note per chat, images in attachments, a home note linking them all.
- **Gemini Notebook (NotebookLM)**, which has no PDF download of its own: the summary, the sources and the chat, with every citation as a footnote naming its source and quoting the passage.
- **In your language.** The popup, the data export page and the documents' own words ("You", "Contents", "Exported on …") come in sixteen languages, following your browser: English, Spanish, German, French, Italian, Brazilian Portuguese, Russian, Turkish, Arabic, Hindi, Tamil, Indonesian, Japanese, Korean and Chinese (simplified and traditional).
- **Asks only for what you use.** Installing asks for ChatGPT and Claude; Gemini, Perplexity, Grok and DeepSeek are asked for the first time you export from them.
- **Five looks**, chosen from small pages in the popup with a live sample: Classic, Studio, Academic, Editorial and Terminal, in PDF, Word and web pages. See [Looks](#looks).
- **Reads well on a phone.** The Phone page (90 × 180 mm) keeps the text at reading size, so there is no zooming and no sideways scrolling.
- **Spring motion** in the popup and in exported web pages, using Rune's own spring presets: things move with momentum and reverse smoothly when interrupted, and stay still when your system asks for reduced motion.

## Sites

| Site | How it reads the chat | Status |
|---|---|---|
| ChatGPT | Conversation API (`/backend-api/conversation`) | Stable |
| Claude | Conversation API (`/api/organizations/…/chat_conversations`) | Stable |
| Gemini | Rendered page (no public data API); scrolls to load the full history | Experimental |
| Perplexity | Thread API (`/rest/thread`) | Experimental |
| Grok | Conversation API (`/rest/app-chat/conversations/…/responses`); follows the branch shown on the page | Experimental |
| DeepSeek | History API (`/api/v0/chat/history_messages`); follows the edited/regenerated branch you are viewing | Experimental |

"Experimental" sites depend on page structure or an API shape that changes more often; the popup labels them.

## Formats

| Format | What you get |
|---|---|
| **PDF** | Typeset with Typst: vector math and diagrams, syntax-coloured code, bookmarks per message, optional contents page, document language set from the chat. Tagged for screen readers to the PDF/UA-1 rules: every formula carries its LaTeX as alternative text, images and diagrams have descriptions, logos are marked as decoration, the title is tagged as the document title, and an answer's headings nest under its message without skipping levels |
| **Word** | Native styles, tables, numbered lists, editable equations, the look's fonts embedded, logos as SVG with PNG fallback |
| **Web page** | One self-contained `.html` file: images, fonts and diagrams embedded, MathML, coloured code with copy buttons, collapsible reasoning, a contents sidebar, light/dark toggle, print stylesheet. Loads nothing from the network |
| **Markdown** | GFM with YAML front matter (title, source, url, model, dates) for Obsidian and similar; images in an `assets/` folder in a ZIP |
| **JSON** | The full site-neutral conversation model, images embedded as base64 |
| **Plain text** | A readable transcript with speaker labels and sources |

## What it handles

| Content | PDF | Word | Web page | Markdown |
|---|---|---|---|---|
| Headings, lists, task lists, quotes, tables | Typeset | Native styles, tables, numbering | Semantic HTML | GFM |
| Code | Syntax-coloured, language logo | Monospace, shaded, language logo | Coloured, copy button | Fenced with language |
| LaTeX math (`\( \)`, `\[ \]`, `$$`) | Vector math; unconvertible formulas fall back to source instead of failing | **Native, editable equations (OMML)** | MathML | Kept as written |
| Mermaid diagrams | **Vector diagram** | Picture | Vector diagram, source folded below | Source (drawn by GitHub/Obsidian) |
| Images (uploads, generated images, charts) | Embedded, scaled | Embedded | Embedded | `assets/` in a ZIP, deduplicated |
| Claude artifacts | Final version as a card; SVG artifacts drawn as images | Same | Same | Section |
| ChatGPT canvas | Card | Same | Same | Section |
| Reasoning / thinking (ChatGPT, Claude, Grok, DeepSeek, Gemini) | Optional aside | Optional | Optional, collapsible | Optional `<details>` |
| Web search citations (all sites; Grok and DeepSeek citation markers become numbered links) | Inline links + a Sources list | Same | Same | Same |
| Tool use (code interpreter, analysis tool, searches) | Optional | Optional | Optional | Optional |
| Edited / regenerated branches | Only the branch you are viewing | Same | Same | Same |
| Emoji | Colour (Twemoji) | Unicode | Unicode | Unicode |
| Tamil, Hindi, Bengali, Telugu, Kannada, Malayalam, Gujarati, Punjabi, Chinese, Japanese, Korean, Arabic, Hebrew, Thai | Noto fonts fetched on demand, cached | Unicode | System fonts | Unicode |

Options: five looks, light or dark, A4, US Letter or a phone page, timestamps, contents page, draw diagrams, reasoning and tool output on or off, **choose which messages to export** (the popup lists every message with a checkbox), and the reading-comfort settings below.

## Looks

| Look | What it is like | Type |
|---|---|---|
| **Classic** | Clean and friendly, with the assistant's colour and logo | Inter, Inter Tight |
| **Studio** | Neutral greys and small fixed-width labels, after [Rune](https://github.com/anomalyco/rune), the UI toolkit from the makers of OpenCode | Inter, JetBrains Mono |
| **Academic** | A journal paper: centred title, numbered questions, justified text, tables with rules above and below | Libertinus Serif and Math |
| **Editorial** | A magazine interview: large questions, names in the margin, one red accent | Source Serif 4, Inter for labels |
| **Terminal** | Fixed-width text, framed code, `#` before headings, thin green and amber rules | JetBrains Mono |

A look sets the type, spacing, running heads, code, tables, quotations and contents page. It works with the settings around it:

- **Dark pages** have their own palette in every look. Small text reads at 4.5:1 or better in Academic, Editorial and Terminal, in light and dark and on every page colour (measured in `tests/looks.test.ts`).
- **Reading comfort comes first.** A chosen font replaces the look's fonts, high contrast and minimal design replace its colours, and wider spacing turns justified text off.
- **Other scripts.** Right-to-left chats are mirrored, names in the margin and lists included. Languages without hyphenation are not justified.
- **Word** keeps the fonts, colours, rules and running heads, always on a light page. Editorial puts names above the text there, because Word cannot flow a margin column over pages.
- **Labels in PDFs** follow your browser's language when the chat's own fonts can show it. A Japanese browser exporting an English chat gets English labels in the PDF, so that no font has to be fetched for a label; Word and web pages use Japanese.

## Design

- **Type (Classic):** Inter for text, Inter Tight (Inter's display cut) for titles, names and headings, JetBrains Mono for code, New Computer Modern Math for formulas. All are embedded in PDFs and Word files, and web pages embed small Latin WOFF2 cuts, so documents look the same on any computer. Reading-comfort fonts replace the look's fonts everywhere when chosen.
- **Logos:** each assistant's real logo marks its messages, on the cover line and in the running header; your messages get a person glyph. Code blocks show the language's logo and proper name (`py` → Python, `tsx` → TypeScript, about 50 languages). Monochrome marks (OpenAI, Grok, Rust…) follow the theme's text colour. Logos come from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT) for AI sites and [Simple Icons](https://simpleicons.org) (CC0) for languages; they are trademarks of their owners, used only to identify a chat's source and a code block's language. Regenerate with `npm run brand-icons`.

## Reading comfort (dyslexia, ADHD, low vision, visual stress, autism)

The popup's **Reading comfort** section changes how the PDF and Word file are laid out. Pick a preset, or open **Adjust** and set everything yourself; a live preview in the popup shows the result with the real fonts before you export.

| Preset | What it does |
|---|---|
| Dyslexia-friendly | Lexend at 115%, wider letter (0.04 em) and word (135%) spacing, 1.6 line spacing, cream page, **bold instead of italics**, lines of about 65 characters, space between messages |
| ADHD focus | Fewer distractions (no colour accents, plain "You:" / "ChatGPT:" labels, uncoloured code), clear breaks between messages, shorter lines, optional **bold word beginnings** to help keep your place |
| Low vision | Atkinson Hyperlegible at 150%, high contrast (black text, darker lines, underlined links), bold instead of italics |
| Visual stress | Soft blue page (six tints to choose from), softer contrast, extra line and letter spacing |
| Calm & minimal | A predictable, low-stimulation layout: muted colours, no syntax colouring, plain labels, soft grey page |

Every setting is individual: font (Inter, Lexend, Atkinson Hyperlegible, OpenDyslexic, Libertinus), text size (80–200%), line spacing, letter spacing, word spacing, page colour (white, cream, soft blue, mint, peach, lilac, soft grey), bold instead of italics, shorter lines, high contrast, space between messages, minimal design, bold word beginnings.

The presets follow published guidance: the British Dyslexia Association's *Dyslexia Style Guide* (sans-serif 12–14 pt, generous letter and word spacing, 1.5 line spacing, off-white backgrounds, bold rather than italics or underline, left-aligned, 60–70 character lines), WCAG 2.2 success criteria 1.4.8 and 1.4.12 (text spacing and visual presentation), and the W3C's guidance on making content usable for people with cognitive and learning disabilities. All sizes in the PDF scale together, so a 150% setting also enlarges headers, labels and code. Bold word beginnings is offered because some readers like it; studies have not shown it speeds up reading in general, and the popup says so.

In Word files, the chosen font is **embedded** so the document looks the same on computers that don't have it, and the page colour, sizes, line and letter spacing, bold emphasis and word beginnings carry over. Word has no word-spacing setting, so that one is PDF-only, and Word shows page colours on screen but prints them only if "Print background colors" is on.

## Use it

**In your browser, nothing to install:** [the web version](https://keerthivasan-venkitajalam.github.io/chat2pdf/app/) opens the data export that ChatGPT or Claude emails you, in any modern browser, phones included. It runs the same code as the extension, on your device.

**As an extension**, to export the chat you have open:

- **From the stores:** [Chrome Web Store](https://chromewebstore.google.com/detail/plifcjbfllcnlioifgfieofdehgeeoca) (Chrome, Brave, Opera, and Edge with *Allow extensions from other stores*). [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/chat2pdf-export/) and [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/fhmeflboljcgmljmbmdnpnjdfbgleeka) have version 0.5.0 in review (the links work once approved); until they approve it, install it from the release:
- **Chrome, Edge, Brave, Opera:** download `chat2pdf-…-chrome.zip` from the [latest release](https://github.com/Keerthivasan-Venkitajalam/chat2pdf/releases/latest) and unpack it. Open `chrome://extensions`, turn on Developer mode, choose *Load unpacked* and pick the folder.
- **Firefox (140 or later):** download `chat2pdf-…-firefox.zip`, open `about:debugging` → This Firefox → Load Temporary Add-on, and pick the ZIP. Firefox forgets temporary add-ons when it closes; a permanent install needs the version signed by Mozilla.
- **Safari (macOS):** build it from source (below), run `xcrun safari-web-extension-converter .output/safari-mv2`, build the generated Xcode project and enable the extension in Safari's settings.

The first time you open it, Chat2PDF says what it reads and asks for your agreement. It reads nothing before that.

Open a conversation, click the Chat2PDF icon, choose a format, press **Export**. To export part of a chat, set **Messages** to *Choose…* and tick the messages you want. A progress card appears on the page; the file lands in your Downloads folder.

**Your whole history, from the official data export.** ChatGPT (*Settings → Data controls → Export data*) and Claude (*Settings → Privacy → Export data*) both email you a ZIP with every chat you have had. Choose *Export your whole history* in the popup, or open the [web version](https://keerthivasan-venkitajalam.github.io/chat2pdf/app/), and drop it there. You can search everything that was said, read any chat as a page, and export the ones you want in any format, without opening either site. The ZIP is read through its index and unpacked only where needed, so multi-gigabyte exports work; a test history of 30,000 chats (99 MB of JSON) opens in about 5 seconds. ChatGPT exports include your images. Claude exports only name uploaded files, so those are listed, not shown.

**Several chats at once (ChatGPT and Claude).** Switch the popup to *Several chats*, also from the site's home page. Search your history, tick up to 100 chats and export them in any format as one ZIP, with dated file names and an index page that links to every chat.
- A chat that can't be read is skipped, and the index says why.
- If the site asks to slow down, the export waits and tries again.
- *Stop* saves what is finished so far.

Chats inside ChatGPT projects are not in the list ChatGPT returns; open those one at a time.

Or press **Alt+Shift+P** on a conversation: it exports straight away with the settings you last used in the popup. You can change the keys in the browser's extension-shortcut settings (`chrome://extensions/shortcuts`; in Firefox, `about:addons` → gear icon → Manage Extension Shortcuts).

## Privacy

- The conversation is fetched by the page itself with your existing session and processed inside the extension. It is never sent to any server.
- The only other network request is optional: a Noto font file from the jsDelivr CDN when a chat uses a script the bundled fonts don't cover. Turn off "Download fonts for other scripts" to work fully offline.
- No analytics, no accounts. See [PRIVACY.md](PRIVACY.md).

## How it works

```
popup ──start──▶ content script on the chat site
                   │  site adapter → site-neutral Conversation (src/model/types.ts)
                   ▼
           export engine: offscreen document (Chrome/Edge) or background page (Firefox/Safari)
                   │  PDF: Markdown → mdast → Typst code → Typst WASM → PDF
                   │  Word: mdast → docx, LaTeX → MathML (temml) → OMML
                   │  Web page: mdast → HTML (MathML, lowlight), everything embedded
                   │  Markdown: GFM + assets ZIP; JSON; text
                   │  Mermaid → SVG (PDF, Word, web page)
                   ▼
           chrome.downloads, or saved from the page where there is no downloads API (Safari)
```

- **`src/adapters/`**: one adapter per site (`chatgpt/`, `claude/`, `gemini/`, `perplexity/`, `grok/`, `deepseek/`), all producing the same `Conversation`. Claude's adapter follows the message tree to the branch you're viewing and rebuilds each artifact's final version from its create/update/rewrite history.
- **`src/export/typst/`**: the PDF design (`template.ts`) and emitter. Chat text reaches Typst only as string literals, so nothing in a chat can be interpreted as Typst markup.
- **`src/export/docx/`**: the Word writer and a LaTeX → OMML converter, so equations stay editable in Word.
- **`src/export/html.ts`**, **`src/export/data.ts`**: the web page, JSON and text writers.
- **`src/engine/diagrams.ts`**: draws Mermaid diagrams with Mermaid's own prebuilt ES-module build (shipped unmodified under `mermaid/` and loaded only when a chat has diagrams), with plain SVG text so the PDF engine can draw them. A diagram that fails falls back to its source.
- **`src/brand/`**: generated site and language logos.
- **`src/engine/pdf.ts`**: self-healing compile. Formulas or images that fail are switched to fallbacks one at a time, so one bad formula never costs the whole document.
- **`src/engine/host.ts`**: the export engine, hosted per browser.
- **`wxt.config.ts`**: per-browser manifests, and the patch for typst.ts building functions from strings (forbidden in extensions).

## Build from source

Needs Node.js 22 and npm 10, on Windows, macOS or Linux. These commands produce exactly the files in the release packages:

```bash
npm ci
npm run fonts                # bundled fonts: from npm packages and checksum-pinned CDN files
npm run build                # Chrome / Edge → .output/chrome-mv3
npm run build -- -b firefox  # Firefox → .output/firefox-mv2
npm run build -- -b safari   # Safari → .output/safari-mv2
npm run zip                  # the Chrome package
npx wxt zip -b firefox       # the Firefox package, and the sources archive Mozilla asks for
```

The sources archive was unpacked in an empty folder, built with these commands and compared with the Firefox package: all files were identical.

## Development

```bash
npm run dev            # WXT dev mode
npm test               # 231 unit, rendering, Word, web page, look and reading-comfort tests; writes samples into out/
npm run typecheck
npm run lint           # Biome (lint and formatting); npm run format fixes
npm run test:coverage  # with coverage gates (browser-only entry points are covered by the end-to-end suites)
npm run check          # lint, typecheck, tests with coverage and build: what CI runs
npm run check:pdfua    # every PDF the tests typeset, checked against PDF/UA-1 by Typst's own checker (see below)
npm run sbom           # CycloneDX SBOM of the shipped dependencies
npm run build && npm run e2e   # built extension in Chromium against mock ChatGPT, Claude, Grok and DeepSeek sites
npm run e2e:firefox            # Firefox build in Playwright's Firefox (installed as a temporary add-on)
npm run build:site && npm run e2e:site   # the website and web version, in Chromium, Firefox and WebKit
```

## What has been verified

- **Unit and rendering tests (231):** adapters for all six sites against fixtures (including branch selection, citation markers, control messages and API errors for Grok and DeepSeek); web page structure, MathML, embedded images and that hostile chat content (scripts, `onerror`, `javascript:` links) is neutralised; JSON and text; Mermaid source discovery, SVG sizing and diagram embedding in PDF and Word; contents page; message selection; document-language detection; PDF rendering (light, dark, serif/Letter, hostile input, corrupt images, a 240-message chat, Tamil and Chinese fonts fetched live); every reading-comfort preset plus OpenDyslexic and dark high-contrast, each checked to compile without font warnings and to embed the right font; Markdown/ZIP; Word output; and every look: contrast of each colour, page sizes, fonts, labels in other languages, right-to-left pages and the picker in the popup.
- **PDF/UA-1 (accessible PDF):** `npm run check:pdfua` writes out the exact Typst project each test hands to the compiler (34 documents: all six sites, diagrams, tables, citations, the hostile-input chat, dark mode, every look, the phone page, Arabic, every reading-comfort preset) and compiles it with the native Typst 0.14.2 CLI, the same version as the extension's WebAssembly compiler, in `--pdf-standard ua-1` mode, which refuses documents with missing alternative text, skipped heading levels, untagged decoration or text a font cannot show. All 34 pass with no errors or warnings; CI runs the check on every push. The first run found the gaps fixed in 0.3.0: formulas and logos without alternative text, and headings that jumped from a message (level 1) straight to level 3. The extension's own PDFs are tagged the same way but do not carry the PDF/UA identifier, because the WebAssembly API has no switch for it.
- **Word files are checked independently:** pandoc reads every equation back as the right TeX (e.g. `\frac{e^{z_i - \max_k z_k}}{\sum_{j=1}^{n} …}`, `\boxed{…}`), python-docx opens the file and finds the tables and images, the dyslexia-friendly file embeds Lexend and has the cream page, and emphasis reads back as bold.
- **Chrome end to end (131 checks):** the built extension, loaded in Chromium (the run for 0.12.0 was made in Edge, with `PW_CHANNEL=msedge`), refuses every way of reading a chat until the person agrees, then exports a ChatGPT chat to PDF, Word and Markdown and a Claude chat to PDF and Word from mock sites that serve the conversation APIs, sessions and images; the popup's dyslexia preset fills in every setting, the preview uses the real font, changing a setting switches to Custom, and the exported PDF and Word files use Lexend. It chooses the Editorial look and a phone page and finds both in the PDF, and the Academic look in Word. It also exports a ChatGPT chat as a web page, text and JSON; uses the message picker to export 2 chosen messages; exports a Grok chat (with a Mermaid diagram drawn by the real Mermaid in the browser) to a web page, PDF with contents page and Word; and a DeepSeek chat to Markdown and PDF. It picks several chats from a paged, searchable history and checks the ZIP: complete PDFs, dated names, an index naming the deleted chat it had to skip, a rate limit waited out, and Stop saving what was done. It opens a ChatGPT and a Claude data export together, searches the messages, reads a chat as a page, exports to PDF and Word with the images from the ZIP, and checks that neither site was contacted. A full PDF export, including the first WebAssembly load and font downloads, takes about 5 seconds.
- **Firefox end to end:** the Firefox build, installed as a temporary add-on in Playwright's Firefox, captures a chat, downloads its images, typesets the PDF in the background page and saves it, then exports a Grok chat as a web page with its Mermaid diagram drawn in the background page. This run found two Firefox-only bugs, both fixed: Firefox content scripts don't resolve relative URLs in `fetch` (every export would have failed), and data fetched in the page's context can't be sliced by the extension (`pageFetch` now copies it). Playwright's Firefox can't open extension pages, so this test starts the export through a hook compiled only into `--mode e2e` builds; release builds don't contain it. The data export page is tested from a test address instead, with the built page, engine and WebAssembly running in Firefox and only the extension's settings and file addresses stubbed.
- **Web version:** the built site, served from a subfolder as on GitHub Pages, opens the sample chats and typesets a PDF in Chromium, Firefox and WebKit (Safari's engine; 0.12.0 was run in Edge only), and asks no other site for anything but Noto font files.
- **Firefox package:** Mozilla's `web-ext lint` reports 0 errors. Its warnings are in third-party code: feature-detection and `innerHTML` use in bundled libraries and in Mermaid's unmodified files (Mermaid sanitises with DOMPurify; `Function` fallbacks are never reached and would be blocked by the extension's CSP). Mermaid ships as its own prebuilt files rather than bundled, so every file stays under the 5 MB the validator can parse and reviewers can match them to the published package.

## Known limitations

- The site APIs are undocumented. Every adapter is tested against fixtures modelled on each site's current responses, but none has been run against the **live** site in this repository's tests. If a site changes, the fix is in that site's folder under `src/adapters/`.
- Gemini, Perplexity, Grok and DeepSeek are experimental for that reason; Gemini in particular reads the page, so a redesign breaks it until its selectors are updated. Grok and DeepSeek's API shapes were taken from open-source exporters and community documentation (October 2026), not from official docs.
- The Safari build was built but not run (the Safari converter needs macOS and Xcode). The Firefox popup itself is not driven by the Firefox test (it is the same code as the Chrome popup, which is).
- HTML/React artifacts are shown as source, not rendered. Mermaid diagram labels in PDFs are measured with Inter, so other scripts in diagram labels may be spaced slightly off.
- The translations were not reviewed by native speakers; corrections are welcome in `src/i18n/`.
- Word's contents page isn't generated (Word would ask to update fields on opening); PDF and web pages have one.
- Shared links (`/share/…`) are not supported; open the conversation itself.
- The unpacked extension is about 61 MB (28 MB Typst compiler, 13 MB colour emoji font, 5 MB Mermaid loaded only on demand); the Chrome package is 26 MB.

## Contributing, security and conduct

- **Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md). `npm run check` runs every check CI runs; commits are signed off (DCO).
- **Security:** report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). Releases carry build provenance attestations; CI actions are pinned to commit SHAs; CodeQL, OpenSSF Scorecard, dependency review and Dependabot run on the repository.
- **Conduct:** [Contributor Covenant 2.1](CODE_OF_CONDUCT.md).
- **Changes:** [CHANGELOG.md](CHANGELOG.md).

## Licence

MIT. Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and their full licence texts ship with the extension and the web version as `licenses.txt`. Chat2PDF is an independent project, not affiliated with or endorsed by OpenAI, Anthropic, Google, Perplexity, xAI or DeepSeek. Bundled fonts (Inter, Inter Tight, JetBrains Mono, Lexend, Atkinson Hyperlegible, OpenDyslexic, Libertinus, Source Serif 4, New Computer Modern Math, Twemoji) are under the SIL Open Font License or CC-BY; Typst and typst.ts under Apache 2.0; docx, temml, turndown, Mermaid, lowlight, mdast-util-to-hast, hast-util-to-html and LobeHub Icons under MIT; Simple Icons under CC0. Brand logos remain trademarks of their owners.
