// Crawler spider: a dark-blue spider that walks over the page while Claude
// reads it, boxing numbers and spinning a web between them. Injected into the
// page by run.js (and also used on run.html for files and PDFs).
// API: window.__crawlerSpider.start() / .status(text) / .done({facts, docUrl, title}) / .fail(msg) / .stop()
(() => {
  if (window.__crawlerSpider) return;

  const NAVY = "#0b1d5c";
  const BLUE = "#1f45b5";
  const BOX_COLORS = ["#e0245e", "#18b8d9", "#2f5bea"];
  const SCALE = 1.5;

  let canvas, ctx, dpr = 1, raf = 0, running = false;
  let ui, statusEl, actionEl;
  let lastTime = 0;

  // Spider state (viewport coordinates: it lives on the glass).
  const body = { x: 0, y: 0, a: 0, speed: 0 };
  let legs = [];
  let target = null;          // { x, y (document coords), rect, label?, color }
  let pauseUntil = 0;
  let visited = [];           // { x, y (document coords) } trail
  let boxes = [];             // { x, y, w, h (document coords), color, label?, born }
  let hits = 0;               // targets reached on this screen
  let queue = null;           // key-fact tour targets
  let tourResolve = null;
  let mode = "explore";       // explore | tour | idle
  const seen = new Set();

  // ---------- leg rig ----------
  function makeLegs() {
    legs = [];
    const spec = [ // [hip angle (rad, body frame), rest foot angle, rest reach]
      [0.45, 0.7, 36], [0.85, 1.2, 38], [1.6, 1.95, 36], [2.15, 2.5, 40],
    ];
    for (const side of [1, -1]) {
      spec.forEach(([ha, fa, reach], i) => {
        legs.push({
          hipA: ha * side, footA: fa * side, reach: reach * SCALE,
          group: (i + (side > 0 ? 0 : 1)) % 2,
          foot: null, from: null, to: null, t: 1,
        });
      });
    }
  }
  const rot = (x, y, a) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });
  function hipPos(leg) {
    const p = rot(Math.cos(leg.hipA) * 7 * SCALE, Math.sin(leg.hipA) * 5 * SCALE, body.a);
    return { x: body.x + p.x, y: body.y + p.y };
  }
  function restFoot(leg, lead = 0) {
    const p = rot(Math.cos(leg.footA) * leg.reach, Math.sin(leg.footA) * leg.reach, body.a);
    return { x: body.x + p.x + Math.cos(body.a) * lead, y: body.y + p.y + Math.sin(body.a) * lead };
  }
  function updateLegs(dt) {
    for (const leg of legs) if (!leg.foot) leg.foot = restFoot(leg);
    // Alternating tetrapod gait: only one group steps at a time.
    const stepping = legs.some((l) => l.t < 1);
    const groupBusy = [0, 1].map((g) => legs.some((l) => l.group === g && l.t < 1));
    for (const leg of legs) {
      if (leg.t < 1) {
        leg.t = Math.min(1, leg.t + dt / 0.11);
        const e = leg.t < 0.5 ? 2 * leg.t * leg.t : 1 - Math.pow(-2 * leg.t + 2, 2) / 2;
        leg.foot = { x: leg.from.x + (leg.to.x - leg.from.x) * e, y: leg.from.y + (leg.to.y - leg.from.y) * e };
        leg.lift = Math.sin(leg.t * Math.PI);
        continue;
      }
      leg.lift = 0;
      const rest = restFoot(leg);
      const d = Math.hypot(leg.foot.x - rest.x, leg.foot.y - rest.y);
      if (d > 16 * SCALE && !groupBusy[1 - leg.group] && (!stepping || groupBusy[leg.group])) {
        leg.from = leg.foot;
        leg.to = restFoot(leg, Math.min(14, body.speed * 0.12) * SCALE);
        leg.t = 0;
        groupBusy[leg.group] = true;
      }
    }
  }
  function knee(h, f, l1, l2, bend) {
    const dx = f.x - h.x, dy = f.y - h.y;
    const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.01);
    const a = Math.atan2(dy, dx);
    const c = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    return { x: h.x + Math.cos(a + c * bend) * l1, y: h.y + Math.sin(a + c * bend) * l1 };
  }

  // ---------- drawing ----------
  function drawSpider() {
    ctx.save();
    // shadow
    ctx.fillStyle = "rgba(0,0,30,0.18)";
    ctx.beginPath();
    ctx.ellipse(body.x + 4, body.y + 6, 16 * SCALE, 11 * SCALE, body.a, 0, Math.PI * 2);
    ctx.fill();

    for (const leg of legs) {
      const h = hipPos(leg);
      const f = leg.foot;
      const side = Math.sign(leg.hipA) || 1;
      const len = leg.reach * 0.6;
      const k = knee(h, f, len, len, -side);
      const lift = (leg.lift || 0) * 5;
      ctx.strokeStyle = NAVY;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 3.2 * SCALE;
      ctx.beginPath();
      ctx.moveTo(h.x, h.y);
      ctx.lineTo(k.x, k.y - lift);
      ctx.stroke();
      ctx.lineWidth = 2.2 * SCALE;
      ctx.beginPath();
      ctx.moveTo(k.x, k.y - lift);
      ctx.lineTo(f.x, f.y - lift * 0.4);
      ctx.stroke();
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.arc(k.x, k.y - lift, 1.8 * SCALE, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.translate(body.x, body.y);
    ctx.rotate(body.a);
    // abdomen
    let g = ctx.createRadialGradient(-14 * SCALE, -3 * SCALE, 1, -12 * SCALE, 0, 14 * SCALE);
    g.addColorStop(0, "#3a63d8");
    g.addColorStop(0.45, BLUE);
    g.addColorStop(1, NAVY);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(-13 * SCALE, 0, 13 * SCALE, 10 * SCALE, 0, 0, Math.PI * 2);
    ctx.fill();
    // markings
    ctx.strokeStyle = "rgba(120,170,255,0.55)";
    ctx.lineWidth = 1.2 * SCALE;
    ctx.beginPath();
    ctx.moveTo(-6 * SCALE, 0);
    ctx.lineTo(-20 * SCALE, 0);
    ctx.moveTo(-10 * SCALE, -4 * SCALE);
    ctx.lineTo(-15 * SCALE, 0);
    ctx.lineTo(-10 * SCALE, 4 * SCALE);
    ctx.stroke();
    // cephalothorax
    g = ctx.createRadialGradient(4 * SCALE, -2 * SCALE, 1, 3 * SCALE, 0, 9 * SCALE);
    g.addColorStop(0, "#4570e6");
    g.addColorStop(1, NAVY);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(3 * SCALE, 0, 8.5 * SCALE, 7 * SCALE, 0, 0, Math.PI * 2);
    ctx.fill();
    // fangs + eyes
    ctx.fillStyle = NAVY;
    ctx.beginPath();
    ctx.ellipse(11.5 * SCALE, -2 * SCALE, 2.2 * SCALE, 1.2 * SCALE, 0.3, 0, Math.PI * 2);
    ctx.ellipse(11.5 * SCALE, 2 * SCALE, 2.2 * SCALE, 1.2 * SCALE, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#9fd8ff";
    for (const [ex, ey, r] of [[8, -2.4, 1.3], [8, 2.4, 1.3], [6, -4.2, 0.9], [6, 4.2, 0.9]]) {
      ctx.beginPath();
      ctx.arc(ex * SCALE, ey * SCALE, r * SCALE, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWebAndBoxes(now) {
    const sx = window.scrollX, sy = window.scrollY;
    // Web trail between visited points.
    ctx.lineWidth = 1.6;
    for (let i = 1; i < visited.length; i++) {
      const a = visited[i - 1], b = visited[i];
      ctx.strokeStyle = `rgba(224,36,94,${0.25 + 0.6 * (i / visited.length)})`;
      ctx.beginPath();
      ctx.moveTo(a.x - sx, a.y - sy);
      ctx.lineTo(b.x - sx, b.y - sy);
      ctx.stroke();
    }
    // Drag line from the last point to the spider.
    if (visited.length) {
      const l = visited[visited.length - 1];
      ctx.strokeStyle = "rgba(224,36,94,0.85)";
      ctx.beginPath();
      ctx.moveTo(l.x - sx, l.y - sy);
      ctx.lineTo(body.x, body.y);
      ctx.stroke();
    }
    for (const v of visited) {
      ctx.fillStyle = "#18b8d9";
      ctx.beginPath();
      ctx.arc(v.x - sx, v.y - sy, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Highlight boxes.
    for (const b of boxes) {
      const age = Math.min(1, (now - b.born) / 250);
      const x = b.x - sx - 3, y = b.y - sy - 2, w = b.w + 6, h = b.h + 4;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = age;
      ctx.lineWidth = b.label ? 2.5 : 2;
      roundRect(x, y, w, h, 4);
      ctx.stroke();
      if (b.label) {
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.12 * age;
        roundRect(x, y, w, h, 4);
        ctx.fill();
        ctx.globalAlpha = age;
        ctx.font = "600 12px system-ui, sans-serif";
        const tw = ctx.measureText(b.label).width + 12;
        ctx.fillStyle = NAVY;
        roundRect(x, y - 21, tw, 18, 9);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(b.label, x + 6, y - 8);
      }
      ctx.globalAlpha = 1;
    }
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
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
  function inView(rect, margin = 40) {
    return rect.bottom > margin && rect.top < innerHeight - margin && rect.right > margin && rect.left < innerWidth - margin;
  }
  function candidates() {
    const out = [];
    const re = /\$?\(?\d[\d,]*(?:\.\d+)?%?\)?|\b[A-Z][a-zA-Z]{5,}\b/g;
    for (const node of textNodes()) {
      const pr = node.parentElement.getBoundingClientRect();
      if (!inView(pr, 0)) continue;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(node.nodeValue)) && out.length < 400) {
        const rect = rectOf(node, m.index, m.index + m[0].length);
        if (!rect || !inView(rect)) continue;
        const key = Math.round(rect.left + scrollX) + ":" + Math.round(rect.top + scrollY);
        if (seen.has(key)) continue;
        out.push({ rect, key, isNum: /\d/.test(m[0]) });
      }
    }
    return out;
  }
  function pickTarget() {
    const list = candidates();
    if (!list.length) return null;
    const scored = list.map((c) => {
      const cx = c.rect.left + c.rect.width / 2, cy = c.rect.top + c.rect.height / 2;
      const d = Math.hypot(cx - body.x, cy - body.y);
      const fwd = cy - body.y > -60 ? 1 : 0.5; // prefer moving down the page
      return { c, s: (c.isNum ? 3 : 1) * fwd * (0.6 + Math.random()) / (60 + d) };
    }).sort((a, b) => b.s - a.s);
    return toTarget(scored[0].c.rect, scored[0].c.key);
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

  function findOnPage(fact) {
    const raw = String(fact.value || "");
    const tokens = (raw.match(/\d[\d,]*(?:\.\d+)?/g) || []).sort((a, b) => b.length - a.length);
    if (!tokens.length && raw.length >= 4) tokens.push(raw);
    for (const tok of tokens) {
      for (const node of textNodes()) {
        const i = node.nodeValue.indexOf(tok);
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + tok.length);
        const rect = r.getClientRects()[0];
        if (rect && rect.width > 1) return toTarget(rect, "fact:" + fact.label, fact.label);
      }
    }
    return null;
  }

  // ---------- movement ----------
  function wander() {
    const m = 80;
    const x = m + Math.random() * (innerWidth - 2 * m), y = m + Math.random() * (innerHeight - 2 * m);
    return { x: x + scrollX, y: y + scrollY, rect: null, color: BLUE };
  }
  function nextTarget(now) {
    if (mode === "tour") {
      const t = queue.shift();
      if (!t) {
        mode = "idle";
        target = wander();
        tourResolve?.();
        tourResolve = null;
        return;
      }
      const vy = t.y - scrollY;
      if (vy < 120 || vy > innerHeight - 120) window.scrollTo({ top: t.y - innerHeight / 2, behavior: "smooth" });
      target = t;
      return;
    }
    if (mode === "idle") {
      target = wander();
      return;
    }
    const canScroll = scrollY + innerHeight < document.documentElement.scrollHeight - 20;
    if (hits >= 7 && canScroll) {
      hits = 0;
      window.scrollBy({ top: innerHeight * 0.55, behavior: "smooth" });
      pauseUntil = now + 900;
      target = null;
      return;
    }
    target = pickTarget();
    if (!target) {
      if (canScroll) hits = 99; // nothing left on screen: scroll on next frame
      else target = wander();
    }
  }

  function step(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    if (!target && now > pauseUntil) nextTarget(now);
    if (target && now > pauseUntil) {
      const tx = target.x - scrollX, ty = target.y - scrollY;
      const dx = tx - body.x, dy = ty - body.y;
      const d = Math.hypot(dx, dy);
      if (d < 5) {
        body.speed = 0;
        if (target.rect) {
          seen.add(target.key);
          boxes.push({ ...target.rect, color: target.color, label: target.label, born: now });
          if (boxes.length > 60) boxes.shift();
          visited.push({ x: target.x, y: target.y });
          if (visited.length > 40) visited.shift();
          hits++;
        }
        pauseUntil = now + (target.label ? 900 : 120 + Math.random() * 280);
        target = null;
      } else {
        const want = Math.atan2(dy, dx);
        let da = want - body.a;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        body.a += Math.max(-1, Math.min(1, da)) * dt * 7;
        const maxSpeed = mode === "tour" ? 380 : 280;
        body.speed += (Math.min(maxSpeed, d * 3) * Math.max(0.2, Math.cos(da)) - body.speed) * Math.min(1, dt * 6);
        body.x += Math.cos(body.a) * body.speed * dt;
        body.y += Math.sin(body.a) * body.speed * dt;
      }
    } else {
      body.speed *= 0.8;
    }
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
        a,button.go{color:#fff;background:#2f5bea;border:0;border-radius:8px;padding:6px 10px;font:600 12px system-ui;
           text-decoration:none;cursor:pointer;white-space:nowrap}
        button.x{background:transparent;border:0;color:#9fb4ff;font-size:16px;cursor:pointer;padding:0 2px}
      </style>
      <div class="b"><div><div class="t">Crawler</div><div class="s" id="s">Crawling…</div></div>
      <span id="a"></span><button class="x" id="x" title="Hide">×</button></div>`;
    statusEl = root.getElementById("s");
    actionEl = root.getElementById("a");
    root.getElementById("x").onclick = () => api.stop();
    document.documentElement.appendChild(ui);
  }

  const api = {
    start() {
      if (running) return;
      if (!canvas) mount();
      makeLegs();
      body.x = innerWidth * 0.5;
      body.y = Math.min(innerHeight - 80, innerHeight * 0.25);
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
      queue = facts.map(findOnPage).filter(Boolean).slice(0, 10);
      if (!queue.length) {
        mode = "idle";
        api.status(title ? `Saved “${title}”` : "Saved to Google Docs");
        return Promise.resolve(0);
      }
      mode = "tour";
      target = null;
      pauseUntil = 0;
      return new Promise((resolve) => {
        const finish = () => {
          api.status(title ? `Saved “${title}”` : "Saved to Google Docs");
          resolve(queue.length);
        };
        tourResolve = finish;
        setTimeout(() => { if (tourResolve) { tourResolve = null; finish(); } }, 15000);
      });
    },
    fail(msg) {
      mode = "idle";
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
