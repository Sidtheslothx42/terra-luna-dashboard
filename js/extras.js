// Iteration 2 panels: unbonding wave, redelegation flows, staking helper, big moves + alerts, treasury, DeFi, share card.
// Reads data/*.json built by the hourly Action. Read-only, UTC everywhere.
(function (root) {
  "use strict";
  const F = root.TG_FMT;
  const esc = F.esc;
  const CFG = root.TG_CONFIG;
  const DS = CFG.deepstateValidator;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const X = { flows: null, defi: null, activity: null, vstate: null, loaded: false, reWindow: "7d", moveFilter: "all", helperMove: 0.01 };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function lunaAmt(v, d) {
    if (v == null || !isFinite(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(d == null ? 3 : d) + "B";
    if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
    if (a >= 1) return v.toFixed(a >= 100 ? 0 : 1);
    return v.toFixed(a === 0 ? 0 : 3);
  }
  const usd = (v) => F.usd(v);
  const pctf = (x, d) => (x == null || !isFinite(x) ? "—" : (x * 100).toFixed(d == null ? 1 : d) + "%");
  const pctPts = (x, d) => (x == null || !isFinite(x) ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(d == null ? 1 : d) + "%");
  const cls = (x) => (x == null ? "" : x > 0 ? "up" : x < 0 ? "down" : "");
  const signed = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + lunaAmt(Math.abs(v));
  function dayLabel(day) { const d = new Date(day + "T00:00:00Z"); return d.getUTCDate() + " " + MON[d.getUTCMonth()]; }
  function name(op) {
    const n = X.flows && X.flows.names && X.flows.names[op];
    if (n) return n.trim();
    const m = root.LUNA_APP && (root.LUNA_APP.live || root.LUNA_APP.snap);
    const v = m && m.validators && m.validators.find((x) => x.op === op);
    return v ? v.moniker.trim() : (op || "").slice(0, 14) + "…";
  }
  function vlink(op, label) {
    const isDs = op === DS;
    return '<a href="' + (isDs ? CFG.deepstateUrl : "https://www.mintscan.io/terra/validators/" + op) + '">' + esc(label != null ? label : name(op)) + "</a>" + (isDs ? ' <a class="ds-tag" href="' + CFG.deepstateUrl + '">DeepState ↗</a>' : "");
  }
  function card(title, body, right, cl) { return '<div class="card ' + (cl || "") + '"><h3>' + title + (right ? '<span class="right">' + right + "</span>" : "") + "</h3>" + body + "</div>"; }
  function stat(k, v, s, tone) { return '<div class="stat ' + (tone || "") + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (s || "") + "</div></div>"; }
  function model() { const A = root.LUNA_APP; return A ? (A.live || A.snap) : null; }
  function price() { const A = root.LUNA_APP; const m = model(); return (A && A.price) || (m && m.price) || (A && A.snap && A.snap.price) || null; }

  async function loadJson(path) {
    const r = await fetch(path + "?t=" + Math.floor(Date.now() / 300000), { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  async function load() {
    const jobs = [
      loadJson("data/flows.json").then((d) => { X.flows = d; }).catch(() => {}),
      loadJson("data/defi.json").then((d) => { X.defi = d; }).catch(() => {}),
      loadJson("data/activity.json").then((d) => { X.activity = d; }).catch(() => {}),
      loadJson("data/validator-state.json").then((d) => { X.vstate = d; }).catch(() => {}),
    ];
    await Promise.all(jobs);
    X.loaded = true;
  }

  // ================= unbonding wave =================
  function unbondingChart(u, compact) {
    const days = u.days.slice(0, 22);
    const W = compact ? 560 : 1000, H = compact ? 190 : 260;
    const padL = 50, padB = 40, padT = 16, padR = 8;
    const iw = W - padL - padR, ih = H - padT - padB;
    const max = Math.max(1, ...days.map((d) => d.amount));
    const top = niceTop(max);
    let s = "";
    for (let i = 0; i <= 4; i++) {
      const y = padT + ih - (ih * i) / 4;
      s += '<line x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '" class="grid"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" class="axis">' + lunaAmt((top * i) / 4) + "</text>";
    }
    const bw = iw / days.length;
    const big = new Set(u.bigDays || []);
    days.forEach((d, i) => {
      const h = (d.amount / top) * ih;
      const x = padL + i * bw + bw * 0.15, w = bw * 0.7;
      const isPeak = u.peak && d.day === u.peak.day;
      const col = isPeak ? "#e0242f" : big.has(d.day) ? "#f0a43e" : "#f2c14e";
      s += '<rect x="' + x.toFixed(1) + '" y="' + (padT + ih - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(h, d.amount > 0 ? 1.5 : 0).toFixed(1) + '" fill="' + col + '" rx="2"><title>' + dayLabel(d.day) + ": " + F.num(d.amount) + " LUNA · " + d.entries + " entries" + (d.topValidator ? " · largest from " + name(d.topValidator) + " (" + F.num(d.topAmount) + ")" : "") + "</title></rect>";
      if (!compact && d.amount >= top * 0.08) s += '<text x="' + (x + w / 2).toFixed(1) + '" y="' + (padT + ih - h - 4).toFixed(1) + '" text-anchor="middle" class="axis val">' + lunaAmt(d.amount) + "</text>";
      if (i % (compact ? 3 : 2) === 0 || i === days.length - 1) {
        const lx = (x + w / 2).toFixed(1), ly = H - padB + 16;
        s += '<text x="' + lx + '" y="' + ly + '" text-anchor="end" class="axis" transform="rotate(-40 ' + lx + " " + ly + ')">' + dayLabel(d.day) + "</text>";
      }
    });
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="LUNA completing unbonding per day">' + s + "</svg>";
  }
  function niceTop(m) {
    const p = Math.pow(10, Math.floor(Math.log10(m)));
    for (const k of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (k * p >= m) return k * p;
    return 10 * p;
  }
  function unbondingSummary(u) {
    const bonded = model() ? model().supply.bonded : null;
    const peak = u.peak;
    return '<div class="mini-kpis">' +
      '<div><span class="k">Next 21 days</span><b>' + lunaAmt(u.total21) + '</b><small>LUNA' + (bonded ? " · " + pctf(u.total21 / bonded, 2) + " of bonded" : "") + "</small></div>" +
      '<div><span class="k">Next 7 days</span><b>' + lunaAmt(u.next7) + '</b><small>LUNA</small></div>' +
      '<div class="' + (peak && (u.bigDays || []).includes(peak.day) ? "warn" : "") + '"><span class="k">Peak day</span><b>' + (peak ? lunaAmt(peak.amount) : "—") + '</b><small>' + (peak ? dayLabel(peak.day) + " UTC" : "") + "</small></div>" +
      '<div><span class="k">Big days</span><b>' + ((u.bigDays || []).length) + '</b><small>' + ((u.bigDays || []).map(dayLabel).join(", ") || "none") + "</small></div>" +
      "</div>";
  }
  function unbondingCard(compact) {
    const f = X.flows;
    if (!f || !f.unbonding) return card("Unbonding wave", '<div class="empty small">Unbonding data not available yet.</div>');
    const u = f.unbonding;
    return card("Unbonding wave · next 21 days", unbondingSummary(u) + unbondingChart(u, compact) +
      '<div class="legend"><span><i style="background:#f2c14e"></i>LUNA completing unbonding (UTC day)</span><span><i style="background:#f0a43e"></i>Big day (≥ 2× average)</span><span><i style="background:#e0242f"></i>Peak</span></div>' +
      (compact ? "" : '<div class="muted small">Every unbonding entry on every validator, grouped by the UTC day it completes. Unbonded LUNA becomes liquid and can be sold, so big days are an early warning for sell pressure. Built ' + F.utc(f.generatedAt) + ".</div>"),
      compact ? '<a href="#flows">Details →</a>' : u.entries + " entries");
  }

  // ================= redelegations =================
  function sankey(flows, limit) {
    flows = flows.slice().sort((a, b) => b.amount - a.amount).slice(0, limit || 8);
    if (!flows.length) return '<div class="empty small">No redelegations in this window.</div>';
    const W = 900, padT = 26, minH = 16, gap = 10;
    const order = (key) => {
      const m = new Map();
      flows.forEach((f) => m.set(f[key], (m.get(f[key]) || 0) + f.amount));
      return [...m.entries()].map(([op, v]) => ({ op, v })).sort((a, b) => b.v - a.v);
    };
    const S = order("src"), D = order("dst");
    const sum = flows.reduce((s, f) => s + f.amount, 0);
    const scale = (Math.max(160, Math.max(S.length, D.length) * (minH + gap)) / Math.max(sum, 1e-9)) * 1.4;
    const layout = (list, prefix) => {
      let y = padT;
      list.forEach((n) => { const h = Math.max(minH, n.v * scale); pos[prefix + n.op] = { y, h, used: 0, v: n.v }; y += h + gap; });
      return y - gap;
    };
    const pos = {};
    const endS = layout(S, "s"), endD = layout(D, "d");
    const H = Math.max(endS, endD) + 12;
    const x0 = 250, x1 = 650, nw = 12;
    let out = '<text x="' + (x0 - 10) + '" y="14" text-anchor="end" class="axis">From</text><text x="' + (x1 + nw + 10) + '" y="14" class="axis">To</text>';
    const idx = (list, op) => list.findIndex((n) => n.op === op);
    const sorted = flows.slice().sort((a, b) => idx(S, a.src) - idx(S, b.src) || idx(D, a.dst) - idx(D, b.dst));
    const byDst = flows.slice().sort((a, b) => idx(D, a.dst) - idx(D, b.dst) || idx(S, a.src) - idx(S, b.src));
    const thick = (f, node) => Math.max(1.5, node.h * (f.amount / Math.max(node.v, 1e-9)));
    const dstOff = {};
    for (const f of byDst) {
      const b = pos["d" + f.dst];
      dstOff[f.src + ">" + f.dst] = b.used;
      b.used += thick(f, b);
    }
    for (const f of sorted) {
      const a = pos["s" + f.src], b = pos["d" + f.dst];
      const ta = thick(f, a), tb = thick(f, b);
      const ya = a.y + a.used, yb = b.y + dstOff[f.src + ">" + f.dst];
      a.used += ta;
      const xm = (x0 + nw + x1) / 2;
      const col = f.dst === DS || f.src === DS ? "rgba(224,36,47,0.55)" : "rgba(242,193,78,0.38)";
      out += '<path d="M' + (x0 + nw) + " " + ya.toFixed(1) + " C" + xm + " " + ya.toFixed(1) + "," + xm + " " + yb.toFixed(1) + "," + x1 + " " + yb.toFixed(1) + " L" + x1 + " " + (yb + tb).toFixed(1) + " C" + xm + " " + (yb + tb).toFixed(1) + "," + xm + " " + (ya + ta).toFixed(1) + "," + (x0 + nw) + " " + (ya + ta).toFixed(1) + ' Z" fill="' + col + '"><title>' + esc(name(f.src)) + " to " + esc(name(f.dst)) + ": " + F.num(f.amount) + " LUNA</title></path>";
    }
    S.forEach((n) => { const p = pos["s" + n.op]; out += '<rect x="' + x0 + '" y="' + p.y.toFixed(1) + '" width="' + nw + '" height="' + p.h.toFixed(1) + '" fill="' + (n.op === DS ? "#e0242f" : "#c9a24a") + '"/>'; out += '<text x="' + (x0 - 8) + '" y="' + (p.y + p.h / 2 + 4).toFixed(1) + '" text-anchor="end" class="sankey-label">' + esc(trunc(name(n.op), 26)) + ' <tspan class="sankey-val">' + lunaAmt(n.v) + "</tspan></text>"; });
    D.forEach((n) => { const p = pos["d" + n.op]; out += '<rect x="' + x1 + '" y="' + p.y.toFixed(1) + '" width="' + nw + '" height="' + p.h.toFixed(1) + '" fill="' + (n.op === DS ? "#e0242f" : "#3ecf8e") + '"/>'; out += '<text x="' + (x1 + nw + 8) + '" y="' + (p.y + p.h / 2 + 4).toFixed(1) + '" class="sankey-label">' + esc(trunc(name(n.op), 26)) + ' <tspan class="sankey-val">' + lunaAmt(n.v) + "</tspan></text>"; });
    return '<svg class="chart sankey" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Redelegation flows from source to destination validator">' + out + "</svg>";
  }
  function trunc(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  function netBars(net) {
    const rows = net.gainers.slice(0, 6).map((r) => ({ ...r, side: "g" })).concat(net.losers.slice(0, 6).map((r) => ({ ...r, side: "l" })));
    if (!rows.length) return '<div class="empty small">No redelegations in this window.</div>';
    const max = Math.max(...rows.map((r) => Math.abs(r.net)));
    return '<div class="net-list">' + rows.map((r) => {
      const w = (Math.abs(r.net) / max) * 50;
      return '<div class="net-row"><span class="net-name">' + vlink(r.op) + '</span><span class="net-track"><i class="' + (r.net >= 0 ? "pos" : "neg") + '" style="' + (r.net >= 0 ? "left:50%;" : "right:50%;") + "width:" + w.toFixed(1) + '%"></i></span><b class="' + cls(r.net) + '">' + signed(r.net) + "</b></div>";
    }).join("") + "</div>";
  }

  function redelFeed(list, limit) {
    if (!list.length) return '<div class="empty small">No redelegations found.</div>';
    return '<div class="tbl-wrap feed"><table class="vtable"><thead><tr><th>Time (UTC)</th><th>From</th><th></th><th>To</th><th class="n">LUNA</th><th></th></tr></thead><tbody>' +
      list.slice(0, limit || 40).map((r) => '<tr class="' + (r.src === DS || r.dst === DS ? "ds-row" : "") + '"><td class="muted">' + F.utc(r.t) + "</td><td>" + vlink(r.src) + '</td><td class="arrow">→</td><td>' + vlink(r.dst) + '</td><td class="n">' + lunaAmt(r.amount) + '</td><td><a class="muted" href="https://www.mintscan.io/terra/tx/' + r.tx + '" title="Transaction">tx ↗</a></td></tr>').join("") +
      "</tbody></table></div>";
  }

  function renderFlows() {
    const el = $("#tab-flows");
    if (!el) return;
    const f = X.flows;
    if (!f) { el.innerHTML = '<div class="empty">Flow data is not available yet.</div>'; return; }
    const w = X.reWindow;
    const net = w === "24h" ? f.net24h : f.net7d;
    const flows = w === "24h" ? f.flows24h : f.flows7d;
    const reList = w === "24h" ? f.redelegations.filter((r) => Date.parse(r.t) >= Date.now() - 86400e3) : f.redelegations;
    const un = w === "24h" ? f.unbond24h : f.unbond7d;
    const kpis = '<div class="stats six">' +
      stat("Redelegations " + w, F.num(net.count), lunaAmt(net.total) + " LUNA moved") +
      stat("Top gainer " + w, net.gainers[0] ? '<span class="up">' + signed(net.gainers[0].net) + "</span>" : "—", net.gainers[0] ? esc(name(net.gainers[0].op)) : "") +
      stat("Top loser " + w, net.losers[0] ? '<span class="down">' + signed(net.losers[0].net) + "</span>" : "—", net.losers[0] ? esc(name(net.losers[0].op)) : "") +
      stat("Undelegations " + w, F.num(un.count), lunaAmt(un.total) + " LUNA started unbonding") +
      stat("Unbonding next 7d", lunaAmt(f.unbonding.next7), "completes in 7 days") +
      stat("Unbonding next 21d", lunaAmt(f.unbonding.total21), "peak " + (f.unbonding.peak ? dayLabel(f.unbonding.peak.day) : "—")) +
      "</div>";
    const toggle = '<span class="seg small-seg" id="reWindow">' + ["24h", "7d"].map((k) => '<button type="button" data-rew="' + k + '" class="' + (w === k ? "on" : "") + '">' + k + "</button>").join("") + "</span>";
    const sank = card("Redelegation flows · " + w, sankey(flows, 8) + (flows.length > 8 ? '<div class="muted small">Largest 8 of ' + flows.length + ' source to destination pairs. The feed below lists every redelegation.</div>' : ""), toggle);
    const nets = card("Net stake from redelegations · " + w, netBars(net) + '<div class="muted small">Received minus sent by redelegation. Rewards and new delegations are not included.</div>');
    const feed = card("Recent redelegations", redelFeed(reList, 50), reList.length + " in " + w);
    const unfeed = card("Recent undelegations", f.undelegations.length ? '<div class="tbl-wrap feed"><table class="vtable"><thead><tr><th>Time (UTC)</th><th>Validator</th><th class="n">LUNA</th><th>Completes (UTC)</th></tr></thead><tbody>' +
      f.undelegations.slice().sort((a, b) => b.amount - a.amount).slice(0, 15).map((u) => "<tr><td class=\"muted\">" + F.utc(u.t) + "</td><td>" + vlink(u.val) + '</td><td class="n">' + lunaAmt(u.amount) + '</td><td class="muted">' + F.utc(u.completes) + "</td></tr>").join("") + "</tbody></table></div>" + '<div class="muted small">Largest 15 in the last 7 days.</div>' : '<div class="empty small">None found.</div>');
    el.innerHTML = kpis + unbondingCard(false) + '<div class="grid-2 flows-grid">' + sank + nets + '</div><div class="grid-2">' + feed + unfeed + "</div>";
    const tw = $("#reWindow");
    if (tw) tw.addEventListener("click", (e) => { const b = e.target.closest("[data-rew]"); if (!b) return; X.reWindow = b.dataset.rew; renderFlows(); });
  }

  // ================= staking helper =================
  function bondedSorted(m) {
    const b = m.validators.filter((v) => v.status === "bonded").sort((a, b) => b.tokens - a.tokens);
    const tot = b.reduce((s, v) => s + v.tokens, 0);
    let cum = 0;
    b.forEach((v, i) => { v.rank = i + 1; v.vp = v.tokens / tot; cum += v.vp; v.cum = cum; });
    return { list: b, total: tot };
  }
  function nakOf(tokens) {
    const t = tokens.slice().sort((a, b) => b - a);
    const tot = t.reduce((s, v) => s + v, 0);
    let cum = 0;
    for (let i = 0; i < t.length; i++) { cum += t[i]; if (cum / tot > 1 / 3) return i + 1; }
    return t.length;
  }
  function helperRanking(m) {
    const { list, total } = bondedSorted(m);
    const nak = nakOf(list.map((v) => v.tokens));
    const self = (X.flows && X.flows.selfDelegation) || {};
    const cands = list.filter((v) => v.rank > nak && !v.jailed);
    const rows = cands.map((v) => {
      const up = v.uptime == null ? 0 : v.uptime;
      const upScore = Math.max(0, Math.min(1, (up - 0.95) / 0.05));
      const commScore = Math.max(0, Math.min(1, 1 - v.commission / 0.2));
      const sd = self[v.op] || 0;
      const sdShare = v.tokens ? sd / v.tokens : 0;
      const sdScore = Math.max(0, Math.min(1, Math.log10(1 + sd) / 5));
      const score = 100 * (0.45 * upScore + 0.35 * commScore + 0.2 * sdScore);
      // effect: move 1% of bonded stake from the largest validator to this one
      const move = total * X.helperMove;
      const after = list.map((x) => x.tokens + (x.op === v.op ? move : 0) - (x.rank === 1 ? Math.min(move, list[0].tokens) : 0));
      return { v, up, upScore, commScore, sd, sdShare, sdScore, score, nakAfter: nakOf(after), move };
    });
    rows.sort((a, b) => b.score - a.score || a.v.commission - b.v.commission);
    return { rows, nak, list, total };
  }
  function helperCard(r, i, nak) {
    const v = r.v;
    const bars = [
      ["Uptime", pctf(r.up, 2), r.upScore, 45],
      ["Commission", pctf(v.commission, 1), r.commScore, 35],
      ["Self-delegation", lunaAmt(r.sd) + " (" + pctf(r.sdShare, 1) + ")", r.sdScore, 20],
    ];
    const dn = r.nakAfter - nak;
    return '<div class="help-card' + (i < 3 ? " top" : "") + '"><div class="help-head"><span class="help-rank">#' + (i + 1) + '</span><span class="help-name">' + vlink(v.op, v.moniker.trim()) + '</span><span class="chip passed">not jailed</span><b class="help-score">' + Math.round(r.score) + "</b></div>" +
      '<div class="help-sub muted small">Rank ' + v.rank + " · " + pctf(v.vp, 2) + " of voting power · " + lunaAmt(v.tokens) + " LUNA</div>" +
      bars.map((b) => '<div class="why"><span>' + b[0] + '</span><span class="why-bar"><i style="width:' + (b[2] * 100).toFixed(0) + '%"></i></span><b>' + b[1] + '</b><em>' + b[3] + "%</em></div>").join("") +
      '<div class="help-effect">Nakamoto if ' + pctf(X.helperMove, 0) + " of bonded moved here from #1: <b>" + nak + " → " + r.nakAfter + "</b> " + (dn > 0 ? '<span class="up">▲' + dn + "</span>" : dn < 0 ? '<span class="down">▼' + -dn + "</span>" : '<span class="muted">no change</span>') + "</div></div>";
  }
  function renderHelper() {
    const el = $("#tab-helper");
    const m = model();
    if (!el || !m) return;
    const { rows, nak, list } = helperRanking(m);
    const topGroup = list.slice(0, nak);
    const intro = '<div class="stats six">' +
      stat("Nakamoto coefficient", nak, "Top " + nak + " hold " + pctf(topGroup[topGroup.length - 1].cum, 1)) +
      stat("Eligible validators", rows.length, "Bonded, rank > " + nak + ", not jailed") +
      stat("Excluded: top group", nak, "Already inside the 33.4%") +
      stat("Excluded: jailed", m.validators.filter((v) => v.status === "bonded" && v.jailed).length, "bonded but jailed") +
      "</div>";
    const method = card("How the ranking works", '<div class="method-grid">' +
      '<div><b>45%</b><span>Uptime</span><small>0 at 95% or lower, full marks at 100%</small></div>' +
      '<div><b>35%</b><span>Commission</span><small>full marks at 0%, 0 at 20% or more</small></div>' +
      '<div><b>20%</b><span>Self-delegation</span><small>operator\'s own stake, log scale, full marks at 100K LUNA</small></div>' +
      '<div><b>✓</b><span>Not jailed</span><small>jailed validators are left out</small></div></div>' +
      '<div class="muted small">Only bonded validators ranked below the top ' + nak + " (the group that passes 33.4% of voting power) are ranked. Every validator is scored the same way; DeepState is tagged but gets no boost. The Nakamoto effect assumes " + pctf(X.helperMove, 0) + ' of all bonded LUNA moves from the largest validator to that validator. <b>Not financial advice.</b></div>');
    const cards = '<div class="help-grid">' + rows.slice(0, 6).map((r, i) => helperCard(r, i, nak)).join("") + "</div>";
    const table = card("Full ranking", '<div class="tbl-wrap"><table class="vtable"><thead><tr><th>#</th><th>Validator</th><th class="n">Rank</th><th class="n">VP</th><th class="n">Uptime</th><th class="n">Comm.</th><th class="n">Self-del.</th><th class="n">Score</th><th class="n">Nakamoto after</th></tr></thead><tbody>' +
      rows.map((r, i) => '<tr class="' + (r.v.op === DS ? "ds-row" : "") + '"><td class="rk">' + (i + 1) + "</td><td>" + vlink(r.v.op, r.v.moniker.trim()) + '</td><td class="n">' + r.v.rank + '</td><td class="n">' + pctf(r.v.vp, 2) + '</td><td class="n">' + pctf(r.up, 2) + '</td><td class="n">' + pctf(r.v.commission, 1) + '</td><td class="n">' + lunaAmt(r.sd) + '</td><td class="n"><b>' + Math.round(r.score) + '</b></td><td class="n">' + nak + " → " + r.nakAfter + "</td></tr>").join("") +
      "</tbody></table></div>");
    el.innerHTML = intro + method + cards + table;
  }
  function helperTop3() { const m = model(); if (!m) return []; return helperRanking(m).rows.slice(0, 3); }

  // ================= big moves =================
  const TH = { redel: 10000, unbond: 10000, bondedRatioPts: 0.01, pricePct: 10 };
  function computeMoves() {
    const out = [];
    const A = root.LUNA_APP || {};
    const hp = ((A.history && A.history.points) || []).map((p) => ({ ...p, ms: Date.parse(p.t) })).sort((a, b) => a.ms - b.ms);
    const cut30 = Date.now() - 30 * 86400e3;
    for (let i = 1; i < hp.length; i++) {
      const a = hp[i - 1], b = hp[i];
      if (b.ms < cut30) continue;
      if (a.nakamoto != null && b.nakamoto != null && b.nakamoto < a.nakamoto) out.push({ t: b.t, kind: "nakamoto", tone: "bad", title: "Nakamoto coefficient fell " + a.nakamoto + " → " + b.nakamoto, detail: "Fewer validators needed to pass 33.4% of voting power" });
      if (a.nakamoto != null && b.nakamoto != null && b.nakamoto > a.nakamoto) out.push({ t: b.t, kind: "nakamoto", tone: "good", title: "Nakamoto coefficient rose " + a.nakamoto + " → " + b.nakamoto, detail: "More validators needed to pass 33.4%" });
      if (a.active != null && b.active != null && b.active !== a.active) out.push({ t: b.t, kind: "set", tone: b.active < a.active ? "warn" : "good", title: "Active set " + a.active + " → " + b.active, detail: b.active < a.active ? "Validators left the active set" : "Validators joined the active set" });
      const ra = a.bonded / a.supply, rb = b.bonded / b.supply;
      const days = Math.max(1, (b.ms - a.ms) / 86400e3);
      if (Math.abs(rb - ra) >= TH.bondedRatioPts && days <= 2.5) out.push({ t: b.t, kind: "bonded", tone: rb > ra ? "good" : "warn", title: "Bonded ratio " + pctf(ra, 2) + " → " + pctf(rb, 2), detail: signed(b.bonded - a.bonded) + " LUNA bonded" });
    }
    const vs = (X.vstate && X.vstate.events) || [];
    for (const e of vs) {
      const label = { jailed: "Validator jailed", unjailed: "Validator unjailed", dropped: "Validator left the active set", entered: "Validator joined the active set" }[e.kind] || e.kind;
      out.push({ t: e.t, kind: "set", tone: e.kind === "jailed" || e.kind === "dropped" ? "bad" : "good", title: label + ": " + name(e.op), detail: e.to ? "now " + e.to : "", op: e.op });
    }
    const f = X.flows;
    if (f) {
      for (const r of f.redelegations || []) if (r.amount >= TH.redel) out.push({ t: r.t, kind: "redelegation", tone: "warn", title: "Large redelegation " + lunaAmt(r.amount) + " LUNA", detail: name(r.src) + " → " + name(r.dst), tx: r.tx });
      for (const u of f.undelegations || []) if (u.amount >= TH.unbond) out.push({ t: u.t, kind: "unbond", tone: "warn", title: "Large unbond " + lunaAmt(u.amount) + " LUNA", detail: "from " + name(u.val) + " · completes " + F.utc(u.completes, { dateOnly: true }), tx: u.tx });
    }
    const pp = (A.history && A.history.price && A.history.price.points) || [];
    if (pp.length) {
      // 24h change sampled every 6h over the last 30 days
      let lastFlag = 0;
      for (let i = 0; i < pp.length; i++) {
        const t = pp[i][0];
        if (t < cut30 || t - lastFlag < 24 * 3600e3) continue;
        let j = i; while (j > 0 && pp[j][0] > t - 86400e3) j--;
        const ch = (pp[i][1] / pp[j][1] - 1) * 100;
        if (Math.abs(ch) >= TH.pricePct) { out.push({ t: new Date(t).toISOString(), kind: "price", tone: ch > 0 ? "good" : "bad", title: "Price " + (ch > 0 ? "+" : "") + ch.toFixed(1) + "% in 24h", detail: "$" + pp[j][1].toFixed(5) + " → $" + pp[i][1].toFixed(5) }); lastFlag = t; }
      }
      const p = price();
      if (p && p.change24h != null && Math.abs(p.change24h) >= TH.pricePct) out.push({ t: new Date().toISOString(), kind: "price", tone: p.change24h > 0 ? "good" : "bad", title: "Price " + (p.change24h > 0 ? "+" : "") + p.change24h.toFixed(1) + "% in 24h", detail: "live" });
    }
    out.sort((a, b) => Date.parse(b.t) - Date.parse(a.t));
    return out;
  }
  function movesFeed(moves, limit) {
    const f = X.moveFilter;
    const list = moves.filter((x) => f === "all" || x.kind === f).slice(0, limit || 30);
    if (!list.length) return '<div class="empty small">No big moves in this view.</div>';
    return '<div class="moves">' + list.map((x) => '<div class="move ' + x.tone + '"><span class="move-dot"></span><div class="move-body"><b>' + esc(x.title) + "</b><small>" + esc(x.detail || "") + (x.tx ? ' · <a href="https://www.mintscan.io/terra/tx/' + x.tx + '">tx ↗</a>' : "") + '</small></div><span class="move-time muted">' + F.utc(x.t) + "</span></div>").join("") + "</div>";
  }
  function renderMoves() {
    const el = $("#tab-moves");
    if (!el) return;
    const moves = computeMoves();
    X.moves = moves;
    const recent = moves.filter((x) => Date.parse(x.t) >= Date.now() - 7 * 86400e3);
    const count = (k) => recent.filter((x) => x.kind === k).length;
    const kpis = '<div class="stats six">' +
      stat("Big moves · 7d", recent.length, "last 30 days: " + moves.length, recent.some((x) => x.tone === "bad") ? "bad" : recent.length ? "warn" : "good") +
      stat("Nakamoto changes", count("nakamoto"), "drops or rises") +
      stat("Set changes", count("set"), "jailed, dropped, joined") +
      stat("Large redelegations", count("redelegation"), "≥ " + F.num(TH.redel) + " LUNA") +
      stat("Large unbonds", count("unbond"), "≥ " + F.num(TH.unbond) + " LUNA") +
      stat("Price ±10% days", count("price"), "24h moves") +
      "</div>";
    const filters = '<span class="seg small-seg" id="moveFilter">' + [["all", "All"], ["nakamoto", "Nakamoto"], ["set", "Set"], ["redelegation", "Redelegations"], ["unbond", "Unbonds"], ["bonded", "Bonded ratio"], ["price", "Price"]].map((k) => '<button type="button" data-mf="' + k[0] + '" class="' + (X.moveFilter === k[0] ? "on" : "") + '">' + k[1] + "</button>").join("") + "</span>";
    const feed = card("Big moves · last 30 days", movesFeed(moves, 60), filters);
    const alerts = card("Browser alerts", '<div id="alertPanel"></div>');
    el.innerHTML = kpis + '<div class="grid-2 moves-grid">' + feed + alerts + "</div>";
    const mf = $("#moveFilter");
    if (mf) mf.addEventListener("click", (e) => { const b = e.target.closest("[data-mf]"); if (!b) return; X.moveFilter = b.dataset.mf; renderMoves(); });
    renderAlertPanel();
    checkAlerts(moves);
  }
  function overviewMoves() {
    const moves = computeMoves();
    X.moves = moves;
    const recent = moves.filter((x) => Date.parse(x.t) >= Date.now() - 7 * 86400e3);
    return card("Big moves · 7 days", movesFeed(recent.length ? recent : moves, 5), '<a href="#moves">All moves &amp; alerts →</a>');
  }

  // ---- alerts (opt-in, localStorage, tab open) ----
  const AKEY = "luna_bigmove_alerts_v1";
  const SKEY = "luna_bigmove_seen_v1";
  let alertOn = false;
  try { alertOn = localStorage.getItem(AKEY) === "1"; } catch (e) {}
  function seenSet() { try { return new Set(JSON.parse(localStorage.getItem(SKEY) || "[]")); } catch (e) { return new Set(); } }
  function saveSeen(s) { try { localStorage.setItem(SKEY, JSON.stringify([...s].slice(-300))); } catch (e) {} }
  const moveKey = (x) => x.t + "|" + x.kind + "|" + x.title;
  function toast(title, body) {
    let box = document.getElementById("toastBox");
    if (!box) { box = document.createElement("div"); box.id = "toastBox"; box.className = "toast-box"; box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = '<img src="assets/favicon.svg" alt="" width="22" height="22"><div><b></b><span></span></div><button type="button" aria-label="Dismiss">×</button>';
    t.querySelector("b").textContent = title;
    t.querySelector("span").textContent = body;
    t.querySelector("button").addEventListener("click", () => t.remove());
    box.appendChild(t);
    setTimeout(() => t.remove(), 14000);
  }
  function notify(title, body) {
    const framed = !!(root.TG_EMBED && root.TG_EMBED.on);
    if (!framed && "Notification" in root && Notification.permission === "granted") {
      try { new Notification(title, { body, icon: "assets/favicon.svg", tag: title + body }); } catch (e) {}
    }
    toast(title, body);
  }
  function checkAlerts(moves) {
    if (!alertOn || !moves) return;
    const seen = seenSet();
    const fresh = moves.filter((x) => !seen.has(moveKey(x)) && Date.parse(x.t) >= Date.now() - 3 * 86400e3);
    moves.forEach((x) => seen.add(moveKey(x)));
    saveSeen(seen);
    fresh.slice(0, 3).forEach((x) => notify("LUNA big move: " + x.title, (x.detail || "") + " · " + F.utc(x.t)));
    if (fresh.length > 3) toast((fresh.length - 3) + " more big moves", "See the Big moves tab.");
  }
  function renderAlertPanel() {
    const host = $("#alertPanel");
    if (!host) return;
    let perm = "unsupported";
    try { perm = "Notification" in root ? Notification.permission : "unsupported"; } catch (e) {}
    const framed = !!(root.TG_EMBED && root.TG_EMBED.on);
    host.innerHTML = '<label class="switch-row"><input type="checkbox" id="alertToggle"' + (alertOn ? " checked" : "") + '> <span>Alert me about new big moves</span></label>' +
      '<div class="muted small" id="alertStatus">' + (alertOn ? "On · " : "Off · ") + (framed ? "in-page toasts inside an embedded frame" : perm === "granted" ? "browser notifications on" : "in-page toasts (browser notifications " + (perm === "denied" ? "blocked" : "not allowed yet") + ")") + "</div>" +
      '<button type="button" class="pc-btn" id="alertTest">Test alert</button>' +
      '<p class="muted small">Alerts only work while this tab is open. They fire once per new move. The setting is saved in this browser only.</p>' +
      '<div class="muted small">Thresholds: redelegation or unbond ≥ ' + F.num(TH.redel) + " LUNA · price ±" + TH.pricePct + "% in 24h · bonded ratio change ≥ 1 point within about a day · any Nakamoto change · validator jailed or leaving the active set.</div>";
    $("#alertToggle").addEventListener("change", async (ev) => {
      alertOn = ev.target.checked;
      try { localStorage.setItem(AKEY, alertOn ? "1" : "0"); } catch (e) {}
      if (alertOn) {
        if (!(root.TG_EMBED && root.TG_EMBED.on) && "Notification" in root && Notification.permission === "default") { try { await Notification.requestPermission(); } catch (e) {} }
        const seen = seenSet(); (X.moves || []).forEach((x) => seen.add(moveKey(x))); saveSeen(seen);
      }
      renderAlertPanel();
    });
    $("#alertTest").addEventListener("click", () => notify("LUNA test alert", "This is how a big-move alert looks."));
  }

  // ================= treasury =================
  function treemap(items, W, H) {
    // simple slice-and-dice treemap
    const total = items.reduce((s, x) => s + x.value, 0);
    if (!total) return "";
    let s = "";
    let x = 0, y = 0, w = W, h = H;
    let horiz = W >= H;
    const list = items.slice();
    while (list.length) {
      const it = list.shift();
      const rest = list.reduce((a, b) => a + b.value, 0) + it.value;
      const frac = it.value / rest;
      let rw, rh;
      if (horiz) { rw = w * frac; rh = h; } else { rw = w; rh = h * frac; }
      s += '<g><rect x="' + (x + 1).toFixed(1) + '" y="' + (y + 1).toFixed(1) + '" width="' + Math.max(0, rw - 2).toFixed(1) + '" height="' + Math.max(0, rh - 2).toFixed(1) + '" fill="' + it.color + '" rx="3"><title>' + esc(it.label) + ": " + esc(it.text) + "</title></rect>";
      if (rw > 60 && rh > 30) s += '<text x="' + (x + 8).toFixed(1) + '" y="' + (y + 20).toFixed(1) + '" class="tm-label">' + esc(it.label) + '</text><text x="' + (x + 8).toFixed(1) + '" y="' + (y + 36).toFixed(1) + '" class="tm-sub">' + esc(it.text) + "</text>";
      s += "</g>";
      if (horiz) { x += rw; w -= rw; } else { y += rh; h -= rh; }
      horiz = w >= h;
    }
    return '<svg class="chart treemap" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Community pool holdings treemap">' + s + "</svg>";
  }
  const TM_COLORS = ["#f2c14e", "#6aa6ff", "#3ecf8e", "#e0242f", "#b06cf0", "#f0a43e", "#9aa1ad"];
  function renderTreasury() {
    const el = $("#tab-treasury");
    if (!el) return;
    const t = X.defi && X.defi.treasury;
    if (!t) { el.innerHTML = '<div class="empty">Treasury data is not available yet.</div>'; return; }
    const lunaH = t.holdings.find((h) => h.denom === "uluna");
    const kpis = '<div class="stats six">' +
      stat("Community pool value", usd(t.totalUsd), t.holdings.length + " denoms" + (t.unpriced.length ? " · " + t.unpriced.length + " unpriced" : ""), "") +
      stat("LUNA", lunaH ? lunaAmt(lunaH.amount) : "—", lunaH && lunaH.usd ? usd(lunaH.usd) + " · " + pctf(lunaH.usd / t.totalUsd, 2) + " of value" : "") +
      stat("Other assets", usd(t.totalUsd - (lunaH && lunaH.usd || 0)), t.holdings.filter((h) => h.denom !== "uluna").map((h) => h.symbol).join(", ")) +
      stat("Last spend", t.spends[0] ? lunaAmt(t.spends[0].luna) + " LUNA" : "—", t.spends[0] ? "#" + t.spends[0].id + " · " + F.utc(t.spends[0].end, { dateOnly: true }) : "") +
      "</div>";
    const items = t.holdings.map((h, i) => ({ label: h.symbol, value: h.usd || 0.0001, text: (h.usd != null ? usd(h.usd) : "unpriced") + " · " + lunaAmt(h.amount), color: TM_COLORS[i % TM_COLORS.length] }));
    // tiny holdings would be invisible; show by value with minimum visual weight only if > 0
    const tm = card("Holdings by USD value", treemap(items, 800, 260) + '<div class="muted small">Every denom held by the community pool module account. IBC denoms are named from the chain registry and denom traces.</div>');
    const table = card("All holdings", '<div class="tbl-wrap"><table class="vtable"><thead><tr><th>Asset</th><th>Type</th><th class="n">Amount</th><th class="n">USD</th><th class="n">Share</th><th>Price source</th></tr></thead><tbody>' +
      t.holdings.map((h) => '<tr><td><b>' + esc(h.symbol) + '</b><br><span class="muted small mono" title="' + esc(h.denom) + '">' + esc(h.denom.length > 28 ? h.denom.slice(0, 16) + "…" + h.denom.slice(-6) : h.denom) + "</span>" + (h.trace ? '<br><span class="muted small">' + esc(h.trace.path) + " · " + esc(h.trace.baseDenom) + "</span>" : "") + "</td><td>" + esc(h.kind) + '</td><td class="n">' + F.num(h.amount, h.amount < 1 ? 6 : 2) + '</td><td class="n">' + (h.usd == null ? '<span class="muted">unpriced</span>' : usd(h.usd)) + '</td><td class="n">' + (h.usd == null ? "—" : pctf(h.usd / t.totalUsd, 2)) + '</td><td class="muted small">' + esc(h.priceSource || "—") + "</td></tr>").join("") +
      "</tbody></table></div>");
    const tr = (t.trend || []).filter((p) => p.price).map((p) => ({ t: Date.parse(p.t), usd: p.usd, luna: p.luna, price: p.price }));
    const trend = card("Community pool USD value over time", root.LC.timeSeries(tr, [{ key: "usd", label: "USD value", color: "#e0242f", type: "area" }, { key: "luna", label: "LUNA held", color: "#f2c14e", axis: "r" }], { width: 800, height: 240, lfmt: (v) => usd(v), rfmt: (v) => lunaAmt(v), tip: (p) => F.utc(new Date(p.t).toISOString(), { dateOnly: true }) + "\nValue " + usd(p.usd) + "\nLUNA " + lunaAmt(p.luna) + (p.price ? "\nLUNA price $" + p.price.toFixed(5) : "") }) +
      '<div class="legend"><span><i style="background:#e0242f"></i>USD value (left)</span><span><i style="background:#f2c14e"></i>LUNA held (right)</span><span class="muted">Daily archive samples since 1 Sep 2026; stables at $1</span></div>');
    const spends = card("Largest recent community pool spends", t.spends.length ? '<div class="spend-list">' + t.spends.slice().sort((a, b) => b.luna - a.luna).slice(0, 8).map((s) => {
      const max = Math.max(...t.spends.map((x) => x.luna));
      return '<div class="spend"><a class="pid" href="' + CFG.governanceUrl.replace("#overview/luna", "#proposal/luna/" + s.id) + '">#' + s.id + '</a><span class="spend-title" title="' + esc(s.title) + '">' + esc(s.title) + '</span><span class="spend-bar"><i style="width:' + (max ? s.luna / max * 100 : 0).toFixed(1) + '%"></i></span><b>' + lunaAmt(s.luna) + '</b><span class="muted small">' + F.utc(s.end, { dateOnly: true }) + "</span></div>";
    }).join("") + "</div>" : '<div class="empty small">No passed spend proposals found.</div>', '<a href="' + CFG.governanceUrl + '">Governance tracker ↗</a>');
    el.innerHTML = kpis + tm + table + '<div class="grid-2">' + trend + spends + "</div>";
  }

  // ================= DeFi & activity =================
  function renderDefi() {
    const el = $("#tab-defi");
    if (!el) return;
    const d = X.defi;
    if (!d) { el.innerHTML = '<div class="empty">DeFi data is not available yet.</div>'; return; }
    const L = d.llama || {};
    const ch = L.tvlChange || {};
    const dx = L.dex || {};
    const st = d.stables || { rows: [], total: 0 };
    const kpis = '<div class="stats six">' +
      stat("Chain TVL", usd(L.tvl), '<span class="' + cls(ch.d7) + '">' + pctPts(ch.d7) + ' 7d</span> · <span class="' + cls(ch.d30) + '">' + pctPts(ch.d30) + " 30d</span>") +
      stat("DEX volume 24h", usd(dx.total24h), "7d " + usd(dx.total7d) + " · 30d " + usd(dx.total30d)) +
      stat("Stablecoins on chain", usd(st.total), st.rows.length + " stablecoins · bank supply") +
      stat("Protocol fees 7d", L.fees ? usd(L.fees.total7d) : "—", L.fees ? "24h " + usd(L.fees.total24h) : "DefiLlama") +
      stat("Astroport liquidity", d.astroport ? usd(d.astroport.tvl) : "—", d.astroport ? d.astroport.pools + " pools · 24h vol " + usd(d.astroport.dayVolume) : "") +
      stat("TVL 24h change", '<span class="' + cls(ch.d1) + '">' + pctPts(ch.d1) + "</span>", "DefiLlama Terra2") +
      "</div>";
    const tvlPts = (L.tvlHistory || []).map((p) => ({ t: p[0], tvl: p[1] }));
    const tvlCard = card("Chain TVL · last 12 months", root.LC.timeSeries(tvlPts, [{ key: "tvl", label: "TVL", color: "#6aa6ff", type: "area" }], { width: 800, height: 240, lfmt: (v) => usd(v), tip: (p) => F.utc(new Date(p.t).toISOString(), { dateOnly: true }) + "\nTVL " + usd(p.tvl) }), "DefiLlama");
    const dexPts = (dx.chart || []).map((p) => ({ day: new Date(p[0]).toISOString().slice(0, 10), v: p[1] }));
    const dexCard = card("DEX volume · daily", root.LC.vbars(dexPts.slice(-45).map((p, i, arr) => ({ label: (i % 7 === 0 || i === arr.length - 1) ? dayLabel(p.day) : "", value: p.v, text: "", color: "#f2c14e", title: dayLabel(p.day) + ": " + usd(p.v) })), { width: 640, height: 240, rotate: true, yfmt: (v) => usd(v) }), "DefiLlama");
    const prot = card("Protocols on Terra", L.protocols ? '<div class="tbl-wrap"><table class="vtable"><thead><tr><th>Protocol</th><th>Category</th><th class="n">TVL</th><th class="barcol"></th><th class="n">Share</th><th class="n">1d</th><th class="n">7d</th><th class="n">30d</th></tr></thead><tbody>' +
      L.protocols.map((p) => "<tr><td>" + esc(p.name) + '</td><td class="muted">' + esc(p.category || "") + '</td><td class="n">' + usd(p.tvl) + '</td><td class="barcol"><span class="vpbar"><i style="width:' + ((p.share || 0) * 100).toFixed(1) + '%;background:#6aa6ff"></i></span></td><td class="n">' + pctf(p.share, 1) + '</td><td class="n ' + cls(p.change1d) + '">' + pctPts(p.change1d) + '</td><td class="n ' + cls(p.change7d) + '">' + pctPts(p.change7d) + '</td><td class="n ' + cls(p.change30d) + '">' + pctPts(p.change30d) + "</td></tr>").join("") +
      "</tbody></table></div>" + '<div class="muted small">DefiLlama chain TVL excludes CEX holdings. Protocol TVL can exceed chain TVL when liquid-staking tokens are counted in other protocols.</div>' : '<div class="empty small">Unavailable.</div>', "DefiLlama");
    const maxSt = Math.max(1, ...st.rows.map((r) => r.supply));
    const stCard = card("Stablecoin supply on chain", root.LC.hbars(st.rows.map((r) => ({ label: r.symbol, value: r.supply, text: usd(r.supply), color: "#3ecf8e" })), { width: 560, labelW: 110, valW: 80 }) + '<div class="muted small">Total ' + usd(st.total) + " · " + esc(st.source || "") + "</div>");
    const astro = d.astroport;
    const tokCard = card("Top tokens by Astroport liquidity", astro ? root.LC.hbars(astro.tokens.map((t) => ({ label: t.symbol, value: t.liquidity, text: usd(t.liquidity), color: "#f2c14e", title: t.symbol + ": " + usd(t.liquidity) + " across " + t.pools + " pools" })), { width: 560, labelW: 120, valW: 80 }) + '<div class="muted small">Each pool\'s liquidity split evenly across its tokens.</div>' : '<div class="empty small">Unavailable.</div>', "Astroport API");

    // activity
    const A = X.activity;
    let actCards = "";
    if (A && A.days) {
      const days = Object.values(A.days).sort((a, b) => a.day.localeCompare(b.day));
      const full = days.filter((x, i) => i > 0 || x.blocks > 10000);
      const last = days[days.length - 1];
      const prevDay = days[days.length - 2];
      const actK = '<div class="stats six">' +
        stat("Txs yesterday", prevDay ? F.num(prevDay.txs) : "—", prevDay ? dayLabel(prevDay.day) + " UTC · " + prevDay.failed + " failed" : "") +
        stat("Active accounts yesterday", prevDay ? F.num(prevDay.activeAccounts) : "—", "distinct message senders") +
        stat("Tx fees yesterday", prevDay ? lunaAmt(prevDay.fees) + " LUNA" : "—", prevDay && price() ? usd(prevDay.fees * price().usd) : "") +
        stat("Txs today so far", last ? F.num(last.txs) : "—", last ? dayLabel(last.day) + " UTC" : "") +
        (A.ibc ? stat("IBC transfers 24h", (A.ibc.totals24h.in + A.ibc.totals24h.out), '<span class="up">in ' + A.ibc.totals24h.in + '</span> · <span class="down">out ' + A.ibc.totals24h.out + "</span>") : "") +
        (A.ibc ? stat("IBC transfers 7d", (A.ibc.totals7d.in + A.ibc.totals7d.out), "in " + A.ibc.totals7d.in + " · out " + A.ibc.totals7d.out) : "") +
        "</div>";
      const txChart = card("Daily transactions &amp; active accounts", root.LC.timeSeries(days.map((x) => ({ t: Date.parse(x.day + "T12:00:00Z"), txs: x.txs, acc: x.activeAccounts })), [{ key: "txs", label: "Transactions", color: "#f2c14e", type: "area" }, { key: "acc", label: "Active accounts", color: "#6aa6ff", axis: "r" }], { width: 800, height: 230, zeroBase: true, lfmt: (v) => F.num(v), rfmt: (v) => F.num(v), tip: (p) => F.utc(new Date(p.t).toISOString(), { dateOnly: true }) + "\nTxs " + F.num(p.txs) + "\nActive accounts " + F.num(p.acc) }) +
        '<div class="legend"><span><i style="background:#f2c14e"></i>Transactions (left)</span><span><i style="background:#6aa6ff"></i>Active accounts (right)</span><span class="muted">Today is partial</span></div>');
      const feeChart = card("Daily tx fees", root.LC.vbars(days.map((x) => ({ label: dayLabel(x.day), value: x.fees, text: "", color: "#c9a24a", title: dayLabel(x.day) + ": " + x.fees.toFixed(2) + " LUNA" })), { width: 520, height: 230, yfmt: (v) => lunaAmt(v) }), "LUNA");
      let ibcCard = "";
      if (A.ibc) {
        const rows = A.ibc.d7.slice(0, 10);
        const max = Math.max(1, ...rows.map((r) => r.in + r.out));
        ibcCard = card("IBC transfers by counterparty · 7d", '<div class="ibc-list">' + rows.map((r) => '<div class="ibc-row"><span>' + esc(chainName(r.chain)) + '</span><span class="ibc-bars"><i class="in" style="width:' + (r.in / max * 50).toFixed(1) + '%" title="in ' + r.in + '"></i><i class="out" style="width:' + (r.out / max * 50).toFixed(1) + '%" title="out ' + r.out + '"></i></span><b class="up">' + r.in + '</b><b class="down">' + r.out + "</b></div>").join("") + "</div>" +
          '<div class="legend"><span><i style="background:#3ecf8e"></i>In (received packets)</span><span><i style="background:#e0242f"></i>Out (sent transfers)</span></div><div class="muted small">ICS-20 token transfers counted from chain transactions; counts, not USD.</div>', "in / out");
      }
      actCards = actK + '<div class="grid-2">' + txChart + feeChart + "</div>" + ibcCard;
    }
    el.innerHTML = kpis + '<div class="grid-2">' + tvlCard + dexCard + "</div>" + prot + '<div class="grid-2">' + stCard + tokCard + "</div>" + (actCards ? '<div class="section-title"><h2>Chain activity</h2></div>' + actCards : "");
  }
  const CHAINS = { "osmosis-1": "Osmosis", "cosmoshub-4": "Cosmos Hub", "injective-1": "Injective", "noble-1": "Noble", "neutron-1": "Neutron", "axelar-dojo-1": "Axelar", "kava_2222-10": "Kava", "migaloo-1": "Migaloo", "stride-1": "Stride", "secret-4": "Secret", "columbus-5": "Terra Classic", "pacific-1": "Sei", "phoenix-1": "Terra", "chihuahua-1": "Chihuahua", "juno-1": "Juno", "stargaze-1": "Stargaze", "archway-1": "Archway", "dungeon-1": "Dungeon" };
  function chainName(c) { if (!c) return "unknown"; if (CHAINS[c]) return CHAINS[c]; if (/^08-wasm/.test(c)) return "Ethereum (Eureka)"; return c; }

  // ================= share card =================
  function topMover() {
    const f = X.flows;
    if (!f) return null;
    const g = f.net7d.gainers[0], l = f.net7d.losers[0];
    if (!g && !l) return null;
    if (g && (!l || g.net >= -l.net)) return { name: name(g.op), net: g.net };
    return { name: name(l.op), net: l.net };
  }
  function cardData() {
    const m = model();
    const p = price() || {};
    const f = X.flows;
    return {
      price: p.usd, change24h: p.change24h, change7d: p.change7d,
      bondedRatio: m ? m.supply.bondedRatio : null, bonded: m ? m.supply.bonded : null,
      apr: m ? m.apr.value : null,
      nakamoto: m ? (typeof m.nakamoto === "number" ? m.nakamoto : m.nakamoto && m.nakamoto.value != null ? m.nakamoto.value : nakOf(m.validators.filter((v) => v.status === "bonded").map((v) => v.tokens))) : null,
      active: m ? m.counts.bonded : null,
      unbond7: f ? f.unbonding.next7 : null,
      mover: topMover(),
      height: m ? m.block.height : null,
    };
  }
  function loadImg(src) { return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }); }
  async function drawCard(cv) {
    const d = cardData();
    const W = 1200, H = 675;
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#050507"); bg.addColorStop(0.6, "#0c0c10"); bg.addColorStop(1, "#141418");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(180, 120, 10, 180, 120, 420);
    glow.addColorStop(0, "rgba(224,36,47,0.16)"); glow.addColorStop(1, "rgba(224,36,47,0)");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#2a2a30"; ctx.lineWidth = 2; ctx.strokeRect(16, 16, W - 32, H - 32);
    const oct = await loadImg("assets/octopus.png");
    if (oct) ctx.drawImage(oct, 52, 40, 120, 107);
    try { await document.fonts.load('58px "Black Ops One"'); } catch (e) {}
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
    ctx.fillStyle = "#e8ebf0"; ctx.font = '58px "Black Ops One", Impact, sans-serif';
    ctx.fillText("TERRA LUNA", 190, 104);
    ctx.fillStyle = "#f2c14e"; ctx.font = "600 22px Inter, system-ui, sans-serif";
    ctx.fillText("Daily snapshot · phoenix-1", 192, 138);
    const now = new Date();
    ctx.fillStyle = "#8f95a1"; ctx.font = "500 20px Inter, system-ui, sans-serif"; ctx.textAlign = "right";
    ctx.fillText(now.getUTCDate() + " " + MON[now.getUTCMonth()] + " " + now.getUTCFullYear() + " " + String(now.getUTCHours()).padStart(2, "0") + ":" + String(now.getUTCMinutes()).padStart(2, "0") + " UTC", W - 52, 100);
    ctx.textAlign = "left";

    const ch = d.change24h;
    const tiles = [
      ["LUNA PRICE", d.price != null ? "$" + d.price.toFixed(5) : "—", "#f7d77a", ch != null ? (ch >= 0 ? "+" : "") + ch.toFixed(2) + "% 24h" : "", ch >= 0 ? "#3ecf8e" : "#f0635f"],
      ["BONDED RATIO", pctf(d.bondedRatio, 1), d.bondedRatio >= 0.67 ? "#3ecf8e" : "#f0a43e", d.bonded != null ? lunaAmt(d.bonded) + " LUNA bonded" : "", "#8f95a1"],
      ["STAKING APR", pctf(d.apr, 1), "#3ecf8e", "before commission", "#8f95a1"],
      ["NAKAMOTO", d.nakamoto != null ? String(d.nakamoto) : "—", "#e8ebf0", d.active != null ? d.active + " active validators" : "", "#8f95a1"],
      ["UNBONDING NEXT 7D", d.unbond7 != null ? lunaAmt(d.unbond7) + " LUNA" : "—", "#f0a43e", "completing unbonding", "#8f95a1"],
      ["TOP MOVER 7D", d.mover ? (d.mover.net > 0 ? "+" : "−") + lunaAmt(Math.abs(d.mover.net)) : "—", d.mover ? (d.mover.net > 0 ? "#3ecf8e" : "#f0635f") : "#e8ebf0", d.mover ? d.mover.name : "", "#8f95a1"],
    ];
    tiles.forEach((t, i) => {
      const x = 52 + (i % 3) * 370, y = 180 + Math.floor(i / 3) * 205;
      ctx.fillStyle = "rgba(255,255,255,0.035)"; ctx.strokeStyle = "#26262c"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(x, y, 350, 185, 14); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#c1121f"; ctx.fillRect(x, y + 18, 4, 150);
      ctx.fillStyle = "#8f95a1"; ctx.font = "600 18px Inter, system-ui, sans-serif";
      ctx.fillText(t[0], x + 24, y + 44);
      ctx.fillStyle = t[2]; let fs2 = 50; ctx.font = "700 " + fs2 + "px Inter, system-ui, sans-serif";
      while (ctx.measureText(String(t[1])).width > 305 && fs2 > 28) { fs2 -= 2; ctx.font = "700 " + fs2 + "px Inter, system-ui, sans-serif"; }
      let txt = String(t[1]);
      while (ctx.measureText(txt).width > 305 && txt.length > 3) txt = txt.slice(0, -2) + "…";
      ctx.fillText(txt, x + 24, y + 112);
      ctx.fillStyle = t[4]; ctx.font = "500 19px Inter, system-ui, sans-serif";
      let sub = String(t[3] || "");
      while (ctx.measureText(sub).width > 305 && sub.length > 3) sub = sub.slice(0, -2) + "…";
      ctx.fillText(sub, x + 24, y + 150);
    });
    ctx.fillStyle = "#8f95a1"; ctx.font = "500 19px Inter, system-ui, sans-serif";
    ctx.fillText((d.height ? "Block #" + F.num(d.height) + " · " : "") + "Read-only · not financial advice", 52, H - 40);
    ctx.textAlign = "right";
    ctx.fillText("sidtheslothx42.github.io/terra-luna-dashboard", W - 52, H - 40);
    return cv;
  }
  let blobUrl = null;
  const toBlob = (cv) => new Promise((res) => cv.toBlob(res, "image/png"));
  function shareStatus(msg) { const el = $("#shareStatus"); if (el) el.textContent = msg; }
  function tweetUrl() {
    const d = cardData();
    const parts = ["Terra LUNA daily"];
    if (d.price != null) parts.push("$" + d.price.toFixed(5) + (d.change24h != null ? " (" + (d.change24h >= 0 ? "+" : "") + d.change24h.toFixed(2) + "% 24h)" : ""));
    if (d.bondedRatio != null) parts.push("bonded " + pctf(d.bondedRatio, 1));
    if (d.apr != null) parts.push("APR " + pctf(d.apr, 1));
    if (d.nakamoto != null) parts.push("Nakamoto " + d.nakamoto);
    return "https://twitter.com/intent/tweet?text=" + encodeURIComponent(parts.join(" · ")) + "&url=" + encodeURIComponent(CFG.siteUrl);
  }
  async function openShare() {
    const dlg = $("#shareDialog");
    if (!dlg) return;
    dlg.hidden = false;
    shareStatus("Drawing…");
    try {
      const cv = await drawCard($("#shareCanvas"));
      const blob = await toBlob(cv);
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      blobUrl = blob ? URL.createObjectURL(blob) : null;
      const dl = $("#shareDownload");
      if (blobUrl) { dl.href = blobUrl; dl.download = "terra-luna-" + new Date().toISOString().slice(0, 10) + ".png"; }
      $("#shareTweet").href = tweetUrl();
      shareStatus(blob ? "PNG ready. Download or copy it, then attach it to your post on X." : "Could not create the image.");
    } catch (e) { shareStatus("Could not create the image."); }
  }
  async function copyShare() {
    try {
      if (!navigator.clipboard || !root.ClipboardItem) throw new Error("unsupported");
      const blob = await toBlob($("#shareCanvas"));
      await navigator.clipboard.write([new root.ClipboardItem({ "image/png": blob })]);
      shareStatus("Image copied to the clipboard.");
    } catch (e) { shareStatus("Copy is not available in this browser or frame. Use Download instead."); }
  }
  function initShare() {
    const b = $("#shareBtn"); if (b) b.addEventListener("click", openShare);
    // Embed mode hides the top bar, so offer Share in the compact nav.
    if (root.TG_EMBED && root.TG_EMBED.on) {
      const bar = $("#tabbarInner");
      if (bar && !$("#shareBtnEmbed")) {
        const eb = document.createElement("button");
        eb.type = "button"; eb.id = "shareBtnEmbed"; eb.className = "pc-btn share-btn embed-share"; eb.textContent = "Share";
        const open = bar.querySelector(".embed-open");
        if (open) bar.insertBefore(eb, open); else bar.appendChild(eb);
        eb.addEventListener("click", openShare);
      }
    }
    const c = $("#shareClose"); if (c) c.addEventListener("click", () => { $("#shareDialog").hidden = true; });
    const cp = $("#shareCopy"); if (cp) cp.addEventListener("click", copyShare);
    const dlg = $("#shareDialog"); if (dlg) dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.hidden = true; });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && dlg) dlg.hidden = true; });
  }

  // ================= overview extras =================
  function overviewExtras() {
    const host = $("#overviewExtras");
    if (!host) return;
    const left = unbondingCard(true);
    const right = overviewMoves();
    const f = X.flows;
    let helper = "";
    const top = helperTop3();
    if (top.length) helper = card("Staking helper · top picks outside the top 33.4%", '<div class="pick-row">' + top.map((r, i) => '<div class="pick"><span class="help-rank">#' + (i + 1) + "</span><b>" + vlink(r.v.op, r.v.moniker.trim()) + "</b><small>score " + Math.round(r.score) + " · uptime " + pctf(r.up, 2) + " · comm " + pctf(r.v.commission, 1) + "</small></div>").join("") + '</div><div class="muted small">Neutral ranking by uptime, commission and self-delegation. Not financial advice.</div>', '<a href="#helper">Why →</a>');
    host.innerHTML = '<div class="grid-2">' + left + right + "</div>" + helper;
  }

  function renderExtras() {
    if (!X.loaded) return;
    overviewExtras();
    renderFlows();
    renderHelper();
    renderMoves();
    renderTreasury();
    renderDefi();
  }

  async function start() {
    initShare();
    await load();
    renderExtras();
    setInterval(async () => { await load(); renderExtras(); }, 10 * 60000);
  }
  document.addEventListener("luna-rendered", () => renderExtras());
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  root.LUNA_X = { X, computeMoves, helperRanking, drawCard, cardData, renderExtras };
})(typeof window !== "undefined" ? window : this);
