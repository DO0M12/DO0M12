// Crawler spider: a small dark-blue body on very long, thin legs that crawls
// DOWN the page while Claude reads it, boxing numbers and trailing a red web.
// Injected into the page by run.js (also used on run.html for files and PDFs).
// API: window.__crawlerSpider.start() / .status(text) / .done({facts, docUrl, title}) / .fail(msg) / .stop()
(() => {
  if (window.__crawlerSpider) return;

  const NAVY = "#0b1d5c";
  const LEG = "#13277a";
  const JOINT = "#18b8d9";
  const WEB = "224,36,94";
  const BOX_COLORS = ["#e0245e", "#18b8d9", "#2f5bea"];
  const FOLLOW_LINE = 0.55;   // keep the spider at about this height on screen
  const CRAWL_SPEED = 150;    // px/s
  const TOUR_SPEED = 320;

  let canvas, ctx, dpr = 1, raf = 0, running = false;
  let ui, statusEl, actionEl;
  let lastTime = 0;

  // The spider lives in viewport coordinates; targets and boxes in document coordinates.
  const body = { x: 0, y: 0, a: Math.PI / 2, speed: 0 };
  let legs = [];
  let target = null;
  let pauseUntil = 0;
  let visited = [];
  let boxes = [];
  let queue = [];
  let tourResolve = null;
  let mode = "explore";       // explore | tour | idle
  const seen = new Set();

  // ---------- leg rig: 8 long, splayed legs ----------
  function makeLegs() {
    // [rest foot angle from heading (rad), reach px, knee bend]
    const spec = [[0.38, 250, 0.35], [1.0, 200, 0.45], [1.75, 190, 0.45], [2.55, 240, 0.3]];
    legs = [];
    for (const side of [1, -1]) {
      spec.forEach(([fa, reach, bend], i) => {
        legs.push({
          side, slot: i, bend,
          footA: fa * side + (Math.random() - 0.5) * 0.12,
          reach: reach * (0.92 + Math.random() * 0.16),
          group: (i + (side > 0 ? 0 : 1)) % 2,
          foot: null, from: null, to: null, t: 1, lift: 0,
        });
      });
    }
  }
  function hipPos(leg) {
    const along = [7, 3, -2, -7][leg.slot];
    const ca = Math.cos(body.a), sa = Math.sin(body.a);
    const oy = 4 * leg.side;
    return { x: body.x + along * ca - oy * sa, y: body.y + along * sa + oy * ca };
  }
  function restFoot(leg, lead = 0) {
    const a = body.a + leg.footA;
    return {
      x: body.x + Math.cos(a) * leg.reach + Math.cos(body.a) * lead,
      y: body.y + Math.sin(a) * leg.reach + Math.sin(body.a) * lead,
    };
  }
  function updateLegs(dt) {
    for (const leg of legs) if (!leg.foot) leg.foot = restFoot(leg);
    const busy = [0, 1].map((g) => legs.some((l) => l.group === g && l.t < 1));
    for (const leg of legs) {
      if (leg.t < 1) {
        leg.t = Math.min(1, leg.t + dt / 0.2);
        const e = leg.t < 0.5 ? 2 * leg.t * leg.t : 1 - Math.pow(-2 * leg.t + 2, 2) / 2;
        leg.foot = { x: leg.from.x + (leg.to.x - leg.from.x) * e, y: leg.from.y + (leg.to.y - leg.from.y) * e };
        leg.lift = Math.sin(leg.t * Math.PI);
        continue;
      }
      leg.lift = 0;
      const rest = restFoot(leg);
      const d = Math.hypot(leg.foot.x - rest.x, leg.foot.y - rest.y);
      if (d > leg.reach * 0.28 && !busy[1 - leg.group]) {
        leg.from = leg.foot;
        leg.to = restFoot(leg, Math.min(60, body.speed * 0.35));
        leg.t = 0;
        busy[leg.group] = true;
      }
    }
  }
  function knee(h, f, l1, l2, bend) {
    const dx = f.x - h.x, dy = f.y - h.y;
    const d = Math.max(1, Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01));
    const a = Math.atan2(dy, dx);
    const c = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    return { x: h.x + Math.cos(a + c * bend) * l1, y: h.y + Math.sin(a + c * bend) * l1 };
  }

  // ---------- drawing ----------
  function dot(p, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function drawSpider() {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const leg of legs) {
      const h = hipPos(leg);
      const lift = leg.lift * 10;
      const f = { x: leg.foot.x, y: leg.foot.y - lift * 0.3 };
      const seg = leg.reach * 0.53;
      const k0 = knee(h, f, seg, seg, -leg.side * leg.bend);
      const k = { x: k0.x, y: k0.y - lift };
      ctx.strokeStyle = LEG;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(h.x, h.y);
      ctx.lineTo(k.x, k.y);
      ctx.stroke();
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(k.x, k.y);
      ctx.lineTo(f.x, f.y);
      ctx.stroke();
      // cyan joint markers, like the reel
      dot({ x: (h.x + k.x) / 2, y: (h.y + k.y) / 2 }, 2.4, JOINT);
      dot(k, 3, JOINT);
      dot(f, 3.2, JOINT);
    }

    // small capsule body, long axis along the heading
    ctx.translate(body.x, body.y);
    ctx.rotate(body.a - Math.PI / 2);
    ctx.shadowColor = "rgba(0,0,40,0.45)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    const g = ctx.createLinearGradient(-8, 0, 8, 0);
    g.addColorStop(0, "#0a1850");
    g.addColorStop(0.45, "#2448b8");
    g.addColorStop(1, "#071240");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(-8, -20, 16, 40, 6);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#050c30";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "rgba(160,190,255,0.35)";
    ctx.beginPath();
    ctx.roundRect(-5, -14, 3, 24, 2);
    ctx.fill();
    // glowing red eye at the front (+y is the heading in this frame)
    ctx.shadowColor = "#ff2a55";
    ctx.shadowBlur = 10;
    dot({ x: 0, y: 12 }, 3.6, "#ff2a55");
    ctx.restore();
  }

  function drawWebAndBoxes(now) {
    const sx = window.scrollX, sy = window.scrollY;
    ctx.lineWidth = 1.6;
    for (let i = 1; i < visited.length; i++) {
      const a = visited[i - 1], b = visited[i];
      ctx.strokeStyle = `rgba(${WEB},${0.25 + 0.6 * (i / visited.length)})`;
      ctx.beginPath();
      ctx.moveTo(a.x - sx, a.y - sy);
      ctx.lineTo(b.x - sx, b.y - sy);
      ctx.stroke();
    }
    if (visited.length) {
      const l = visited[visited.length - 1];
      ctx.strokeStyle = `rgba(${WEB},0.85)`;
      ctx.beginPath();
      ctx.moveTo(l.x - sx, l.y - sy);
      ctx.lineTo(body.x - Math.cos(body.a) * 18, body.y - Math.sin(body.a) * 18);
      ctx.stroke();
    }
    for (const v of visited) dot({ x: v.x - sx, y: v.y - sy }, 2.6, JOINT);
    for (const b of boxes) {
      const age = Math.min(1, (now - b.born) / 250);
      const x = b.x - sx - 3, y = b.y - sy - 2, w = b.w + 6, h = b.h + 4;
      ctx.globalAlpha = age;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.label ? 2.5 : 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.stroke();
      if (b.label) {
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.12 * age;
        ctx.fill();
        ctx.globalAlpha = age;
        ctx.font = "600 12px system-ui, sans-serif";
        const tw = ctx.measureText(b.label).width + 12;
        ctx.fillStyle = NAVY;
        ctx.beginPath();
        ctx.roundRect(x, y - 21, tw, 18, 9);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(b.label, x + 6, y - 8);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---------- finding things to crawl to ----------
  function textNodes() {
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (p.closest("script,style,noscript,textarea,#__crawler_ui")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walker.nextNode() && out.length < 5000) out.push(walker.currentNode);
    return out;
  }
  function rectOf(node, start, end) {
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, end);
    const rect = r.getClientRects()[0];
    return rect && rect.width > 2 && rect.height > 4 ? rect : null;
  }
  // Only words BELOW the spider count, so it keeps moving down the page.
  function candidates() {
    const out = [];
    const re = /\$?\(?\d[\d,]*(?:\.\d+)?%?\)?|\b[A-Z][a-zA-Z]{5,}\b/g;
    const top = body.y + 8, bottom = innerHeight - 20;
    for (const node of textNodes()) {
      const pr = node.parentElement.getBoundingClientRect();
      if (pr.bottom < top || pr.top > bottom) continue;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(node.nodeValue)) && out.length < 400) {
        const rect = rectOf(node, m.index, m.index + m[0].length);
        if (!rect || rect.top + rect.height / 2 < top || rect.bottom > bottom || rect.left < 20 || rect.right > innerWidth - 20) continue;
        const key = Math.round(rect.left + scrollX) + ":" + Math.round(rect.top + scrollY);
        if (seen.has(key)) continue;
        out.push({ rect, key, isNum: /\d/.test(m[0]) });
      }
    }
    return out;
  }
  function toTarget(rect, key, label) {
    return {
      x: rect.left + scrollX + rect.width / 2,
      y: rect.top + scrollY + rect.height / 2,
      rect: { x: rect.left + scrollX, y: rect.top + scrollY, w: rect.width, h: rect.height },
      key, label,
      color: label ? "#e0245e" : BOX_COLORS[boxes.length % BOX_COLORS.length],
    };
  }
  function pickBelow() {
    const list = candidates();
    if (!list.length) return null;
    const best = list.map((c) => {
      const cx = c.rect.left + c.rect.width / 2, cy = c.rect.top + c.rect.height / 2;
      const down = cy - body.y;
      const side = Math.abs(cx - body.x);
      // Small steady steps down, a little sideways drift, numbers preferred.
      const score = (c.isNum ? 2.5 : 1) * (0.7 + Math.random() * 0.6) / (Math.abs(down - 70) + side * 0.6 + 20);
      return { c, score };
    }).sort((a, b) => b.score - a.score)[0].c;
    return toTarget(best.rect, best.key);
  }
  function findOnPage(fact) {
    const raw = String(fact.value || "");
    const tokens = (raw.match(/\d[\d,]*(?:\.\d+)?/g) || []).sort((a, b) => b.length - a.length);
    if (!tokens.length && raw.length >= 4) tokens.push(raw);
    for (const tok of tokens) {
      for (const node of textNodes()) {
        const i = node.nodeValue.indexOf(tok);
        if (i < 0) continue;
        const rect = rectOf(node, i, i + tok.length);
        if (rect) return toTarget(rect, "fact:" + fact.label, fact.label);
      }
    }
    return null;
  }

  // ---------- movement ----------
  const maxScroll = () => document.documentElement.scrollHeight - innerHeight;

  // Scroll the page under the spider as it walks down, carrying the spider and
  // its planted feet with the content so it stays on the same spot of the page.
  function shiftSpider(d) {
    body.y -= d;
    for (const leg of legs) {
      if (leg.foot) leg.foot.y -= d;
      if (leg.from) leg.from.y -= d;
      if (leg.to) leg.to.y -= d;
    }
  }
  function follow() {
    const line = innerHeight * FOLLOW_LINE;
    if (body.y <= line) return;
    const before = window.scrollY;
    window.scrollBy(0, body.y - line);
    const d = window.scrollY - before;
    if (d > 0) shiftSpider(d);
  }

  function nextTarget() {
    if (mode === "tour") {
      target = queue.shift() || null;
      if (!target) {
        mode = "idle";
        tourResolve?.();
        tourResolve = null;
      }
      return;
    }
    if (mode === "idle") return;
    target = pickBelow();
    if (!target) {
      // Nothing below on screen: keep walking straight down (the page follows).
      if (scrollY < maxScroll() - 2 || body.y < innerHeight - 120) {
        target = { x: body.x + scrollX, y: body.y + scrollY + 90, rect: null };
      } else {
        mode = "idle"; // reached the end of the page
      }
    }
  }

  function step(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    if (!target && now > pauseUntil) nextTarget();
    if (target && now > pauseUntil) {
      const tx = target.x - scrollX, ty = target.y - scrollY;
      const dx = tx - body.x, dy = ty - body.y;
      const d = Math.hypot(dx, dy);
      if (d < 6) {
        body.speed = 0;
        if (target.rect) {
          seen.add(target.key);
          boxes.push({ ...target.rect, color: target.color, label: target.label, born: now });
          if (boxes.length > 80) boxes.shift();
          visited.push({ x: target.x, y: target.y });
          if (visited.length > 40) visited.shift();
        }
        pauseUntil = now + (target.label ? 900 : 150 + Math.random() * 250);
        target = null;
      } else {
        const want = Math.atan2(dy, dx);
        let da = want - body.a;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        body.a += Math.max(-1, Math.min(1, da)) * dt * 5;
        const max = mode === "tour" ? TOUR_SPEED : CRAWL_SPEED;
        body.speed += (Math.min(max, d * 3) - body.speed) * Math.min(1, dt * 5);
        body.x += Math.cos(want) * body.speed * dt;
        body.y += Math.sin(want) * body.speed * dt;
      }
    } else {
      body.speed *= 0.8;
    }
    follow();
    updateLegs(dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    drawWebAndBoxes(now);
    drawSpider();
    if (running) raf = requestAnimationFrame(step);
  }

  // ---------- overlay + status bubble ----------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
  }
  function mount() {
    canvas = document.createElement("canvas");
    canvas.id = "__crawler_canvas";
    Object.assign(canvas.style, {
      position: "fixed", inset: "0", width: "100vw", height: "100vh",
      pointerEvents: "none", zIndex: "2147483646",
    });
    document.documentElement.appendChild(canvas);
    ctx = canvas.getContext("2d");
    resize();
    addEventListener("resize", resize);

    ui = document.createElement("div");
    ui.id = "__crawler_ui";
    Object.assign(ui.style, { position: "fixed", right: "18px", bottom: "18px", zIndex: "2147483647" });
    const root = ui.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        .b{font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;background:${NAVY};color:#fff;border-radius:12px;
           padding:10px 12px;box-shadow:0 6px 24px rgba(0,0,40,.35);display:flex;gap:10px;align-items:center;max-width:340px}
        .t{font-weight:700}
        .s{opacity:.85}
        a{color:#fff;background:#2f5bea;border-radius:8px;padding:6px 10px;font:600 12px system-ui;text-decoration:none;white-space:nowrap}
        button{background:transparent;border:0;color:#9fb4ff;font-size:16px;cursor:pointer;padding:0 2px}
      </style>
      <div class="b"><div><div class="t">Crawler</div><div class="s" id="s">Crawling…</div></div>
      <span id="a"></span><button id="x" title="Hide">×</button></div>`;
    statusEl = root.getElementById("s");
    actionEl = root.getElementById("a");
    root.getElementById("x").onclick = () => api.stop();
    document.documentElement.appendChild(ui);
  }

  const api = {
    start() {
      if (running) return;
      if (!canvas) mount();
      window.scrollTo(0, 0); // start at the top and crawl down from there
      makeLegs();
      body.x = Math.min(innerWidth - 220, Math.max(220, innerWidth * 0.4));
      body.y = 60;
      body.a = Math.PI / 2;
      running = true;
      lastTime = performance.now();
      raf = requestAnimationFrame(step);
    },
    status(text) {
      if (statusEl) statusEl.textContent = text;
    },
    done({ facts = [], docUrl, title } = {}) {
      api.status("Found it. Marking the key facts…");
      if (docUrl && actionEl) {
        const a = document.createElement("a");
        a.href = docUrl;
        a.target = "_blank";
        a.textContent = "Open doc";
        actionEl.replaceChildren(a);
      }
      const savedMsg = title ? `Saved “${title}”` : "Saved to Google Docs";
      // Visit the key facts top to bottom: jump back to the first one, then crawl down.
      queue = facts.map(findOnPage).filter(Boolean).sort((a, b) => a.y - b.y).slice(0, 10);
      if (!queue.length) {
        mode = "idle";
        target = null;
        api.status(savedMsg);
        return Promise.resolve(0);
      }
      window.scrollTo(0, Math.max(0, queue[0].y - 140));
      body.x = queue[0].x - scrollX;
      body.y = Math.max(40, queue[0].y - scrollY - 90);
      body.a = Math.PI / 2;
      for (const leg of legs) { leg.foot = null; leg.t = 1; }
      mode = "tour";
      target = null;
      pauseUntil = 0;
      return new Promise((resolve) => {
        const finish = () => { api.status(savedMsg); resolve(queue.length); };
        tourResolve = finish;
        setTimeout(() => { if (tourResolve) { tourResolve = null; finish(); } }, 15000);
      });
    },
    fail(msg) {
      mode = "idle";
      target = null;
      api.status(msg || "Something went wrong.");
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      canvas?.remove();
      ui?.remove();
      canvas = ui = null;
      delete window.__crawlerSpider;
    },
  };
  window.__crawlerSpider = api;
})();
