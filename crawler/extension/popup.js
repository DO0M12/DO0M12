const $ = (id) => document.getElementById(id);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) $("where").textContent = tab.title || tab.url;

  const cfg = await chrome.storage.local.get(["apiKey", "scriptUrl"]);
  if (!cfg.apiKey || !cfg.scriptUrl) {
    $("setup").innerHTML = 'Setup needed: <a href="#" id="opts">open settings</a>.';
    $("opts").onclick = () => chrome.runtime.openOptionsPage();
  } else {
    $("setup").innerHTML = '<a href="#" id="opts">Settings</a>';
    $("opts").onclick = () => chrome.runtime.openOptionsPage();
  }

  const open = (params) => {
    const focus = $("focus").value.trim();
    if (focus) params.focus = focus;
    // Crawling a tab: stay on it so the spider can be watched.
    chrome.tabs.create({ url: chrome.runtime.getURL("run.html?" + new URLSearchParams(params)), active: !params.tabId });
    window.close();
  };
  $("crawl").onclick = () => open({ tabId: tab.id });
  $("file").onclick = () => open({ mode: "file" });
})();
