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

**Short description** (114 of 132 characters):

> Turn your AI chat conversations into typeset PDF, Word, web page and Markdown documents, privately on your device.

**Category:** Productivity (Chrome: Workflow & planning tools)

**Description:**

Name chat sites once. Version 0.4.1 was rejected for keyword spam because the summary and this text each listed all six; keep the list on the website.

> Chat2PDF turns a whole AI conversation into a real document, not a screenshot.
>
> • PDF typeset by Typst: vector math, highlighted code, tables, images, citations, a bookmark for every message, page numbers, selectable text and clickable links. Five looks, from a journal paper to a terminal. Light or dark pages, A4, Letter or phone size. Accessible (PDF/UA-1 tagging).
> • Word (.docx) with native headings, tables and lists. LaTeX becomes real, editable Word equations.
> • A self-contained web page, Markdown (with images in a ZIP), JSON or plain text.
> • Works on ChatGPT and Claude, with experimental support for more AI chat sites (listed on the website). Long chats are never cut off: the extension reads the same data the chat page uses.
> • Reading comfort: presets for dyslexia, ADHD, low vision and visual stress, with a live preview. Choose the font (Lexend, Atkinson Hyperlegible, OpenDyslexic and more), size, spacing and page colour.
> • Press Alt+Shift+P to export the open chat with your last settings, without opening the popup.
> • Open the data export your chat service emails you: search your whole history, read any chat, and export what you want to keep.
> • Export several chats at once: search your history, tick up to 100 chats and get one ZIP with an index page.
> • Pick which messages to export, and whether to include your questions, reasoning, tool output and timestamps. Give each question its own page for study notes and handouts.
> • Copy a chat to paste it, formatted, into a document, a note or an email.
> • API keys, tokens and passwords pasted into a chat are hidden before the file is written.
>
> Private by design: everything happens on your device. No account, no analytics, no uploads, and no limit on how many chats you export. The only optional network request downloads a font file when a chat uses a script the bundled fonts don't cover (for example Tamil or Chinese), and you can turn it off.
>
> Before the first export, Chat2PDF tells you what it reads and asks for your agreement.
>
> Open source (MIT). An independent project, not affiliated with or endorsed by any AI company.

## Single purpose

> Export the user's own AI chat conversations, from the chat site open in the current tab or from the data export file that site gave them, to document files (PDF, Word, web page, Markdown, JSON or text) or to the clipboard.

## Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Saves the user's export settings (format, theme, reading-comfort choices) and caches downloaded font files. |
| `downloads` | Saves the exported file to the user's Downloads folder. |
| `offscreen` | Runs the Typst typesetter (WebAssembly) in an offscreen document, because the service worker cannot host it. |
| `scripting` | Adds the exporter to chat tabs that were already open before the extension was installed, so the user doesn't have to reload them, and registers it for the optional sites the user allows. |
| Host access: chatgpt.com, claude.ai | Reads the conversation open in the tab, through the same requests the chat page makes with the user's existing session, when the user presses Export. When the user chooses "Several chats", it also reads the list of their chats and the ones they tick. |
| Host access: *.oaiusercontent.com, images.openai.com | Downloads the images inside that conversation so they appear in the exported file. |
| Optional host access: gemini.google.com, perplexity.ai (and www.), grok.com, chat.deepseek.com, notebook.google.com (and notebooklm.google.com), and the image hosts *.googleusercontent.com and assets.grok.com | Not asked at install. Requested from the popup, with an "Allow on Gemini" (etc.) button, the first time the user tries to export from that site; used as above. |

**Remote code:** None. All code ships in the package. The WebAssembly typesetter is bundled. Font files downloaded on demand are data, not code.

## Privacy practices (Chrome "Data usage" form)

Chrome's [user data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) (questions 3 and 10) says that data an extension only processes on the user's device must be disclosed too, and that the product itself must explain and ask before handling it. The popup does that on first run (`src/consent.ts`), and the form has to match:

