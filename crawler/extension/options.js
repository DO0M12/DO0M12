const FIELDS = ["apiKey", "scriptUrl", "token", "model", "effort"];
const DEFAULTS = { model: "claude-opus-5-5", effort: "medium", includeText: false };
const $ = (id) => document.getElementById(id);
const status = (msg, cls = "muted") => { $("status").className = cls; $("status").textContent = msg; };

(async () => {
  const cfg = { ...DEFAULTS, ...(await chrome.storage.local.get([...FIELDS, "includeText"])) };
  for (const f of FIELDS) if (cfg[f] != null) $(f).value = cfg[f];
  $("includeText").checked = !!cfg.includeText;
})();

$("save").onclick = async () => {
  const cfg = Object.fromEntries(FIELDS.map((f) => [f, $(f).value.trim()]));
  cfg.includeText = $("includeText").checked;
  await chrome.storage.local.set(cfg);
  status("Saved.", "ok");
};

$("test").onclick = async () => {
  const url = $("scriptUrl").value.trim();
  if (!url) return status("Add the web app URL first.", "error");
  status("Testing…");
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ action: "ping", token: $("token").value.trim() }),
    });
    const data = await res.json();
    data.ok ? status("Connected to Google. ✓", "ok") : status(data.error || "Failed.", "error");
  } catch (e) {
    status("Could not reach the web app: " + e.message, "error");
  }
};
