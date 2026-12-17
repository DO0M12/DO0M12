import { analyze } from "./lib/claude.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MAX_PDF_BYTES = 24 * 1024 * 1024; // ~32 MB request limit once base64-encoded
const MAX_TEXT_CHARS = 2_500_000;        // well inside the 1M-token context window

function step(name, state) {
  for (const li of document.querySelectorAll("#steps li")) {
    if (li.dataset.step === name) li.className = state;
  }
}
// ---- spider: crawls the source tab if it can, otherwise this page ----
let spiderTab = null;
async function showSelf() {
  const me = await chrome.tabs.getCurrent();
  if (me) await chrome.tabs.update(me.id, { active: true });
}
async function spiderCall(cmd, arg = null) {
  try {
    if (spiderTab != null) {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: spiderTab },
        func: (c, a) => window.__crawlerSpider?.[c]?.(a),
        args: [cmd, arg],
      });
      return r?.result;
    }
    return await window.__crawlerSpider?.[cmd]?.(arg);
  } catch {
    return undefined;
  }
}
async function startSpider(tabId) {
  if (tabId != null) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["spider.js"] });
      spiderTab = tabId;
      await spiderCall("start");
      return;
    } catch {
      spiderTab = null; // PDF viewer or a protected page: crawl here instead
    }
  }
  await showSelf();
  window.__crawlerSpider.start();
}

function fail(msg) {
  spiderCall("fail", msg);
  showSelf();
  for (const li of document.querySelectorAll("#steps li.active")) li.className = "";
  $("result").innerHTML = "";
  const p = document.createElement("p");
  p.className = "error";
  p.textContent = msg;
  $("result").append(p);
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,svg,nav,footer,header,aside").forEach((n) => n.remove());
  const main = doc.querySelector("article, main, [role=main]");
  const text = (main && main.textContent.trim().length > 500 ? main : doc.body)?.textContent || "";
  return { title: doc.title, text: text.replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim() };
}

// Google Docs/Sheets/Slides render to canvas; use their export endpoints instead.
function googleExportUrl(url) {
  const m = url.match(/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([\w-]+)/);
  if (!m) return null;
  const fmt = { document: "txt", spreadsheets: "csv", presentation: "txt" }[m[1]];
  return `https://docs.google.com/${m[1]}/d/${m[2]}/export?format=${fmt}`;
}

async function sourceFromBlob(blob, name, url) {
  const type = (blob.type || "").split(";")[0];
  const lower = (name || url || "").toLowerCase();
  if (type === "application/pdf" || lower.endsWith(".pdf")) {
    if (blob.size > MAX_PDF_BYTES) throw new Error(`This PDF is ${(blob.size / 1048576).toFixed(1)} MB; the limit is 24 MB. Split it and crawl each part.`);
    return { kind: "pdf", title: name, url, base64: toBase64(await blob.arrayBuffer()) };
  }
  if (type.startsWith("image/")) {
    return { kind: "image", title: name, url, mediaType: type, base64: toBase64(await blob.arrayBuffer()) };
  }
  const raw = await blob.text();
  if (type === "text/html" || /\.html?$/.test(lower)) {
    const { title, text } = htmlToText(raw);
    return { kind: "text", title: title || name, url, text };
  }
  return { kind: "text", title: name, url, text: raw };
}

async function sourceFromUrl(url) {
  const exportUrl = googleExportUrl(url);
  const res = await fetch(exportUrl || url, { credentials: "include" });
  if (!res.ok) throw new Error(`Could not download ${url} (HTTP ${res.status}).`);
  const blob = await res.blob();
  const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || url);
  const src = await sourceFromBlob(blob, name, url);
  return src;
}

// Runs inside the page.
function extractFromPage(selectionOnly) {
  const meta = (sel) => document.querySelector(sel)?.content || "";
  const selection = String(window.getSelection() || "").trim();
  let text;
  if (selectionOnly && selection) {
    text = selection;
  } else {
    const main = document.querySelector("article, main, [role=main]");
    text = (main && main.innerText.trim().length > 500 ? main : document.body)?.innerText || "";
  }
  const header = [
    meta('meta[property="og:site_name"]') && `Site: ${meta('meta[property="og:site_name"]')}`,
    meta('meta[name="author"]') && `Author: ${meta('meta[name="author"]')}`,
    meta('meta[property="article:published_time"]') && `Published: ${meta('meta[property="article:published_time"]')}`,
    meta('meta[name="description"]') && `Description: ${meta('meta[name="description"]')}`,
  ].filter(Boolean).join("\n");
  return {
    contentType: document.contentType,
    title: document.title,
    url: location.href,
    text: (header ? header + "\n\n" : "") + text,
  };
}

