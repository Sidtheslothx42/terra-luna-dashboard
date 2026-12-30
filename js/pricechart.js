// Zoomable, pannable LUNA price chart (canvas). Times on the axis are UTC.
// Wheel or pinch to zoom, drag to pan, double-click or Reset to fit. Range buttons: 24h, 7d, 30d, 90d.
(function (root) {
  "use strict";
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (n) => String(n).padStart(2, "0");
  const RANGES = { "24h": 86400e3, "7d": 7 * 86400e3, "30d": 30 * 86400e3, "90d": 90 * 86400e3 };

  function create(container, points, opts) {
    opts = opts || {};
    // points: [[ms, price, volume]]
    const pts = points.filter((p) => p[1] > 0).sort((a, b) => a[0] - b[0]);
    container.innerHTML = '<div class="pc-tools"><div class="seg" role="group" aria-label="Range">' +
      Object.keys(RANGES).map((k) => '<button type="button" data-range="' + k + '">' + k + "</button>").join("") +
      '</div><button type="button" class="pc-btn" data-act="in" aria-label="Zoom in">+</button><button type="button" class="pc-btn" data-act="out" aria-label="Zoom out">−</button><button type="button" class="pc-btn" data-act="reset">Reset</button><span class="pc-hint muted small">Scroll or pinch to zoom · drag to pan · UTC</span></div>' +
      '<div class="pc-stage"><canvas class="pc-canvas"></canvas><div class="pc-tip" hidden></div></div>' +
      '<div class="pc-stats" id="pcStats"></div>';
    const canvas = container.querySelector("canvas");
    const stage = container.querySelector(".pc-stage");
    const tip = container.querySelector(".pc-tip");
    const ctx = canvas.getContext("2d");
    const tMin = pts.length ? pts[0][0] : Date.now() - 86400e3;
    const tMax = pts.length ? pts[pts.length - 1][0] : Date.now();
    let range = opts.range || "30d";
    let view = null; // {a, b} ms
    let hoverX = null;
    const pointers = new Map();
    let pinch = null;

    function setRange(k) {
      range = k;
      const span = RANGES[k] || (tMax - tMin);
      view = { a: Math.max(tMin, tMax - span), b: tMax };
      container.querySelectorAll("[data-range]").forEach((b) => b.classList.toggle("on", b.dataset.range === k));
      draw();
    }
    function clampView() {
      let span = view.b - view.a;
      const minSpan = 3600e3 * 3;
      if (span < minSpan) { const c = (view.a + view.b) / 2; view.a = c - minSpan / 2; view.b = c + minSpan / 2; span = minSpan; }
      const full = tMax - tMin;
      if (span > full) { view.a = tMin; view.b = tMax; return; }
      if (view.a < tMin) { view.a = tMin; view.b = tMin + span; }
      if (view.b > tMax) { view.b = tMax; view.a = tMax - span; }
    }
    function zoomAt(factor, cx) {
      const rect = canvas.getBoundingClientRect();
      const frac = cx == null ? 0.5 : Math.max(0, Math.min(1, cx / rect.width));
      const t = view.a + frac * (view.b - view.a);
      view = { a: t - (t - view.a) * factor, b: t + (view.b - t) * factor };
      range = null;
      container.querySelectorAll("[data-range]").forEach((b) => b.classList.remove("on"));
      clampView();
      draw();
    }

    function visible() { return pts.filter((p) => p[0] >= view.a && p[0] <= view.b); }

    function draw() {
      const dpr = root.devicePixelRatio || 1;
      const W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const padL = 8, padR = 58, padT = 12, padB = 26;
      const volH = Math.round(H * 0.18);
      const iw = W - padL - padR, ih = H - padT - padB - volH - 6;
      const vis = visible();
      if (!vis.length) { ctx.fillStyle = "#a3a8b3"; ctx.fillText("No price data", 20, 30); return; }
      let lo = Math.min(...vis.map((p) => p[1])), hi = Math.max(...vis.map((p) => p[1]));
      if (hi === lo) { hi *= 1.01; lo *= 0.99; }
      const m = (hi - lo) * 0.1; lo -= m; hi += m;
      const X = (t) => padL + ((t - view.a) / (view.b - view.a)) * iw;
      const Y = (v) => padT + ih - ((v - lo) / (hi - lo)) * ih;
      // grid + right price labels
      ctx.font = "11px Inter, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      for (let i = 0; i <= 4; i++) {
        const v = lo + ((hi - lo) * i) / 4, y = Y(v);
        ctx.strokeStyle = "rgba(255,255,255,0.06)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + iw, y); ctx.stroke();
        ctx.fillStyle = "#8f95a1"; ctx.textAlign = "left";
        ctx.fillText("$" + v.toFixed(v < 0.1 ? 4 : 3), padL + iw + 6, y);
      }
      // volume
      const vmax = Math.max(1, ...vis.map((p) => p[2] || 0));
      const vTop = padT + ih + 6, vBot = vTop + volH;
      const bw = Math.max(1, (iw / Math.max(1, vis.length)) * 0.7);
      ctx.fillStyle = "rgba(242,193,78,0.22)";
      for (const p of vis) { const h = ((p[2] || 0) / vmax) * volH; ctx.fillRect(X(p[0]) - bw / 2, vBot - h, bw, h); }
      // area + line
      const up = vis[vis.length - 1][1] >= vis[0][1];
      const col = up ? "#3ecf8e" : "#f0635f";
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ih);
      grad.addColorStop(0, up ? "rgba(62,207,142,0.28)" : "rgba(240,99,95,0.28)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.beginPath();
      vis.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.lineTo(X(vis[vis.length - 1][0]), padT + ih); ctx.lineTo(X(vis[0][0]), padT + ih); ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
      ctx.beginPath();
      vis.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.strokeStyle = col; ctx.lineWidth = 1.8; ctx.stroke();
      // last price marker
      const last = vis[vis.length - 1];
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(last[0]), Y(last[1]), 3, 0, Math.PI * 2); ctx.fill();
      // time axis (UTC)
      const span = view.b - view.a;
      const nt = Math.max(2, Math.min(7, Math.floor(iw / 95)));
      ctx.fillStyle = "#8f95a1"; ctx.textBaseline = "alphabetic";
      for (let i = 0; i <= nt; i++) {
        const t = view.a + (span * i) / nt, d = new Date(t);
        const lab = span <= 2 * 86400e3 ? pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) : span <= 10 * 86400e3 ? d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + pad(d.getUTCHours()) + "h" : d.getUTCDate() + " " + MON[d.getUTCMonth()];
        ctx.textAlign = i === 0 ? "left" : i === nt ? "right" : "center";
        ctx.fillText(lab, X(t), H - 8);
      }
      // hover crosshair
      if (hoverX != null) {
        const t = view.a + ((hoverX - padL) / iw) * (view.b - view.a);
        let best = vis[0];
        for (const p of vis) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
        const x = X(best[0]), y = Y(best[1]);
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, vBot); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
        const d = new Date(best[0]);
        tip.hidden = false;
        tip.innerHTML = "<b>$" + best[1].toFixed(5) + "</b><br>" + d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + d.getUTCFullYear() + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) + " UTC" + (best[2] ? "<br>Vol $" + Math.round(best[2]).toLocaleString("en-US") : "");
        const tw = tip.offsetWidth || 150;
        tip.style.left = Math.max(0, Math.min(W - tw, x + 12)) + "px";
        tip.style.top = Math.max(0, y - 50) + "px";
      } else tip.hidden = true;
      // stats for visible window
      const first = vis[0];
      const chg = (last[1] / first[1] - 1) * 100;
      const st = container.querySelector(".pc-stats");
      const fd = (ms) => { const d = new Date(ms); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()); };
      st.innerHTML = '<span><i class="muted">Window</i> ' + fd(first[0]) + " → " + fd(last[0]) + ' UTC</span>' +
        '<span><i class="muted">Change</i> <b class="' + (chg >= 0 ? "up" : "down") + '">' + (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%</b></span>" +
        '<span><i class="muted">High</i> $' + Math.max(...vis.map((p) => p[1])).toFixed(5) + "</span>" +
        '<span><i class="muted">Low</i> $' + Math.min(...vis.map((p) => p[1])).toFixed(5) + "</span>";
    }

    container.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", () => setRange(b.dataset.range)));
    container.querySelector('[data-act="in"]').addEventListener("click", () => zoomAt(0.6));
    container.querySelector('[data-act="out"]').addEventListener("click", () => zoomAt(1.6));
    container.querySelector('[data-act="reset"]').addEventListener("click", () => setRange(range || "30d"));
    canvas.addEventListener("dblclick", () => setRange("30d"));
    canvas.addEventListener("wheel", (e) => { e.preventDefault(); const r = canvas.getBoundingClientRect(); zoomAt(e.deltaY > 0 ? 1.15 : 0.87, e.clientX - r.left); }, { passive: false });
    canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, e.clientX); });
    canvas.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      if (pointers.has(e.pointerId)) {
        pointers.set(e.pointerId, e.clientX);
        if (pointers.size === 2) {
          const [x1, x2] = [...pointers.values()];
          const dist = Math.abs(x1 - x2);
          if (pinch) { const f = pinch.dist / Math.max(1, dist); zoomAt(f, (x1 + x2) / 2 - r.left); }
          pinch = { dist };
          return;
        }
        const dx = e.clientX - (canvas._lastX == null ? e.clientX : canvas._lastX);
        canvas._lastX = e.clientX;
        const dt = (-dx / r.width) * (view.b - view.a);
        view = { a: view.a + dt, b: view.b + dt };
        range = null;
        clampView();
      }
      hoverX = e.clientX - r.left;
      draw();
    });
    function up(e) { pointers.delete(e.pointerId); canvas._lastX = null; if (pointers.size < 2) pinch = null; }
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("pointerleave", () => { hoverX = null; draw(); });
    if (root.ResizeObserver) new ResizeObserver(() => draw()).observe(stage);
    setRange(range);
    return { draw, setRange };
  }
  root.LC_PRICE = { create };
})(typeof globalThis !== "undefined" ? globalThis : this);
