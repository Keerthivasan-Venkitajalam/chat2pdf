# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.12.0] - 2026-12-28

### Added
- **Three new looks: Academic, Editorial and Terminal**, next to Classic and Studio. Academic is set like a journal paper in Libertinus Serif, Editorial like a magazine interview in Source Serif 4 with names in the margin, Terminal in JetBrains Mono with framed code. Each has its own running heads, tables, code, quotations, formulas, contents page and dark palette, and carries over to Word and web pages. They work together with every reading-comfort setting.
- **The look is chosen from small pages** in the popup and on the data export page, and the live sample shows it in its real fonts.
- **A phone page** (90 × 180 mm) for PDF and Word: text at reading size, with no zooming. A table too wide for it becomes a list of records in the PDF.
- **Documents and the data export page in sixteen languages.** "You", "Contents", "Exported on …", thinking times, sources and the index of several chats follow the browser's language in PDF, Word, web pages, Markdown and text. The keys in Markdown front matter and JSON stay in English, so scripts keep working.
- `PW_CHANNEL` runs the browser tests and the store pictures in an installed browser such as Edge.

### Changed
- Arabic and Hebrew chats are laid out from the right in Word and web pages too, lists and tables included, and every look is mirrored for them in PDFs.
- A saved look or paper size that this version does not know falls back to the default.
- The package is about 5 MB larger unpacked, for the two new font families.

### Fixed
- Word: wide tables broke short words such as "Provider" in two. Columns now make room for their longest word.
- Word: the words after an emoji changed font. Task lists showed a bullet beside the box.
- PDF: a long task fell below its box; it now hangs beside it. A canvas heading that repeats its title is printed once.

## [0.11.1] - 2026-12-21

### Fixed
- **ChatGPT's interactive answers export properly.** Answers that build their content with code (loops, stored values, on/off sections) printed that code as text and left out what it would have shown. Palettes, quizzes, choice lists and charts now appear, and quizzes print the right answer and why under each question. Nothing from a chat is ever run; only its values are read.
- Very wide left-to-right diagrams are drawn top to bottom, and diagrams may use more of the page, so their labels stay readable.
- A title written in bold stays on the same page as what follows it, and wrapped headings are spaced properly.
- A line right after a table no longer becomes a row of it, and the facts under the title no longer break mid-date.

## [0.11.0] - 2026-12-19

### Added
- **Seven more languages** for the popup and the store listing: Hindi, Tamil, Arabic (right to left), Indonesian, Turkish, Russian and Italian, sixteen in all.
- **Progress and error messages in your language**: reading, downloading images, typesetting, "Saved …" with its notes, the warnings about chats that may be cut off, and the common errors (not signed in, rate-limited, refused), in the page and in the popup.
- **Gemini Notebook citations quote their passage**: each footnote now gives the source's name and the words it was cited for, read from the citation's popover while exporting (up to 150 citations).

### Fixed
- The popup's two-option switches grow to fit longer labels in other languages instead of clipping them.

## [0.10.0] - 2026-12-18

### Added
- **Gemini Notebook** (notebook.google.com, formerly NotebookLM): exports an open notebook with its title, the notebook summary, the list of sources and the chat. Each citation becomes a footnote naming the source it points to, and tables, headings, lists and code keep their shape. Asked for the first time you use it, like the other optional sites; experimental, since it reads the page.
- **The popup in nine languages**: English, Spanish, German, French, Brazilian Portuguese, Japanese, Korean, and Simplified and Traditional Chinese, chosen from the browser's language. The extension's name and description in the browser and the stores are translated too. Progress messages from the chat page are still in English.

### Fixed
- Tables in chats read from the page (Gemini, Gemini Notebook) are converted without parsing HTML strings, which pages that enforce Trusted Types refuse.

## [0.9.0] - 2026-12-18

