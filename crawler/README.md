# Crawler

Send any web page, PDF, Google Doc, Sheet or Slides deck, or a file from your computer through Claude. It reads the whole thing and saves a **titled Google Doc** in a `Crawler` folder in your Drive. The doc has:

- a one-line TL;DR and an executive summary
- the answer to your question, if you asked one (e.g. *"What were total sales last quarter?"*)
- key points
- a **key facts & figures table** with the page or section each one came from
- a section-by-section summary, notable quotes, the people and companies mentioned, and follow-up questions
- optionally, the full extracted text as an appendix

It works in Chrome, Edge, Brave, Arc and other Chromium browsers.

## How to use it

- **Toolbar button** → type an optional question → **Crawl this page**, or **Crawl a file…** to drop in a PDF, text, CSV, HTML or image file.
- **Right-click** a page → *Crawl this page*; select text → *Crawl selected text*; right-click a link → *Crawl linked page or PDF*.
- **Shortcut:** `Alt+Shift+C` crawls the current tab.

While Claude reads, a dark-blue long-legged spider crawls down the page (the page scrolls with it), boxing numbers and spinning a web between them. When the report is back it runs to each key fact on the page and labels it, then your Google Doc opens. (For PDFs and files, it crawls the progress tab instead.) Click the × on the Crawler bubble to hide it.

## One-time setup (about 10 minutes)

### 1. Google side (Apps Script)

1. Go to <https://script.google.com> → **New project**. Name it `Crawler`.
2. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs).
3. Gear icon (**Project Settings**) → **Script Properties** → **Add script property**:
   `CRAWLER_TOKEN` = any long random string (this is your shared secret; keep it private).
4. **Deploy → New deployment** → type **Web app** → *Execute as:* **Me**, *Who has access:* **Anyone** → **Deploy**. Approve the Google permissions it asks for (Docs and Drive).
5. Copy the **Web app URL** (ends in `/exec`).

"Anyone" only means the URL can be called without a Google login; every request is rejected unless it carries your `CRAWLER_TOKEN`.

### 2. Claude API key

Create a key at <https://console.anthropic.com> → **API keys**. Usage is billed to that Console account.

### 3. Install the extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. **Load unpacked** → choose the `crawler/extension` folder.
3. The settings page opens. Paste the **Claude API key**, the **Web app URL** and the **shared secret**, then **Save** and **Test Google connection**.
4. Optional: to crawl local `file://` pages, open the extension's **Details** and turn on **Allow access to file URLs**.

## Settings

| Setting | Options |
|---|---|
| Model | Claude Opus 5.5 (default, best quality), Sonnet 5.5 (faster, cheaper), Haiku 5.5 (fastest, cheapest) |
| Depth | Quick, Standard (default), Thorough |
| Full text appendix | Off by default |

## Limits

- PDFs up to 24 MB (about 600 pages). Split larger files.
- Text sources up to 2.5 million characters. For larger pages, select a part and use *Crawl selected text*.
- Word `.docx` files aren't read directly. Open them in Google Docs or save as PDF first.
- Pages behind a login work as long as you're logged in, because the extension reads the page you're looking at.

## Privacy

Your API key, web app URL and secret are stored only in this browser (`chrome.storage.local`). The page or file you crawl is sent to the Claude API, and the report goes to your own Apps Script, which writes to your own Drive.

## Developing

`extension/lib/claude.js` is a bundled build of `src/claude.js` with the Anthropic SDK. After editing `src/claude.js`:

```sh
cd crawler
npm install
npm run build
```

Then click the reload icon on the extension in `chrome://extensions`.