async function sourceFromTab(tabId, selectionOnly) {
  const tab = await chrome.tabs.get(tabId);
  $("source").textContent = tab.title || tab.url;
  if (googleExportUrl(tab.url)) {
    const src = await sourceFromUrl(tab.url);
    src.title = tab.title;
    return src;
  }
  let page;
  try {
    [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId }, func: extractFromPage, args: [selectionOnly] });
  } catch (e) {
    // Built-in viewers (PDF) and some pages block scripts; download the file directly.
    if (/^https?:|^file:/.test(tab.url)) return sourceFromUrl(tab.url);
    throw new Error("This page can't be read (browser pages and the Web Store are off limits).");
  }
  if (page.contentType === "application/pdf") return sourceFromUrl(tab.url);
  if (page.text.trim().length < 200 && /\.pdf($|\?)/i.test(tab.url)) return sourceFromUrl(tab.url);
  return { kind: "text", title: page.title, url: page.url, text: page.text };
}

function pickFile() {
  $("filePick").hidden = false;
  $("source").textContent = "Choose a file to crawl";
  return new Promise((resolve) => {
    const take = (file) => { if (file) { $("filePick").hidden = true; resolve(file); } };
    $("drop").onclick = () => $("fileInput").click();
    $("fileInput").onchange = (e) => take(e.target.files[0]);
    $("drop").ondragover = (e) => { e.preventDefault(); $("drop").classList.add("over"); };
    $("drop").ondragleave = () => $("drop").classList.remove("over");
    $("drop").ondrop = (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); };
  });
}

async function createDoc(cfg, payload) {
  const res = await fetch(cfg.scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "create", token: cfg.token, ...payload }),
  });
  let data;
  try { data = await res.json(); } catch { throw new Error(`Google Apps Script returned HTTP ${res.status}. Check the web app URL and that it is deployed for "Anyone".`); }
  if (!data.ok) throw new Error("Google Docs: " + (data.error || "unknown error"));
  return data;
}

(async () => {
  const cfg = {
    model: "claude-opus-5-5", effort: "medium", includeText: false,
    ...(await chrome.storage.local.get(["apiKey", "scriptUrl", "token", "model", "effort", "includeText"])),
  };
  if (!cfg.apiKey || !cfg.scriptUrl) {
    fail("Finish setup first: add your Claude API key and Apps Script URL in Settings.");
    const b = document.createElement("button");
    b.textContent = "Open settings";
    b.onclick = () => chrome.runtime.openOptionsPage();
    $("result").append(b);
    return;
  }

  let source;
  let focus = params.get("focus") || "";
  try {
    if (params.get("mode") === "file") {
      const file = await pickFile();
      focus = $("focus").value.trim() || focus;
      $("source").textContent = file.name;
      step("read", "active");
      await startSpider(null);
      source = await sourceFromBlob(file, file.name, "");
    } else if (params.get("url")) {
      $("source").textContent = params.get("url");
      step("read", "active");
      await startSpider(null);
      source = await sourceFromUrl(params.get("url"));
    } else {
      step("read", "active");
      await startSpider(Number(params.get("tabId")));
      spiderCall("status", "Reading the page…");
      source = await sourceFromTab(Number(params.get("tabId")), params.get("selection") === "1");
    }
    if (source.kind === "text") {
      if (source.text.trim().length < 50) throw new Error("Found almost no text on this page. If it's a PDF or image, try “Crawl a file…”.");
      if (source.text.length > MAX_TEXT_CHARS) throw new Error(`This source has ${source.text.length.toLocaleString()} characters, more than Claude can read at once (${MAX_TEXT_CHARS.toLocaleString()}). Select a part of it and use “Crawl selected text”.`);
    }
    step("read", "done");
  } catch (e) {
    return fail(e.message);
  }

  step("claude", "active");
  spiderCall("status", "Claude is reading…");
  let lastStatus = 0;
  let result;
  try {
    const label = document.querySelector('#steps li[data-step="claude"]');
    result = await analyze({
      apiKey: cfg.apiKey, model: cfg.model, effort: cfg.effort, source, focus,
      onProgress: (n) => {
        label.textContent = `Claude is analyzing it (${n.toLocaleString()} characters written)`;
        if (Date.now() - lastStatus > 700) {
          lastStatus = Date.now();
          spiderCall("status", `Claude is writing the report… ${n.toLocaleString()} characters`);
        }
      },
    });
    step("claude", "done");
  } catch (e) {
    return fail("Claude: " + (e.status === 401 ? "the API key was rejected. Check it in Settings." : e.message));
  }

  step("doc", "active");
  spiderCall("status", "Writing the Google Doc…");
  try {
    const doc = await createDoc(cfg, {
      report: result.report,
      focus,
      model: result.model,
      crawledAt: new Date().toISOString(),
      source: { title: source.title || "", url: source.url || "", kind: source.kind },
      fullText: cfg.includeText && source.kind === "text" ? source.text : "",
    });
    step("doc", "done");
    $("result").innerHTML = "";
    const a = document.createElement("a");
    a.href = doc.url;
    a.textContent = "Open “" + doc.title + "”";
    $("result").append("Saved. ", a);
    // Let the spider run to each key fact on the page, then open the doc.
    await spiderCall("done", { facts: result.report.key_facts || [], docUrl: doc.url, title: doc.title });
    await new Promise((r) => setTimeout(r, 1500));
    location.href = doc.url;
    showSelf();
  } catch (e) {
    fail(e.message);
  }
})();