### Added
- **Obsidian vault** when several chats are exported as Markdown: every chat is a note in `Chats/`, its images in `attachments/`, its title as an alias, and a home note links them all. Unzip it and open the folder as a vault. The web page index is still there.

### Changed
- **Fewer permissions at install.** Chat2PDF asks only for ChatGPT and Claude when it is installed. Gemini, Perplexity, Grok and DeepSeek are asked for the first time you export from them, with an "Allow on Gemini" button in the popup; the exporter is then added to that site. Browsers normally keep the sites an existing installation already had; where one does not, the popup asks once.

## [0.8.0] - 2026-12-18

### Added
- **Continue in another AI**: copies the chat as one compact message to paste into any assistant when a chat hits its length limit or another model should take over. Reasoning, tool calls and images are left out (images are named), passwords and keys are hidden, and a very long chat keeps its first question and as many of the latest messages as fit about 100,000 tokens. The popup says how many tokens it is and what was left out.
- **Cite this chat**: copies a reference in APA 7, MLA 9, Chicago or BibTeX, with the company as author, the model and version date, the first question where the style quotes the prompt, and the chat's address.
- **Completeness on the cover**: "All 24 messages", or "12 of 24 messages" when you chose some, in PDF, Word and web pages. When a chat could not be confirmed whole, the cover says the chat may be longer and the popup says why: Gemini still loading older messages when the export started, or a Perplexity thread at the 200 questions its API sends. Silently cut-off exports are the most common complaint about chat exporters.

## [0.7.0] - 2026-12-17

### Added
- **Studio look** for PDF, Word and web pages, beside Classic: the design language of Rune, the UI toolkit from the makers of OpenCode, taken from its OpenCode theme. Neutral greys, its interactive blue and its syntax colours, small radii, outlined question cards, and names, times and labels in small monospace capitals. Body text stays proportional (Inter or your reading font), since that reads faster than monospace; light is the default because dark-on-light reads better in print and for most low-vision readers. High contrast and the minimal design still take precedence.
- **Spring motion**, after Rune's physics model: springs set by duration and bounce, using Rune's own presets (SNAP, MORPH, REFLOW, POP), that keep their momentum when interrupted. In the popup the selection thumbs, switches and chevrons spring; panels (Customise, the message picker, the chat list) grow and shrink and reverse smoothly half-way; the progress bar glides instead of jumping; status and rating cards spring in. In exported web pages, reasoning and diagram-source sections open and close with a spring and copy buttons pop. Everything stops when the system asks for reduced motion.

## [0.6.0] - 2026-12-17

### Added
- **Copy**, next to Export: puts the chat on the clipboard as formatted text, to paste into Google Docs, Notion, Word or an email, with plain text for apps that don't take formatting. It uses the click itself to reach the clipboard, so it needs no new permission.
- **Hide passwords & API keys** (on by default): API keys (OpenAI, Anthropic, GitHub, GitLab, AWS, Google, Slack, Stripe, Hugging Face and others), private key blocks, JSON web tokens, passwords in connection URLs and `.env` lines, and quoted values given to names like `password` or `api_key` become `[hidden secret]` in every format. Examples and placeholders (`YOUR_API_KEY`, `process.env.…`) are left alone. The export says how many were hidden.
- **Your questions** switch: off exports only the answers, for study notes and handouts.
- **New page for each question** in PDF and Word.
- A one-time note after a few successful exports with links to rate Chat2PDF in the store it came from or to report a problem. Closing it hides it for good; nothing is counted outside your browser.
- Markdown front matter gains `tags`, so exported chats are easy to find in Obsidian.

## [0.5.0] - 2026-12-16

