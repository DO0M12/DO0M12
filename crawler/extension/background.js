// Context menu + keyboard shortcut: open the run page for the current tab.
function openRun(params) {
  // Crawling a tab: keep the user on that tab so they can watch the spider.
  chrome.tabs.create({ url: chrome.runtime.getURL("run.html?" + new URLSearchParams(params)), active: !params.tabId });
}

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.create({ id: "crawl-page", title: "Crawl this page to Google Docs", contexts: ["page", "frame"] });
  chrome.contextMenus.create({ id: "crawl-selection", title: "Crawl selected text to Google Docs", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "crawl-link", title: "Crawl linked page or PDF to Google Docs", contexts: ["link"] });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "crawl-page") openRun({ tabId: tab.id });
  if (info.menuItemId === "crawl-selection") openRun({ tabId: tab.id, selection: "1" });
  if (info.menuItemId === "crawl-link") openRun({ url: info.linkUrl });
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "crawl-page") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) openRun({ tabId: tab.id });
});
