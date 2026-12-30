// SVG chart helpers for the LUNA dashboard. No dependencies.
(function (root) {
  "use strict";
  const F = root.TG_FMT;
  const esc = F.esc;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function niceStep(range, ticks) {
    const raw = range / ticks;
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    for (const k of [1, 2, 2.5, 5, 10]) if (k * p >= raw) return k * p;
    return 10 * p;
  }
  function dayLabel(ms) { const d = new Date(ms); return d.getUTCDate() + " " + MON[d.getUTCMonth()]; }
  function dayTimeLabel(ms) { const d = new Date(ms); return d.getUTCDate() + " " + MON[d.getUTCMonth()] + " " + String(d.getUTCHours()).padStart(2, "0") + ":00"; }

  function donut(parts, opts) {
    opts = opts || {};
    const size = opts.size || 190, sw = opts.stroke || 22, r = size / 2 - sw / 2 - 2, cx = size / 2, cy = size / 2;
    const total = parts.reduce((s, p) => s + p.value, 0);
    let a0 = -Math.PI / 2, paths = "";
    for (const p of parts) {
      if (!p.value || !total) continue;
      const frac = p.value / total;
      const a1 = a0 + frac * Math.PI * 2 - 0.012;
      const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(Math.max(a0, a1)), y1 = cy + r * Math.sin(Math.max(a0, a1));
      const large = frac > 0.5 ? 1 : 0;
      paths += '<path d="M' + x0.toFixed(2) + " " + y0.toFixed(2) + " A" + r + " " + r + " 0 " + large + " 1 " + x1.toFixed(2) + " " + y1.toFixed(2) + '" fill="none" stroke="' + p.color + '" stroke-width="' + sw + '"><title>' + esc(p.label) + ": " + esc(p.text || p.value) + "</title></path>";
      a0 = a0 + frac * Math.PI * 2;
    }
    return '<svg class="donut" viewBox="0 0 ' + size + " " + size + '" role="img" aria-label="' + esc(opts.aria || "Donut chart") + '">' + paths +
      '<text x="' + cx + '" y="' + (cy - 2) + '" text-anchor="middle" class="donut-centre">' + esc(opts.centre || "") + "</text>" +
      (opts.sub ? '<text x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle" class="donut-sub">' + esc(opts.sub) + "</text>" : "") + "</svg>";
  }

  // Horizontal bars. rows: [{label, value, text, color, tag, href, highlight}]
  function hbars(rows, opts) {
    opts = opts || {};
    const W = opts.width || 640, rh = opts.rowH || 24, labW = opts.labelW || 170, valW = opts.valW || 70;
    const H = rows.length * rh + 6;
    const max = opts.max || Math.max(1e-12, ...rows.map((r) => r.value));
    const iw = W - labW - valW;
    let s = "";
    rows.forEach((r, i) => {
      const y = 3 + i * rh;
      const w = Math.max(1, (r.value / max) * iw);
      s += '<g class="hbar' + (r.highlight ? " hl" : "") + '">';
      if (r.highlight) s += '<rect x="0" y="' + y + '" width="' + W + '" height="' + (rh - 2) + '" fill="rgba(193,18,31,0.10)" rx="3"/>';
      const lab = esc(r.label.length > (opts.maxChars || 24) ? r.label.slice(0, (opts.maxChars || 24) - 1) + "…" : r.label);
      s += '<text x="' + (labW - 8) + '" y="' + (y + rh / 2 + 3) + '" text-anchor="end" class="hbar-label">' + (r.rank != null ? '<tspan class="hbar-rank">' + r.rank + " </tspan>" : "") + lab + (r.tag ? '<tspan class="hbar-tag"> ' + esc(r.tag) + "</tspan>" : "") + "</text>";
      s += '<rect x="' + labW + '" y="' + (y + 4) + '" width="' + iw + '" height="' + (rh - 10) + '" fill="#1a1a1e" rx="2"/>';
      s += '<rect x="' + labW + '" y="' + (y + 4) + '" width="' + w.toFixed(1) + '" height="' + (rh - 10) + '" fill="' + (r.color || "#f2c14e") + '" rx="2"><title>' + esc(r.title || r.label + ": " + r.text) + "</title></rect>";
      s += '<text x="' + (W - 4) + '" y="' + (y + rh / 2 + 3) + '" text-anchor="end" class="hbar-val">' + esc(r.text) + "</text>";
      s += "</g>";
    });
    return '<svg class="chart hbars" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "Bar chart") + '">' + s + "</svg>";
  }

  // Vertical bars. rows: [{label, value, text, color}]
  function vbars(rows, opts) {
    opts = opts || {};
    const W = opts.width || 520, H = opts.height || 210;
    const padL = 36, padB = opts.rotate ? 58 : 30, padT = 14, padR = 6;
    const iw = W - padL - padR, ih = H - padT - padB;
    const max = Math.max(1, ...rows.map((r) => r.value));
    const step = niceStep(max, 4), top = Math.ceil(max / step) * step;
    let s = "";
    for (let v = 0; v <= top + 1e-9; v += step) {
      const y = padT + ih - (v / top) * ih;
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + (opts.yfmt ? opts.yfmt(v) : v) + "</text>";
    }
    const bw = iw / rows.length;
    rows.forEach((r, i) => {
      const h = (r.value / top) * ih;
      const x = padL + i * bw + bw * 0.18, w = bw * 0.64;
      const y = padT + ih - h;
      s += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + (r.color || "#f2c14e") + '" rx="2"><title>' + esc(r.title || r.label + ": " + r.value) + "</title></rect>";
      if (r.value) s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle" class="axis val">' + esc(r.text != null ? r.text : r.value) + "</text>";
      const lx = (x + w / 2).toFixed(1), ly = H - padB + 16;
      s += opts.rotate
        ? '<text x="' + lx + '" y="' + ly + '" text-anchor="end" class="axis" transform="rotate(-35 ' + lx + " " + ly + ')">' + esc(r.label) + "</text>"
        : '<text x="' + lx + '" y="' + ly + '" text-anchor="middle" class="axis">' + esc(r.label) + "</text>";
    });
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "Bar chart") + '">' + s + "</svg>";
  }

  // Cumulative voting power by validator rank. shares: array of fractions sorted desc.
  function cumulative(shares, opts) {
    opts = opts || {};
    const W = opts.width || 640, H = opts.height || 250;
    const padL = 42, padB = 30, padT = 12, padR = 12;
    const iw = W - padL - padR, ih = H - padT - padB;
    const n = shares.length;
    const X = (i) => padL + (i / Math.max(1, n)) * iw;
    const Y = (v) => padT + ih - v * ih;
    let s = "";
    for (let v = 0; v <= 1.0001; v += 0.25) {
      const y = Y(v);
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + Math.round(v * 100) + "%</text>";
    }
    let cum = 0, nak = null;
    const pts = [[X(0), Y(0)]];
    const bars = [];
    shares.forEach((sh, i) => {
      const before = cum;
      cum += sh;
      if (nak == null && cum > 1 / 3) nak = i + 1;
      pts.push([X(i + 1), Y(cum)]);
      bars.push({ i, before, cum, sh });
    });
    // shaded area under the curve up to the Nakamoto validator
    if (nak) {
      const seg = pts.slice(0, nak + 1);
      s += '<polygon fill="rgba(193,18,31,0.18)" points="' + X(0) + "," + Y(0) + " " + seg.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + " " + seg[seg.length - 1][0].toFixed(1) + "," + Y(0) + '"/>';
    }
    for (const b of bars) {
      const x = X(b.i) + 0.5, w = Math.max(1, X(b.i + 1) - X(b.i) - 1);
      s += '<rect x="' + x.toFixed(1) + '" y="' + Y(b.sh).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + (Y(0) - Y(b.sh)).toFixed(1) + '" fill="' + (b.i < (nak || 0) ? "rgba(242,193,78,0.55)" : "rgba(160,166,178,0.28)") + '"><title>#' + (b.i + 1) + " " + esc((opts.names && opts.names[b.i]) || "") + ": " + (b.sh * 100).toFixed(2) + "% · cumulative " + (b.cum * 100).toFixed(2) + "%</title></rect>";
    }
    s += '<polyline fill="none" stroke="#f2c14e" stroke-width="2" points="' + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ") + '"/>';
    for (const ref of [{ v: 1 / 3, label: "33.4% · halt threshold", color: "#e0242f" }, { v: 2 / 3, label: "66.7% · 2/3", color: "#f0a43e" }]) {
      const y = Y(ref.v);
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" stroke="' + ref.color + '" stroke-dasharray="5 4" opacity="0.9"/>';
      s += '<text x="' + (W - padR - 4) + '" y="' + (y - 5) + '" text-anchor="end" class="axis" fill="' + ref.color + '">' + ref.label + "</text>";
    }
    if (nak) {
      const x = X(nak);
      s += '<line x1="' + x + '" x2="' + x + '" y1="' + padT + '" y2="' + (padT + ih) + '" stroke="#fff" stroke-dasharray="3 3" opacity="0.7"/>';
      s += '<circle cx="' + x + '" cy="' + Y(pts[nak] ? shares.slice(0, nak).reduce((a, b) => a + b, 0) : 0) + '" r="4" fill="#fff"/>';
      s += '<text x="' + (x + 6) + '" y="' + (padT + 14) + '" class="axis" fill="#fff">Nakamoto ' + nak + "</text>";
    }
    const ticks = [1, Math.round(n / 4), Math.round(n / 2), Math.round((3 * n) / 4), n];
    for (const t of ticks) s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="middle" class="axis">' + t + "</text>";
    s += '<text x="' + (padL + iw / 2) + '" y="' + (H - 0) + '" text-anchor="middle" class="axis" opacity="0">validators</text>';
    return { svg: '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Cumulative voting power by validator rank">' + s + "</svg>", nakamoto: nak };
  }

  // Time series. series: [{key, label, color, axis: 'l'|'r', type: 'line'|'area', dash}]
  // points: [{t: ms, [key]: number|null, src}]
  function timeSeries(points, series, opts) {
    opts = opts || {};
    const W = opts.width || 640, H = opts.height || 240;
    const hasR = series.some((s) => s.axis === "r");
    const padL = 52, padR = hasR ? 50 : 12, padT = 12, padB = 28;
    const iw = W - padL - padR, ih = H - padT - padB;
    if (!points.length) return '<div class="empty small">No history yet.</div>';
    const xs = points.map((p) => p.t);
    let x0 = Math.min(...xs), x1 = Math.max(...xs);
    if (x0 === x1) { x0 -= 86400e3; x1 += 86400e3; }
    function range(axis) {
      let lo = Infinity, hi = -Infinity;
      for (const s of series) if ((s.axis || "l") === axis) for (const p of points) { const v = p[s.key]; if (v == null || !isFinite(v)) continue; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!isFinite(lo)) return null;
      if (opts.zeroBase && axis === "l") lo = 0;
      if (opts.pct && axis === "l") { lo = Math.max(0, lo - 0.02); hi = Math.min(1, hi + 0.02); }
      const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
      if (!(opts.zeroBase && axis === "l")) lo -= pad;
      hi += pad;
      return { lo, hi };
    }
    const rl = range("l"), rr = hasR ? range("r") : null;
    const X = (t) => padL + ((t - x0) / (x1 - x0)) * iw;
    const Y = (v, axis) => { const r = axis === "r" ? rr : rl; return padT + ih - ((v - r.lo) / (r.hi - r.lo)) * ih; };
    let s = "";
    const step = niceStep(rl.hi - rl.lo, 4);
    for (let v = Math.ceil(rl.lo / step) * step; v <= rl.hi + 1e-12; v += step) {
      const y = Y(v, "l");
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + esc(opts.lfmt ? opts.lfmt(v) : v.toFixed(2)) + "</text>";
    }
    if (rr) {
      const st2 = niceStep(rr.hi - rr.lo, 4);
      for (let v = Math.ceil(rr.lo / st2) * st2; v <= rr.hi + 1e-12; v += st2) {
        s += '<text x="' + (W - padR + 6) + '" y="' + (Y(v, "r") + 3) + '" class="axis">' + esc(opts.rfmt ? opts.rfmt(v) : v.toFixed(2)) + "</text>";
      }
    }
    for (const ref of opts.refs || []) {
      if (ref.value < rl.lo || ref.value > rl.hi) continue;
      const y = Y(ref.value, "l");
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" stroke="' + ref.color + '" stroke-dasharray="5 4"/>';
      s += '<text x="' + (W - padR - 4) + '" y="' + (y - 4) + '" text-anchor="end" class="axis" fill="' + ref.color + '">' + esc(ref.label) + "</text>";
    }
    for (const se of series) {
      const axis = se.axis || "l";
      const pts = points.filter((p) => p[se.key] != null && isFinite(p[se.key]));
      if (!pts.length) continue;
      const line = pts.map((p) => X(p.t).toFixed(1) + "," + Y(p[se.key], axis).toFixed(1)).join(" ");
      if (se.type === "area") {
        s += '<polygon fill="' + se.color + '" opacity="0.13" points="' + X(pts[0].t).toFixed(1) + "," + (padT + ih) + " " + line + " " + X(pts[pts.length - 1].t).toFixed(1) + "," + (padT + ih) + '"/>';
      }
      s += '<polyline fill="none" stroke="' + se.color + '" stroke-width="' + (se.width || 2) + '"' + (se.dash ? ' stroke-dasharray="' + se.dash + '"' : "") + ' points="' + line + '"/>';
    }
    // hover targets
    points.forEach((p, i) => {
      const prev = points[i - 1], next = points[i + 1];
      const xa = prev ? (X(prev.t) + X(p.t)) / 2 : padL, xb = next ? (X(next.t) + X(p.t)) / 2 : W - padR;
      const tip = (opts.tip ? opts.tip(p) : dayLabel(p.t));
      s += '<rect class="hov" x="' + xa.toFixed(1) + '" y="' + padT + '" width="' + Math.max(1, xb - xa).toFixed(1) + '" height="' + ih + '" fill="transparent" data-tip="' + esc(tip) + '" data-x="' + X(p.t).toFixed(1) + '"/>';
    });
    const span = x1 - x0;
    const nt = Math.min(6, Math.max(2, Math.floor(iw / 90)));
    for (let i = 0; i <= nt; i++) {
      const t = x0 + (span * i) / nt;
      s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (i === 0 ? "start" : i === nt ? "end" : "middle") + '" class="axis">' + (span <= 3 * 86400e3 ? dayTimeLabel(t) : dayLabel(t)) + "</text>";
    }
    return '<svg class="chart ts" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "Trend chart") + '">' + s + "</svg>";
  }

  // Semicircle gauge 0..1 with a target marker.
  function gauge(value, opts) {
    opts = opts || {};
    const W = 220, H = 136, cx = 110, cy = 118, r = 84;
    const arc = (a0, a1, color, sw) => {
      const x0 = cx + r * Math.cos(Math.PI + a0 * Math.PI), y0 = cy + r * Math.sin(Math.PI + a0 * Math.PI);
      const x1 = cx + r * Math.cos(Math.PI + a1 * Math.PI), y1 = cy + r * Math.sin(Math.PI + a1 * Math.PI);
      return '<path d="M' + x0.toFixed(2) + " " + y0.toFixed(2) + " A" + r + " " + r + " 0 " + (a1 - a0 > 0.5 ? 1 : 0) + " 1 " + x1.toFixed(2) + " " + y1.toFixed(2) + '" fill="none" stroke="' + color + '" stroke-width="' + sw + '" stroke-linecap="butt"/>';
    };
    let s = arc(0, 1, "#1c1c20", 16);
    const v = Math.max(0, Math.min(1, value || 0));
    if (v > 0.002) s += arc(0, v, opts.color || "#f2c14e", 16);
    if (opts.target != null) {
      const a = Math.PI + opts.target * Math.PI;
      const xi = cx + (r - 13) * Math.cos(a), yi = cy + (r - 13) * Math.sin(a);
      const xo = cx + (r + 13) * Math.cos(a), yo = cy + (r + 13) * Math.sin(a);
      s += '<line x1="' + xi.toFixed(1) + '" y1="' + yi.toFixed(1) + '" x2="' + xo.toFixed(1) + '" y2="' + yo.toFixed(1) + '" stroke="#fff" stroke-width="2.5"/>';
      s += '<text x="' + (cx + (r + 4) * Math.cos(a)).toFixed(1) + '" y="' + (cy + (r + 4) * Math.sin(a) - 8).toFixed(1) + '" text-anchor="middle" class="axis" fill="#fff">' + esc(opts.targetLabel || "") + "</text>";
    }
    s += '<text x="' + cx + '" y="' + (cy - 18) + '" text-anchor="middle" class="gauge-v">' + esc(opts.label || "") + "</text>";
    s += '<text x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle" class="gauge-s">' + esc(opts.sub || "") + "</text>";
    return '<svg class="gauge" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opts.aria || "Gauge") + '">' + s + "</svg>";
  }

  const api = { donut, hbars, vbars, cumulative, timeSeries, gauge, dayLabel };
  root.LC = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