### Added
- ChatGPT's answer layouts. ChatGPT now writes some answers in its own layout language (`<box>`, `<row>`, `<grid>`, `<badge>`, `<Cite>`, `<AsyncImage>`, `<Link>` and about 40 more), which earlier versions printed as tags. Every format now shows the content: cards as paragraphs with stacked lines, rows as one line, grids and lists as bullet lists, layout tables and charts as tables, badges as chips, checklists as task lists, drafts as quotes, arrow icons as arrows. Template code is never run or printed; unknown components keep their text.
- Pictures ChatGPT found on the web for an answer are downloaded and placed in the export, captioned with the site they came from. Logos keep the size ChatGPT showed them at and sit beside their card's text, aligned left. They come from ChatGPT's own image host (`images.openai.com`, a new host permission), without cookies.
- Citations in layout answers link to the cited pages and are added to the answer's sources, using ChatGPT's own resolution or the search results recorded in the chat; several pages on one site show as one chip (`valkey.io +1`). `<Link ref=…>` links resolve the same way. People, places and companies marked in an answer keep their names.
- Checked against a live chat: the conversation data carries no tag positions, so pictures are matched to their tag by search query, and citations and links by reference.
- SVG drawings in code blocks and artifacts are drawn as pictures (scripts and event handlers removed), like Mermaid diagrams.
- `tests/rich-answers.test.ts` renders the layout answers, raw HTML, an SVG drawing and all 23 Mermaid diagram types to PDF, Word, HTML and Markdown.

### Fixed
- Raw HTML in any chat's answers (`<br>`, `<sup>`, `<sub>`, `<b>`, `<kbd>`, `<a>`, `<details>`, HTML tables, `<img>`) was printed as tag text in PDF and Word. It is now formatting: superscript and subscript, bold, links, real tables, a bold summary line. Scripts, styles and embeds are dropped.
- A Mermaid block that ChatGPT also records as a widget reference could be deleted from the answer: only citation markers are now replaced.
- Mermaid user-journey diagrams lost their task labels in PDF: Mermaid writes them as HTML, which the PDF engine cannot draw. Such labels are now converted to SVG text.

## [0.4.2] - 2026-12-15

### Changed
- A shorter extension description that does not list every supported chat site. The Chrome Web Store rejected 0.4.1 for keyword spam because of that list.

## [0.4.1] - 2026-12-15

### Changed
- A new icon: a typeset page whose corner is a speech-bubble tail. It is also the mark on the progress card.

### Fixed
- The Chrome Web Store refused the 0.4.0 package: the manifest description was 138 characters, over its limit of 132. It is now 129, and the build fails if it grows past the limit.

## [0.4.0] - 2026-12-13

