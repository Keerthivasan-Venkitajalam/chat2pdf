# Chat2PDF privacy policy

*Last updated: 13 December 2026*

Chat2PDF turns your AI chats into files on your own computer. It has no server. Nothing you export, and nothing about you, is sent to the developer or to anyone else.

**What the extension reads, and why.** It asks for your agreement the first time you open it, and reads nothing before that. After that, only when you ask it to:

- **The chat you export:** its messages and images, from chatgpt.com, claude.ai, gemini.google.com, perplexity.ai, grok.com or chat.deepseek.com. This is needed to make the file.
- **The list of your chats** (titles and dates), on ChatGPT and Claude, when you choose *Several chats*. It then reads only the chats you tick. The list is gone when the popup closes.
- **Your existing sign-in on that site.** The requests above are made from the site's own page, with the session your browser already has. On ChatGPT and DeepSeek that includes the session token the page itself uses. It is sent only back to the same site, and never stored.
- **A data export file** (the ZIP that ChatGPT or Claude emails you), when you open one on the data export page. It stays in that page's memory and is gone when you close the page. Neither site is contacted.

**Where it happens.** Everything, from reading the chat to drawing diagrams and typesetting the PDF, happens inside the extension on your computer. The finished file is saved through your browser's downloads.

**What is stored.** Your export settings, the fact that you agreed, and a cache of downloaded font files, all in your browser. After an export the chat stays in that tab's memory for up to five minutes, so that choosing messages and exporting see the same chat. Chats are never written to storage.

**Other network requests.** One kind, and it is optional: when a chat uses a script the built-in fonts lack (for example Tamil or Chinese), the matching Noto font is downloaded from `cdn.jsdelivr.net`. That request contains only the font's name. You can turn it off in the popup.

**Sharing.** None. No analytics, advertising, accounts, sale or transfer of data. The use of information received from the browser adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

**The website and web version.** The web version runs the same code in your browser, and your file is not uploaded. The pages are hosted by GitHub Pages; like any web host, GitHub sees the address of visitors who load them (see [GitHub's privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)). The site sets no cookies. It keeps your export settings in your browser.

**Permissions.** `storage` (settings), `downloads` (saving the file), `offscreen` (Chrome and Edge: running the typesetter), `scripting` (adding the exporter to chat tabs opened before installation), and access to the six chat sites and their image hosts (reading the chat and its images).

**Removing everything.** Uninstalling the extension deletes everything it stored. For the web version, clear the site's data in your browser.

**Questions.** Open an issue at [github.com/Keerthivasan-Venkitajalam/chat2pdf](https://github.com/Keerthivasan-Venkitajalam/chat2pdf/issues). If this policy changes in a way that matters, the extension will ask for your agreement again.
