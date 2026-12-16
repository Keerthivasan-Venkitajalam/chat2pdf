# Roadmap

What comes next, in order, and why. Based on a December 2026 review of the chat-export market: store listings, user complaints on Reddit, and competitors' pricing and privacy pages.

## Where Chat2PDF stands

The two largest exporters (about 200,000 users each on the Chrome Web Store) limit free PDFs to three a day, render PDFs on their own servers, and some require an account. Smaller tools print the page (and lose the start of long chats) or need extra permissions. Among the exporters reviewed, Chat2PDF is the only one that is unlimited, free, local and typeset, and the only one with reading-comfort presets and tagged, accessible PDFs. The plan keeps those promises and builds on them:

- **No server, ever.** No share links hosted by us, no sync through our servers, no analytics in the extension.
- **The core stays free and MIT.** Anything paid would be new, separate and optional; nothing that is free today becomes paid.

## Done in 0.6.0

- Copy to clipboard for Docs, Notion, Word and email.
- Hide passwords and API keys (on by default).
- Answers only; a new page for each question.
- A one-time, dismissible rating note after a few exports.
- Tags in Markdown front matter for Obsidian.

## Next

| # | What | Who it is for | Size |
|---|---|---|---|
| 1 | **NotebookLM** (now "Gemini Notebook"): chats and notes, with citations as footnotes. It has no PDF download, and a single-purpose exporter for it claims 40,000 installs. Needs a signed-in session to study the page data. | Students, researchers | M |
| 2 | **"Cite this chat"**: an APA, MLA, Chicago or BibTeX reference for the conversation, at the end of the document and as a copy button. | Students | S |
| 3 | **Completeness line**: "All 24 messages" on the cover, and a clear warning when an experimental site could not confirm the whole history. Silent truncation is the most common complaint about other tools. | Everyone | S |
| 4 | **Optional permissions** for the experimental sites (Gemini, Perplexity, Grok, DeepSeek), asked the first time they are used, so the install prompt only names ChatGPT and Claude. | Everyone; store review | M |
| 5 | **Obsidian vault export**: a folder of notes with front matter, assets and wiki links, for the several-chats ZIP. | Developers, researchers | M |
| 6 | **Translations, first wave**: Spanish, Simplified and Traditional Chinese, Japanese, Korean, German, French, Brazilian Portuguese, for the popup and the store listings. | Growth outside English | M |
| 7 | **Continue elsewhere**: a compact Markdown "context pack" to paste into another assistant when one hits its limit. | Developers, students | M |
| 8 | **ChatGPT Projects and Claude Projects** chats, and the newest Claude Code sessions. | Teams | M |
| 9 | **Themes**: Academic, Editorial and Terminal looks for the PDF. | Writers, teachers | M |
| 10 | **Firefox for Android** support and a phone-friendly page size. | Mobile | M |
| 11 | **Microsoft Copilot**, then other sites people ask for in issues. | Multi-assistant users | M |

## Growth, without tracking

- **Store pages.** Keep names and descriptions within the Chrome Web Store keyword rules (no lists of sites; no word more than about five times). Translate the listings with the first wave of languages.
- **Trust.** Verify a custom domain as the publisher website, keep the "does not collect data" disclosures, and keep the attested, reproducible release builds. Apply for Firefox's Recommended Extensions once the listing is public. (Chrome closed Featured-badge self-nominations in August 2026.)
- **Search.** Turn the website's web version into pages people search for: reading a ChatGPT or Claude data export, NotebookLM to PDF, and accessible PDFs for dyslexia.
- **Communities.** Post problem-first write-ups, not bare links: why printing a long chat silently loses its beginning (r/ChatGPT, r/OpenAI), exporting NotebookLM with math intact (r/notebooklm), and a local-first architecture post for developers (r/SideProject, Dev.to). Tag the repository with `chatgpt-export`.
- **Measuring.** Store dashboards, GitHub issues and the website's own traffic. Nothing is measured inside the extension.

## Money, later

GitHub Sponsors now. A paid add-on only after 5,000 to 10,000 users, and only if people ask for things like organisation letterheads, scheduled backups or Notion and Google Drive connectors. It would be a one-time purchase sold through a merchant of record, with a licence key checked offline. No subscriptions for a local tool.