### Added
- A website with a web version of the data export page: the same code and engine as the extension, in any modern browser, with sample chats to try. Built by `npm run build:site` and tested in Chromium, Firefox and WebKit.
- A first-run card that says what the extension reads and asks for agreement. Until then every way of reading a chat is refused, including the keyboard shortcut.
- The full licence texts of all bundled fonts and libraries (`licenses.txt`), and the privacy policy, inside the extension.
- Export from the official ChatGPT and Claude data exports: a page that opens the ZIP they email you, searches every message in it, opens any chat for reading, and exports the chosen ones in any format (one file, or ZIPs with an index page). Handles numbered conversation files, ZIPs inside a ZIP, ZIP64 archives over 4 GB, several exports at once, and untitled or damaged chats. Needs no new permission and contacts neither site.
- Export several chats at once from ChatGPT and Claude, also from the site's home page: a searchable history in the popup, up to 100 chats in any format, one ZIP with dated names and an index page. Failed chats are skipped and explained, rate limits are waited out, Stop saves what is done, and a reopened popup picks up the running export. Needs no new permission.
- Keyboard shortcut (Alt+Shift+P, changeable in the browser's shortcut settings) that exports the open conversation with the last-used settings, without the popup. Needs no new permission. The popup shows the assigned keys.
- Store listing kit in `store/`: five 1280×800 screenshots, the small and marquee promo tiles, listing copy, single-purpose statement, permission justifications, privacy-practice answers and reviewer test steps.
- `scripts/store-assets.mjs` renders those images from real output: exported PDF pages, a Word file rendered by LibreOffice, and the built popup driven against a mock chat site.
- README hero and gallery from the same images.

### Changed
- Needs Chrome 116 or Firefox 140. The extension no longer asks for access to chat.openai.com, which only redirects to chatgpt.com.
- The 128-pixel icon has the clear space the Chrome Web Store asks for.

### Fixed
- Files attached to Claude messages that are not images are now listed in the export instead of being left out.
- In the popup, the labels of the Appearance and Paper controls showed through the export bar when they scrolled under it.

## [0.3.0] - 2026-10-15

### Added
- Accessible PDFs to the PDF/UA-1 rules: formulas carry their LaTeX as alternative text, logos and avatars are marked as decoration (artifacts), and the cover title is tagged as the document title.
- `npm run check:pdfua`: compiles every document the tests typeset with the native Typst 0.14.2 CLI (SHA-256-pinned download) in PDF/UA-1 mode; runs in CI. All 19 pass.

### Changed
- Headings inside an answer are renumbered to nest under their message without gaps, in PDF, Word and web pages (an answer that starts at `###` no longer jumps two outline levels). Their sizes are unchanged.

## [0.2.0] - 2026-10-15

### Added
- Grok and DeepSeek support (experimental): active branch, thinking, citations turned into numbered source links, uploads and generated images.
- Web page export: one self-contained file with embedded images, fonts and diagrams, MathML, coloured code with copy buttons, collapsible reasoning, a contents sidebar, a light/dark toggle and a print stylesheet.
- JSON (the full site-neutral model, images embedded) and plain-text exports.
- Mermaid diagrams drawn as vector figures in PDF and web pages and as pictures in Word, using Mermaid's own prebuilt files loaded only when a chat has diagrams.
- Choose which messages to export, from a list in the popup.
- PDF contents page listing each question; document language detected from the chat.
- Real brand logos for each assistant and about 50 programming languages; Inter Tight display type; Inter and JetBrains Mono embedded in Word files.
- Firefox end-to-end test for diagrams in the background page.
- Biome lint and format, coverage gates, CycloneDX SBOM, CI with Chromium and Firefox end-to-end runs and Mozilla's add-on linter, CodeQL, OpenSSF Scorecard, Dependabot, release workflow with build provenance.

### Fixed
- The Firefox end-to-end test ran a stale build; it now uses the e2e build output.
- Mermaid bundled into Firefox's background script exceeded the 5 MB addons.mozilla.org's validator can parse.

## [0.1.0] - 2026-10-14

### Added
- First release: ChatGPT and Claude (stable), Gemini and Perplexity (experimental); Typst-typeset PDF, Word with editable equations, Markdown; reading-comfort presets; Chrome, Firefox and Safari builds.

[Unreleased]: ../../compare/v0.12.0...HEAD
[0.12.0]: ../../compare/v0.11.1...v0.12.0
[0.11.1]: ../../compare/v0.11.0...v0.11.1
[0.11.0]: ../../compare/v0.10.0...v0.11.0
[0.10.0]: ../../compare/v0.9.0...v0.10.0
[0.9.0]: ../../compare/v0.8.0...v0.9.0
[0.8.0]: ../../compare/v0.7.0...v0.8.0
[0.7.0]: ../../compare/v0.6.0...v0.7.0
[0.6.0]: ../../compare/v0.5.0...v0.6.0
[0.5.0]: ../../compare/v0.4.2...v0.5.0
[0.4.2]: ../../compare/v0.4.1...v0.4.2
[0.4.1]: ../../compare/v0.4.0...v0.4.1
[0.4.0]: ../../compare/v0.3.0...v0.4.0
[0.3.0]: ../../compare/v0.2.0...v0.3.0
[0.2.0]: ../../compare/v0.1.0...v0.2.0
[0.1.0]: ../../releases/tag/v0.1.0
