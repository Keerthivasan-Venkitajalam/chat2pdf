# Chat2PDF privacy policy

Chat2PDF does not collect, store or transmit your conversations or any personal data.

**What the extension reads.** When you press Export, it reads the conversation open in the current tab on chatgpt.com, claude.ai, gemini.google.com, perplexity.ai, grok.com or chat.deepseek.com, using your existing session on that site, plus any images in it.

When you choose *Several chats* (ChatGPT and Claude), it also asks the site for the list of your chats (titles and dates) to show in the popup, and then reads only the chats you tick. The list is kept in the popup's memory and is gone when the popup closes.

When you open a data export (the ZIP that ChatGPT or Claude emails you), the file is read on the extension's own page, on your computer. Its contents stay in that page's memory and are gone when you close the page. Neither site is contacted.

**Where processing happens.** All conversion to PDF, Word, web page, Markdown, JSON or text, including drawing Mermaid diagrams, happens inside the extension on your computer. The resulting file is saved through your browser's downloads.

**Network requests.** Apart from the requests to the chat site (and its image host) that load your own conversation, the extension makes one optional kind of request: when a chat contains a writing system the bundled fonts don't cover (for example Tamil or Chinese), it downloads the matching Noto font file from `cdn.jsdelivr.net`. That request contains only the font's name; no chat content. You can turn it off in the popup.

**Storage.** The extension stores your export settings and a cache of downloaded font files in the browser. Nothing else. After an export, or when you choose which messages to export, the conversation stays in that tab's memory for up to five minutes (so the message list and the export match); it is never written to storage and is gone when the tab closes.

**No tracking.** No analytics, advertising, accounts or third-party data sharing.

**Permissions.** `storage` (settings), `downloads` (saving the file), `offscreen` (Chrome/Edge: running the typesetter), `scripting` (adding the exporter to chat tabs opened before installation), and host access to the six supported chat sites and their image hosts (reading your conversation and its images).