- **Tick:** *Authentication information* (requests use the session the browser has for the chat site; on ChatGPT and DeepSeek the page's session token, sent only back to that site), *Personal communications* (the chats) and *Website content* (the chats' text and images).
- **Leave unticked:** everything else.
- **Certifications:** tick all three. Data is not sold or transferred to third parties, not used for anything unrelated to the single purpose, and not used for creditworthiness or lending.
- **Privacy policy URL:** `https://keerthivasan-venkitajalam.github.io/chat2pdf/privacy.html` (the same text as `PRIVACY.md`).

Firefox is different: Mozilla's consent rules are about data that leaves the device. Nothing does, so the manifest declares `data_collection_permissions: { required: ['none'] }`.

## Test instructions for reviewers

1. Sign in to chatgpt.com (any free account) and open any conversation.
2. Click the Chat2PDF toolbar icon, press **Agree and continue** (first run only), choose PDF, press **Export PDF**.
3. A progress card appears on the page and the PDF is saved to Downloads.
4. Repeat with Word or Markdown, or try **Reading comfort → Dyslexia-friendly**.
5. No account needed: click the icon on any page, choose **Export your whole history**, and drop a ChatGPT or Claude data export there. The web version at https://keerthivasan-venkitajalam.github.io/chat2pdf/app/ is the same page with sample chats.

**Notes for Mozilla's reviewers:**

> Built with WXT and Vite from the attached sources; the commands are in README.md under "Build from source", and reproduce this package exactly. The linter's eval and innerHTML warnings are in unmodified third-party code (Mermaid's published files, and feature detection in bundled libraries). The extension's content security policy blocks string evaluation; `scripts/no-eval.mjs` replaces the places where typst.ts would need it. Nothing is loaded from the network except, optionally, Noto font files from cdn.jsdelivr.net, and the pictures a ChatGPT answer shows from images.openai.com (ChatGPT's own image host, fetched without cookies) so they appear in the export.

## Submitting

Do this once the repository is public and the site is live, since both stores open the privacy policy link.

1. **Make a release.** Push the tag `v` + the version in `package.json`. The release workflow builds, checks and attests the packages. Use those files, not a local build.
2. **Chrome Web Store:** register at [the developer dashboard](https://chrome.google.com/webstore/devconsole) (one-time fee; the account's email address cannot be changed later, and 2-step verification is needed). *Add new item*, upload the `chrome.zip`, then fill in Store listing, Privacy and Test instructions from this file.
3. **Firefox Add-ons:** [submit a new add-on](https://addons.mozilla.org/developers/addon/submit/), *On this site*, upload the `firefox.zip`, answer **Yes** to the source code question and upload the `sources.zip`. Paste the reviewer notes above.
4. **Microsoft Edge Add-ons:** register at [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/) (free) and upload the same `chrome.zip`. Partner Center takes PNG images only: convert the screenshots and tiles (`magick in.jpg out.png`). Fill Properties, Privacy (the same answers as Chrome, plus *No remote code*), the English store listing and Availability, then *Publish* with the reviewer notes above in *Notes for certification*.
5. When a store approves the listing, set `live: true` for it in `STORES` in `scripts/build-site.mjs` and update its README badge; the button appears on the website. Store pages: [Chrome](https://chromewebstore.google.com/detail/plifcjbfllcnlioifgfieofdehgeeoca), [Firefox](https://addons.mozilla.org/firefox/addon/chat2pdf-export/) (slug `chat2pdf-export`), [Edge](https://microsoftedge.microsoft.com/addons/detail/fhmeflboljcgmljmbmdnpnjdfbgleeka) (Store ID `0RDCKG3NPFNK`).
6. **Updates:** Chrome and Edge take the new `chrome.zip` under *Package*; Firefox takes the `firefox.zip` and the `sources.zip` under *Upload a new version*, with release notes from the changelog.
