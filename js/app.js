// Terra LUNA dashboard: loads live phoenix-1 state, falls back to the hourly snapshot, renders all tabs.
// Read-only. No wallet. Every displayed time is UTC.
(function (root) {
  "use strict";
  const CFG = root.TG_CONFIG;
  const C = CFG.chains.luna;
  const F = root.TG_FMT;
  const esc = F.esc;
  const lcd = root.TG_LCD.client("luna");
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));

  const S = {
    tab: "overview",
    snap: null, history: null, valHist: null,
    live: null, liveError: null, price: null, priceError: null,
    loadedAt: null, source: null,
    sort: { key: "rank", dir: 1 }, filter: "bonded", search: "",
    priceChart: null, priceRange: "30d",
    trendRange: "all",
  };

  // ---------- helpers ----------
  const num = (x) => (x == null || x === "" ? null : Number(x));
  function fmtDur(sec) {
    if (!isFinite(sec)) return "—";
    if (sec >= 86400) return (Math.round(sec / 8640) / 10) + " days";
    if (sec >= 3600) return (Math.round(sec / 360) / 10) + " h";
    return Math.round(sec / 60) + " min";
  }
  function lunaAmt(v, d) {
    if (v == null || !isFinite(v)) return "—";
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(d == null ? 3 : d) + "B";
    if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return (v / 1e3).toFixed(1) + "K";
    return v.toFixed(a >= 100 ? 0 : 2);
  }
  function pctf(x, d) { return x == null || !isFinite(x) ? "—" : (x * 100).toFixed(d == null ? 2 : d) + "%"; }
  function pctPts(x, d) { return x == null || !isFinite(x) ? "—" : (x >= 0 ? "+" : "") + Number(x).toFixed(d == null ? 2 : d) + "%"; }
  function price(v) { return v == null ? "—" : "$" + Number(v).toFixed(5); }
  function cls(x) { return x == null ? "" : x > 0 ? "up" : x < 0 ? "down" : ""; }
  function utcShort(iso) { return F.utc(iso); }

  async function sha256(bytes) {
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return new Uint8Array(h).slice(0, 20);
  }
  function b64(s) { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  const B32 = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function polymod(values) {
    const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) { const b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i]; }
    return chk;
  }
  function bech32(hrp, bytes) {
    const data = []; let acc = 0, bits = 0;
    for (const v of bytes) { acc = (acc << 8) | v; bits += 8; while (bits >= 5) { bits -= 5; data.push((acc >> bits) & 31); } }
    if (bits > 0) data.push((acc << (5 - bits)) & 31);
    const exp = []; for (const c of hrp) exp.push(c.charCodeAt(0) >> 5); exp.push(0); for (const c of hrp) exp.push(c.charCodeAt(0) & 31);
    const mod = polymod(exp.concat(data, [0, 0, 0, 0, 0, 0])) ^ 1;
    const chk = []; for (let i = 0; i < 6; i++) chk.push((mod >> (5 * (5 - i))) & 31);
    return hrp + "1" + data.concat(chk).map((d) => B32[d]).join("");
  }
  const statusKey = (s) => (s === "BOND_STATUS_BONDED" ? "bonded" : s === "BOND_STATUS_UNBONDING" ? "unbonding" : "unbonded");

  async function pages(path, key) {
    const out = [];
    let next = null;
    for (let i = 0; i < 20; i++) {
      const sep = path.includes("?") ? "&" : "?";
      const j = await lcd.get(path + sep + "pagination.limit=500" + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
      out.push(...(j[key] || []));
      next = j.pagination && j.pagination.next_key;
      if (!next) break;
    }
    return out;
  }

  // ---------- live loading ----------
  async function loadLive() {
    const latest = await lcd.get("/cosmos/base/tendermint/v1beta1/blocks/latest");
    const height = Number(latest.block.header.height);
    const bt = latest.block.header.time;
    const [supply, pool, infl, mintP, annual, distP, cp, stakeP, slashP] = await Promise.all([
      lcd.get("/cosmos/bank/v1beta1/supply/by_denom?denom=uluna"),
      lcd.get("/cosmos/staking/v1beta1/pool"),
      lcd.get("/cosmos/mint/v1beta1/inflation"),
      lcd.get("/cosmos/mint/v1beta1/params"),
      lcd.get("/cosmos/mint/v1beta1/annual_provisions"),
      lcd.get("/cosmos/distribution/v1beta1/params"),
      lcd.get("/cosmos/distribution/v1beta1/community_pool"),
      lcd.get("/cosmos/staking/v1beta1/params"),
      lcd.get("/cosmos/slashing/v1beta1/params"),
    ]);
    const [vals, signing, b1000, bDay] = await Promise.all([
      pages("/cosmos/staking/v1beta1/validators", "validators"),
      pages("/cosmos/slashing/v1beta1/signing_infos", "info").catch(() => []),
      lcd.get("/cosmos/base/tendermint/v1beta1/blocks/" + (height - 1000)).catch(() => null),
      lcd.get("/cosmos/base/tendermint/v1beta1/blocks/" + (height - 14400)).catch(() => null),
    ]);
    const window = Number(slashP.params.signed_blocks_window) || 10000;
    const signMap = new Map(signing.map((s) => [s.address, s]));
    const validators = [];
    for (const v of vals) {
      let ca = null, si = null;
      try { if (v.consensus_pubkey && v.consensus_pubkey.key) { ca = bech32("terravalcons", await sha256(b64(v.consensus_pubkey.key))); si = signMap.get(ca); } } catch (e) {}
      const missed = si ? Number(si.missed_blocks_counter) : null;
      validators.push({
        op: v.operator_address, moniker: (v.description && v.description.moniker) || v.operator_address, status: statusKey(v.status), jailed: !!v.jailed,
        tokens: Number(v.tokens) / 1e6, commission: num(v.commission.commission_rates.rate), maxCommission: num(v.commission.commission_rates.max_rate),
        cons: ca, missed, uptime: missed == null ? null : Math.max(0, 1 - missed / window),
        jailedUntil: si && si.jailed_until && !si.jailed_until.startsWith("1970") ? si.jailed_until : null, tombstoned: si ? !!si.tombstoned : null,
      });
    }
    const cpu = ((cp.pool || []).find((c) => c.denom === "uluna") || {}).amount || "0";
    const total = Number(supply.amount.amount) / 1e6, bonded = Number(pool.pool.bonded_tokens) / 1e6, unbonding = Number(pool.pool.not_bonded_tokens) / 1e6, community = Number(cpu) / 1e6;
    const inflation = num(infl.inflation), communityTax = num(distP.params.community_tax), provisions = num(annual.annual_provisions) / 1e6;
    const bondedRatio = bonded / total;
    const apr = provisions * (1 - communityTax) / bonded;
    return {
      generatedAt: new Date().toISOString(), lcd: lcd.state.active,
      block: { height, time: bt, avgBlockTime1000: b1000 ? (Date.parse(bt) - Date.parse(b1000.block.header.time)) / 1e6 : null, avgBlockTimeDay: bDay ? (Date.parse(bt) - Date.parse(bDay.block.header.time)) / 1e3 / 14400 : null },
      supply: { total, bonded, unbonding, community, liquid: total - bonded - unbonding - community, bondedRatio },
      mint: { inflation, annualProvisions: provisions, params: { inflationMax: num(mintP.params.inflation_max), inflationMin: num(mintP.params.inflation_min), inflationRateChange: num(mintP.params.inflation_rate_change), goalBonded: num(mintP.params.goal_bonded), blocksPerYear: num(mintP.params.blocks_per_year) } },
      distribution: { communityTax },
      staking: { unbondingTime: stakeP.params.unbonding_time, maxValidators: stakeP.params.max_validators, minCommission: num(stakeP.params.min_commission_rate) },
      slashing: { signedBlocksWindow: window, minSignedPerWindow: num(slashP.params.min_signed_per_window), downtimeJail: slashP.params.downtime_jail_duration, slashDoubleSign: num(slashP.params.slash_fraction_double_sign), slashDowntime: num(slashP.params.slash_fraction_downtime) },
      apr: { value: apr, fromProvisions: apr, fromInflation: inflation * (1 - communityTax) / bondedRatio },
      counts: { total: vals.length, bonded: validators.filter((v) => v.status === "bonded").length, unbonding: validators.filter((v) => v.status === "unbonding").length, unbonded: validators.filter((v) => v.status === "unbonded").length, jailed: validators.filter((v) => v.jailed).length },
      validators,
    };
  }

  async function loadPrice() {
    try {
      const d = await root.TG_LCD.fetchJson("https://api.coingecko.com/api/v3/coins/terra-luna-2?localization=false&tickers=false&community_data=false&developer_data=false", 15000);
      const m = d.market_data;
      return { source: "CoinGecko", usd: m.current_price.usd, change24h: m.price_change_percentage_24h, change7d: m.price_change_percentage_7d, change30d: m.price_change_percentage_30d, marketCap: m.market_cap.usd, volume24h: m.total_volume.usd, high24h: m.high_24h && m.high_24h.usd, low24h: m.low_24h && m.low_24h.usd, circulating: m.circulating_supply, rank: d.market_cap_rank, updatedAt: m.last_updated };
    } catch (e) { S.priceError = "CoinGecko: " + e.message; }
    try {
      const d = await root.TG_LCD.fetchJson("https://api.coinpaprika.com/v1/tickers/luna-terra-v2", 15000);
      const q = d.quotes.USD;
      return { source: "CoinPaprika", usd: q.price, change24h: q.percent_change_24h, change7d: q.percent_change_7d, change30d: q.percent_change_30d, marketCap: q.market_cap, volume24h: q.volume_24h, high24h: null, low24h: null, circulating: null, rank: d.rank, updatedAt: d.last_updated };
    } catch (e) { S.priceError = (S.priceError || "") + " CoinPaprika: " + e.message; }
    return null;
  }

  async function loadJson(path) {
    const r = await fetch(path + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function refresh(first) {
    const jobs = [
      loadLive().then((d) => { S.live = d; S.liveError = null; }).catch((e) => { S.liveError = e.message; }),
      loadPrice().then((p) => { if (p) S.price = p; }),
    ];
    if (first || !S.snap) {
      jobs.push(loadJson("data/snapshot.json").then((d) => { S.snap = d; }).catch(() => {}));
      jobs.push(loadJson("data/history.json").then((d) => { S.history = d; }).catch(() => {}));
      jobs.push(loadJson("data/validators-history.json").then((d) => { S.valHist = d; }).catch(() => {}));
    } else {
      jobs.push(loadJson("data/snapshot.json").then((d) => { S.snap = d; }).catch(() => {}));
    }
    await Promise.all(jobs);
    S.loadedAt = new Date();
    renderAll();
  }

  function model() {
    // Live chain data when available; otherwise the hourly snapshot. Snapshot-only extras (IBC, gov, activity) always come from the snapshot.
    const base = S.live || S.snap;
    if (!base) return null;
    const snap = S.snap || {};
    const m = Object.assign({}, base, { ibc: snap.ibc, gov: snap.gov, activity: snap.activity, snapshotAt: snap.generatedAt });
    m.price = S.price || snap.price || null;
    m.isLive = !!S.live;
    return m;
  }

  // ---------- derived ----------
  function bondedList(m) {
    const b = m.validators.filter((v) => v.status === "bonded").sort((a, b) => b.tokens - a.tokens);
    const tot = b.reduce((s, v) => s + v.tokens, 0);
    let cum = 0;
    b.forEach((v, i) => { v.rank = i + 1; v.vp = tot ? v.tokens / tot : 0; cum += v.vp; v.cum = cum; });
    return { list: b, total: tot };
  }
  function nakamoto(list) { for (const v of list) if (v.cum > 1 / 3) return v.rank; return list.length; }
  function rankChanges(m) {
    // Compare with the daily validator sample closest to 7 days ago.
    if (!S.valHist || !S.valHist.days) return null;
    const days = Object.keys(S.valHist.days).sort();
    if (!days.length) return null;
    const target = Date.now() - 7 * 86400e3;
    let best = days[0];
    for (const d of days) if (Math.abs(Date.parse(d) - target) < Math.abs(Date.parse(best) - target)) best = d;
    if (Date.now() - Date.parse(best) < 3 * 86400e3) return null;
    return { day: best, ranks: S.valHist.days[best].ranks || {} };
  }

  // ---------- rendering bits ----------
  function stat(k, v, s, tone, extra) {
    return '<div class="stat ' + (tone || "") + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (s || "") + "</div>" + (extra || "") + "</div>";
  }
  function card(title, body, right, cls2) {
    return '<div class="card ' + (cls2 || "") + '"><h3>' + title + (right ? '<span class="right">' + right + "</span>" : "") + "</h3>" + body + "</div>";
  }
  function legend(items) {
    return '<div class="legend">' + items.map((i) => '<span><i style="background:' + i.color + '"></i>' + i.label + (i.value != null ? ' <b>' + i.value + "</b>" : "") + "</span>").join("") + "</div>";
  }
  const COL = { bonded: "#f2c14e", unbonding: "#f0a43e", community: "#c1121f", liquid: "#5b6475", gold: "#f2c14e", red: "#c1121f", green: "#3ecf8e", blue: "#6aa6ff", purple: "#b06cf0", grey: "#8d939e" };

  function sparkline(vals, color, w, h) {
    vals = vals.filter((v) => v != null && isFinite(v));
    if (vals.length < 2) return "";
    w = w || 120; h = h || 28;
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const X = (i) => (i / (vals.length - 1)) * w;
    const Y = (v) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none"><polyline fill="none" stroke="' + color + '" stroke-width="1.6" points="' + vals.map((v, i) => X(i).toFixed(1) + "," + Y(v).toFixed(1)).join(" ") + '"/></svg>';
  }

  function historyPoints() {
    const h = S.history;
    if (!h || !h.points) return [];
    return h.points.map((p) => ({
      t: Date.parse(p.t), supply: p.supply, bonded: p.bonded, unbonding: p.unbonding, community: p.community,
      liquid: p.supply - p.bonded - p.unbonding - p.community, ratio: p.supply ? p.bonded / p.supply : null,
      active: p.active, nakamoto: p.nakamoto, src: p.src,
    })).sort((a, b) => a.t - b.t);
  }
  function priceSeries() {
    const h = S.history;
    if (!h || !h.price || !h.price.points) return [];
    return h.price.points;
  }
  function priceAt(series, t) {
    if (!series.length) return null;
    let best = series[0];
    for (const p of series) { if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; else if (p[0] > t && p[0] - t > Math.abs(best[0] - t)) break; }
    return Math.abs(best[0] - t) < 2 * 86400e3 ? best[1] : null;
  }

  function trendPoints(range) {
    let pts = historyPoints();
    if (range && range !== "all") {
      const days = { "7d": 7, "30d": 30, "90d": 90 }[range] || 9999;
      const cut = Date.now() - days * 86400e3;
      pts = pts.filter((p) => p.t >= cut);
    }
    return pts;
  }

  // ---------- overview ----------
  function renderOverview(m) {
    const el = $("#tab-overview");
    const p = m.price || {};
    const s = m.supply;
    const { list } = bondedList(m);
    const nak = nakamoto(list);
    const goal = m.mint.params.goalBonded;
    const hp = historyPoints();
    const ps = priceSeries();
    const ratioTone = s.bondedRatio >= goal ? "good" : s.bondedRatio >= goal * 0.5 ? "warn" : "bad";
    const bt = m.block.avgBlockTimeDay || m.block.avgBlockTime1000;
    const top10 = list.slice(0, 10).reduce((a, v) => a + v.vp, 0);
    const ds = list.find((v) => v.op === CFG.deepstateValidator);

    const hero = '<div class="hero-grid">' +
      '<div class="stat price-stat"><div class="k"><i class="dot luna"></i> LUNA price</div><div class="v">' + price(p.usd) + '</div><div class="s"><span class="' + cls(p.change24h) + '">' + pctPts(p.change24h) + ' 24h</span> · <span class="' + cls(p.change7d) + '">' + pctPts(p.change7d) + ' 7d</span> · <span class="' + cls(p.change30d) + '">' + pctPts(p.change30d) + ' 30d</span></div>' + sparkline(ps.slice(-168).map((x) => x[1]), p.change7d >= 0 ? COL.green : "#f0635f", 160, 30) + "</div>" +
      stat("Market cap", F.usd(p.marketCap), (p.rank ? "Rank #" + p.rank + " · " : "") + (p.circulating ? lunaAmt(p.circulating) + " circulating" : esc(p.source || ""))) +
      stat("Total supply", lunaAmt(s.total) + ' <small>LUNA</small>', F.num(s.total) + " on-chain", "", sparkline(hp.map((x) => x.supply), COL.gold)) +
      stat("Community pool", lunaAmt(s.community) + ' <small>LUNA</small>', pctf(s.community / s.total, 1) + " of supply" + (p.usd ? " · " + F.usd(s.community * p.usd) : "")) +
      stat("Bonded", lunaAmt(s.bonded) + ' <small>LUNA</small>', '<b class="' + (ratioTone === "good" ? "up" : ratioTone === "warn" ? "warn" : "down") + '">' + pctf(s.bondedRatio, 1) + '</b> of supply · goal ' + pctf(goal, 0), "", '<div class="mini-bar"><i style="width:' + Math.min(100, s.bondedRatio * 100) + '%"></i><b style="left:' + goal * 100 + '%"></b></div>') +
      stat("Staking APR", pctf(m.apr.value, 1), "Provisions × (1 − tax) ÷ bonded", "good", '<div class="s tiny">tax ' + pctf(m.distribution.communityTax, 0) + "</div>") +
      stat("Inflation", pctf(m.mint.inflation, 2), "Fixed band " + pctf(m.mint.params.inflationMin, 0) + "–" + pctf(m.mint.params.inflationMax, 0) + " · " + lunaAmt(m.mint.annualProvisions) + "/yr") +
      stat("Block", "#" + F.num(m.block.height), (bt ? bt.toFixed(2) + " s avg block · " : "") + F.utc(m.block.time, { seconds: true }).replace(/^\d+ \w+ \d+ /, "")) +
      "</div>";

    const priceCard = card("LUNA price", '<div id="priceChart" class="price-chart"></div>', (S.history && S.history.price ? esc(S.history.price.source) : "") + " · USD");

    const parts = [
      { label: "Bonded", value: s.bonded, color: COL.bonded, text: lunaAmt(s.bonded) },
      { label: "Unbonding", value: s.unbonding, color: COL.unbonding, text: lunaAmt(s.unbonding) },
      { label: "Community pool", value: s.community, color: COL.community, text: lunaAmt(s.community) },
      { label: "Liquid / other", value: Math.max(0, s.liquid), color: COL.liquid, text: lunaAmt(s.liquid) },
    ];
    const supplyCard = card("Supply split", '<div class="donut-row">' + root.LC.donut(parts, { centre: lunaAmt(s.total), sub: "LUNA", size: 180 }) +
      '<div class="bucket-list">' + parts.map((x) => '<div class="bucket"><i style="background:' + x.color + '"></i><span>' + x.label + '</span><b>' + lunaAmt(x.value) + '</b><em>' + pctf(x.value / s.total, 1) + "</em></div>").join("") +
      '<div class="stack-bar">' + parts.map((x) => '<i style="width:' + (x.value / s.total * 100).toFixed(2) + "%;background:" + x.color + '" title="' + x.label + '"></i>').join("") + "</div></div></div>", '<a href="#supply">Trends →</a>');

    const setCard = card("Bonded set", '<div class="set-grid"><div class="set-kpis">' +
      '<div><span class="k">Active</span><b>' + m.counts.bonded + '</b><small>of max ' + m.staking.maxValidators + "</small></div>" +
      '<div><span class="k">Nakamoto</span><b>' + nak + '</b><small>to pass 33.4%</small></div>' +
      '<div><span class="k">Top 10</span><b>' + pctf(top10, 1) + '</b><small>of voting power</small></div>' +
      '<div><span class="k">Jailed</span><b>' + m.counts.jailed + '</b><small>' + m.counts.unbonding + " leaving · " + m.counts.unbonded + " out</small></div>" +
      (ds ? '<div class="ds-kpi"><span class="k">DeepState</span><b>#' + ds.rank + '</b><small>' + pctf(ds.vp, 2) + ' · <a href="' + CFG.deepstateUrl + '">dashboard ↗</a></small></div>' : "") +
      '</div><div class="set-chart">' + root.LC.cumulative(list.map((v) => v.vp), { names: list.map((v) => v.moniker), width: 560, height: 220 }).svg + "</div></div>", '<a href="#validators">All validators →</a>');

    const trend = trendCard("all", true);

    // signals
    const sig = [];
    sig.push({ tone: ratioTone, k: "Bonded ratio", v: pctf(s.bondedRatio, 1), s: "Target " + pctf(goal, 0) + " · " + lunaAmt(Math.max(0, goal * s.total - s.bonded)) + " LUNA short" });
    sig.push({ tone: nak >= 7 ? "good" : nak >= 4 ? "warn" : "bad", k: "Nakamoto coefficient", v: String(nak), s: "Validators needed to halt the chain" });
    const lowUp = list.filter((v) => v.uptime != null && v.uptime < 0.95);
    sig.push({ tone: lowUp.length ? "warn" : "good", k: "Validator uptime", v: lowUp.length ? lowUp.length + " below 95%" : "All ≥ 95%", s: "Missed blocks in the last " + F.num(m.slashing.signedBlocksWindow) });
    if (hp.length > 8) {
      const wk = hp.filter((x) => x.t >= Date.now() - 7 * 86400e3);
      if (wk.length > 1) {
        const d = wk[wk.length - 1].bonded / wk[0].bonded - 1;
        sig.push({ tone: d >= 0 ? "good" : d > -0.05 ? "warn" : "bad", k: "Bonded 7d change", v: pctPts(d * 100, 1), s: lunaAmt(wk[0].bonded) + " → " + lunaAmt(wk[wk.length - 1].bonded) + " LUNA" });
      }
    }
    const signals = '<div class="signals">' + sig.map((x) => '<div class="signal ' + x.tone + '"><span class="k">' + x.k + '</span><b>' + x.v + '</b><small>' + x.s + "</small></div>").join("") + "</div>";

    el.innerHTML = hero + signals + '<div class="grid-2 price-supply">' + priceCard + supplyCard + "</div>" + setCard + trend + '<div id="overviewExtras" class="extras-stack"></div>';
    mountPriceChart();
  }

  function mountPriceChart() {
    const box = $("#priceChart");
    if (!box) return;
    const ps = priceSeries();
    if (!ps.length) { box.innerHTML = '<div class="empty">Price history unavailable.</div>'; return; }
    S.priceChart = root.LC_PRICE.create(box, ps, { range: S.priceRange });
  }

  function trendCard(range, compact) {
    const pts = trendPoints(range);
    const ps = priceSeries();
    const withPrice = pts.map((x) => Object.assign({}, x, { price: priceAt(ps, x.t) }));
    const tip = (x) => F.utc(new Date(x.t).toISOString()) + (x.src === "archive" ? " · archive" : "") + "\nSupply " + lunaAmt(x.supply) + "\nBonded " + lunaAmt(x.bonded) + " (" + pctf(x.ratio, 1) + ")\nUnbonding " + lunaAmt(x.unbonding) + (x.price ? "\nPrice $" + x.price.toFixed(5) : "");
    const chart = root.LC.timeSeries(withPrice, [
      { key: "supply", label: "Total supply", color: "#d6d9df" },
      { key: "bonded", label: "Bonded", color: COL.bonded },
      { key: "price", label: "Price (right)", color: "#6aa6ff", axis: "r", width: 1.4 },
    ], { width: 900, height: compact ? 230 : 280, lfmt: (v) => lunaAmt(v, 2), rfmt: (v) => "$" + v.toFixed(3), tip, aria: "Supply and bonded LUNA over time" });
    const first = pts[0], last = pts[pts.length - 1];
    const summary = first && last ? '<div class="trend-sum">' +
      '<span><i class="muted">Since ' + F.utc(new Date(first.t).toISOString(), { dateOnly: true }) + '</i></span>' +
      '<span><i class="sw" style="background:#d6d9df"></i>Supply <b class="' + cls(last.supply - first.supply) + '">' + pctPts((last.supply / first.supply - 1) * 100, 1) + "</b></span>" +
      '<span><i class="sw" style="background:' + COL.bonded + '"></i>Bonded <b class="' + cls(last.bonded - first.bonded) + '">' + pctPts((last.bonded / first.bonded - 1) * 100, 1) + "</b></span>" +
      '<span><i class="sw" style="background:#6aa6ff"></i>Price</span>' +
      '<span class="muted small">Daily archive samples to ' + F.utc(new Date(last.t).toISOString(), { dateOnly: true }) + ", then hourly</span></div>" : "";
    const ranges = '<span class="seg small-seg">' + ["7d", "30d", "all"].map((r) => '<button type="button" data-trend="' + r + '" class="' + ((range || "all") === r ? "on" : "") + '">' + (r === "all" ? "All" : r) + "</button>").join("") + "</span>";
    return card("Supply &amp; bonded trend", summary + chart, ranges, "trend-card");
  }

  // ---------- validators ----------
  function renderValidators(m) {
    const el = $("#tab-validators");
    const { list, total } = bondedList(m);
    const nak = nakamoto(list);
    const rc = rankChanges(m);
    const comms = list.map((v) => v.commission).sort((a, b) => a - b);
    const median = comms.length ? (comms.length % 2 ? comms[(comms.length - 1) / 2] : (comms[comms.length / 2 - 1] + comms[comms.length / 2]) / 2) : null;
    const minC = comms[0];
    const top1 = list[0];
    const ups = list.filter((v) => v.uptime != null);
    const avgUp = ups.length ? ups.reduce((a, v) => a + v.uptime, 0) / ups.length : null;

    const kpis = '<div class="stats six">' +
      stat("Active validators", m.counts.bonded, "Max set " + m.staking.maxValidators) +
      stat("Nakamoto coefficient", nak, "Crosses 33.4% at #" + nak, nak >= 7 ? "good" : nak >= 4 ? "warn" : "bad") +
      stat("Largest validator", top1 ? pctf(top1.vp, 1) : "—", top1 ? esc(top1.moniker.trim()) : "") +
      stat("Top 10 power", pctf(list.slice(0, 10).reduce((a, v) => a + v.vp, 0), 1), "Top 20: " + pctf(list.slice(0, 20).reduce((a, v) => a + v.vp, 0), 1)) +
      stat("Median commission", pctf(median, 1), "Min " + pctf(minC, 1) + " · floor " + pctf(m.staking.minCommission, 0)) +
      stat("Jailed / inactive", m.counts.jailed + ' <small>jailed</small>', m.counts.unbonding + " unbonding · " + m.counts.unbonded + " unbonded · avg uptime " + pctf(avgUp, 2)) +
      "</div>";

    const cum = card("Voting power distribution", root.LC.cumulative(list.map((v) => v.vp), { names: list.map((v) => v.moniker.trim()), width: 640, height: 260 }).svg +
      legend([{ color: "rgba(242,193,78,0.55)", label: "Each validator's share" }, { color: "#f2c14e", label: "Cumulative" }, { color: "#e0242f", label: "33.4% halt line" }]), "by rank");

    const top = list.slice(0, 15).map((v) => ({ rank: v.rank, label: v.moniker.trim(), value: v.vp, text: pctf(v.vp, 2), color: v.op === CFG.deepstateValidator ? COL.red : COL.gold, highlight: v.op === CFG.deepstateValidator, tag: v.op === CFG.deepstateValidator ? "◆" : "", title: "#" + v.rank + " " + v.moniker.trim() + ": " + pctf(v.vp, 2) + " · " + lunaAmt(v.tokens) + " LUNA · commission " + pctf(v.commission, 1) }));
    const ds = list.find((v) => v.op === CFG.deepstateValidator);
    if (ds && ds.rank > 15) top.push({ rank: ds.rank, label: ds.moniker.trim(), value: ds.vp, text: pctf(ds.vp, 2), color: COL.red, highlight: true, title: "DeepState" });
    const topCard = card("Top validators", root.LC.hbars(top, { width: 640, labelW: 210, valW: 64, maxChars: 26, aria: "Top validators by voting power" }), "share of bonded");

    const buckets = [
      { label: "5%", test: (c) => c <= 0.0501 },
      { label: "5–7.5%", test: (c) => c > 0.0501 && c <= 0.0751 },
      { label: "7.5–10%", test: (c) => c > 0.0751 && c <= 0.1001 },
      { label: "10–15%", test: (c) => c > 0.1001 && c <= 0.1501 },
      { label: "15–20%", test: (c) => c > 0.1501 && c <= 0.2001 },
      { label: "> 20%", test: (c) => c > 0.2001 },
    ];
    const rows = buckets.map((b) => { const vs = list.filter((v) => b.test(v.commission)); return { label: b.label, value: vs.length, text: vs.length, color: vs.length ? "#c9a24a" : "#333", title: b.label + ": " + vs.length + " validators · " + pctf(vs.reduce((a, v) => a + v.vp, 0), 1) + " of power" }; });
    const commCard = card("Commission distribution", root.LC.vbars(rows, { width: 520, height: 220, aria: "Commission distribution" }) + '<div class="muted small center">Bonded validators by commission rate · hover for voting-power share</div>', "bonded set");

    // status donut
    const st = [
      { label: "Bonded", value: m.counts.bonded, color: COL.green },
      { label: "Unbonding", value: m.counts.unbonding, color: COL.unbonding },
      { label: "Unbonded", value: m.counts.unbonded, color: COL.liquid },
    ];
    const statusCard = card("Validator status", '<div class="donut-row small-donut">' + root.LC.donut(st, { centre: String(m.counts.total), sub: "registered", size: 150, stroke: 18 }) +
      '<div class="bucket-list">' + st.map((x) => '<div class="bucket"><i style="background:' + x.color + '"></i><span>' + x.label + '</span><b>' + x.value + "</b></div>").join("") +
      '<div class="bucket"><i style="background:#f0635f"></i><span>Jailed</span><b>' + m.counts.jailed + "</b></div>" +
      '<div class="bucket"><i style="background:#b06cf0"></i><span>Tombstoned</span><b>' + m.validators.filter((v) => v.tombstoned).length + "</b></div></div></div>");

    el.innerHTML = kpis + '<div class="grid-2">' + cum + topCard + '</div><div class="grid-2">' + commCard + statusCard + "</div>" + tableCard(m, list, rc);
    bindTable(m);
  }

  function tableCard(m, list, rc) {
    return card("Validators", '<div class="tbl-tools"><div class="seg" id="valFilter">' +
      [["bonded", "Bonded"], ["inactive", "Inactive"], ["jailed", "Jailed"], ["all", "All"]].map((f) => '<button type="button" data-filter="' + f[0] + '" class="' + (S.filter === f[0] ? "on" : "") + '">' + f[1] + "</button>").join("") +
      '</div><input type="search" id="valSearch" placeholder="Search moniker" value="' + esc(S.search) + '" aria-label="Search validators" />' +
      (rc ? '<span class="muted small">Δ rank vs ' + F.utc(rc.day + "T00:00:00Z", { dateOnly: true }) + "</span>" : "") +
      '</div><div class="tbl-wrap" id="valTable">' + tableHtml(m, rc) + "</div>", '<span id="valCount"></span>');
  }

  function tableHtml(m, rc) {
    rc = rc === undefined ? rankChanges(m) : rc;
    const { list } = bondedList(m);
    const bondedMap = new Map(list.map((v) => [v.op, v]));
    let rows = m.validators.map((v) => Object.assign({}, v, bondedMap.get(v.op) || { rank: null, vp: 0, cum: null }));
    if (S.filter === "bonded") rows = rows.filter((v) => v.status === "bonded");
    else if (S.filter === "inactive") rows = rows.filter((v) => v.status !== "bonded");
    else if (S.filter === "jailed") rows = rows.filter((v) => v.jailed);
    if (S.search) { const q = S.search.toLowerCase(); rows = rows.filter((v) => v.moniker.toLowerCase().includes(q) || v.op.includes(q)); }
    const k = S.sort.key, dir = S.sort.dir;
    const val = (v) => {
      if (k === "rank") return v.rank == null ? 1e9 + (v.status === "unbonding" ? 0 : 1e6) - v.tokens / 1e12 : v.rank;
      if (k === "moniker") return v.moniker.trim().toLowerCase();
      if (k === "tokens") return v.tokens;
      if (k === "vp") return v.status === "bonded" ? v.vp : -1;
      if (k === "cum") return v.cum == null ? 2 : v.cum;
      if (k === "commission") return v.commission;
      if (k === "uptime") return v.uptime == null ? -1 : v.uptime;
      if (k === "change") { const p = rc && rc.ranks[v.op]; return p && v.rank ? p[0] - v.rank : -999; }
      return 0;
    };
    rows.sort((a, b) => { const x = val(a), y = val(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
    const cnt = $("#valCount"); if (cnt) cnt.textContent = rows.length + " shown";
    const th = (key, label, cl) => '<th class="' + (cl || "") + (S.sort.key === key ? " sorted" : "") + '" data-sort="' + key + '" tabindex="0">' + label + (S.sort.key === key ? (dir > 0 ? " ▲" : " ▼") : "") + "</th>";
    let h = '<table class="vtable"><thead><tr>' + th("rank", "#") + th("moniker", "Validator") + th("tokens", "Stake (LUNA)", "n") + th("vp", "VP", "n") + '<th class="barcol"></th>' + th("cum", "Cumul.", "n") + th("commission", "Comm.", "n") + th("uptime", "Uptime", "n") + (rc ? th("change", "Δ 7d", "n") : "") + "<th>Status</th></tr></thead><tbody>";
    const maxVp = list.length ? list[0].vp : 1;
    for (const v of rows) {
      const isDs = v.op === CFG.deepstateValidator;
      let ch = "";
      if (rc) {
        const p = rc.ranks[v.op];
        if (v.rank == null) ch = '<span class="muted">—</span>';
        else if (!p) ch = '<span class="chip new">new</span>';
        else { const d = p[0] - v.rank; ch = d > 0 ? '<span class="up">▲' + d + "</span>" : d < 0 ? '<span class="down">▼' + -d + "</span>" : '<span class="muted">·</span>'; }
      }
      const up = v.uptime;
      const upTone = up == null ? "" : up >= 0.95 ? "up" : up >= 0.5 ? "warn" : "down";
      const status = v.jailed ? '<span class="chip rejected">jailed</span>' : v.status === "bonded" ? '<span class="chip passed">bonded</span>' : '<span class="chip">' + v.status + "</span>";
      h += '<tr class="' + (isDs ? "ds-row" : "") + '">' +
        '<td class="rk">' + (v.rank == null ? "—" : v.rank) + "</td>" +
        '<td class="mono-cell"><a href="' + (isDs ? CFG.deepstateUrl : C.explorerValidator + v.op) + '" title="' + esc(v.op) + '">' + esc(v.moniker.trim()) + "</a>" + (isDs ? ' <a class="ds-tag" href="' + CFG.deepstateUrl + '">DeepState ↗</a>' : "") + "</td>" +
        '<td class="n">' + F.num(v.tokens) + "</td>" +
        '<td class="n">' + (v.status === "bonded" ? pctf(v.vp, 2) : "—") + "</td>" +
        '<td class="barcol">' + (v.status === "bonded" ? '<span class="vpbar"><i style="width:' + (v.vp / maxVp * 100).toFixed(1) + "%;background:" + (isDs ? COL.red : COL.gold) + '"></i></span>' : "") + "</td>" +
        '<td class="n">' + (v.cum == null ? "—" : pctf(v.cum, 1)) + "</td>" +
        '<td class="n">' + pctf(v.commission, 1) + "</td>" +
        '<td class="n ' + upTone + '" title="' + (v.missed == null ? "" : v.missed + " missed") + '">' + (v.status === "bonded" && up != null ? pctf(up, 2) : up != null && v.missed ? pctf(up, 2) : "—") + "</td>" +
        (rc ? '<td class="n">' + ch + "</td>" : "") +
        "<td>" + status + "</td></tr>";
    }
    return h + "</tbody></table>";
  }

  function bindTable(m) {
    const f = $("#valFilter");
    if (f) f.addEventListener("click", (e) => { const b = e.target.closest("[data-filter]"); if (!b) return; S.filter = b.dataset.filter; $$("#valFilter button").forEach((x) => x.classList.toggle("on", x === b)); $("#valTable").innerHTML = tableHtml(m); });
    const s = $("#valSearch");
    if (s) s.addEventListener("input", () => { S.search = s.value; $("#valTable").innerHTML = tableHtml(m); });
    const t = $("#valTable");
    if (t) t.addEventListener("click", (e) => {
      const th = e.target.closest("th[data-sort]"); if (!th) return;
      const key = th.dataset.sort;
      if (S.sort.key === key) S.sort.dir *= -1; else S.sort = { key, dir: key === "moniker" ? 1 : key === "rank" || key === "cum" ? 1 : -1 };
      t.innerHTML = tableHtml(m);
    });
  }

  // ---------- supply ----------
  function renderSupply(m) {
    const el = $("#tab-supply");
    const s = m.supply, p = m.price || {};
    const goal = m.mint.params.goalBonded;
    const parts = [
      { label: "Bonded", value: s.bonded, color: COL.bonded },
      { label: "Unbonding", value: s.unbonding, color: COL.unbonding },
      { label: "Community pool", value: s.community, color: COL.community },
      { label: "Liquid / other", value: Math.max(0, s.liquid), color: COL.liquid },
    ];
    const hp = historyPoints();
    const first = hp[0];
    const kpis = '<div class="stats six">' +
      stat("Total supply", lunaAmt(s.total), F.num(s.total) + " LUNA") +
      parts.map((x) => stat(x.label, lunaAmt(x.value), pctf(x.value / s.total, 1) + " of supply" + (p.usd ? " · " + F.usd(x.value * p.usd) : ""))).join("") +
      stat("Circulating (CoinGecko)", p.circulating ? lunaAmt(p.circulating) : "—", p.circulating ? pctf(p.circulating / s.total, 1) + " of supply" : "") +
      "</div>";
    const split = card("Where LUNA sits", '<div class="stack-bar big">' + parts.map((x) => '<i style="width:' + (x.value / s.total * 100).toFixed(2) + "%;background:" + x.color + '" title="' + x.label + ": " + pctf(x.value / s.total, 1) + '"><span>' + (x.value / s.total > 0.07 ? pctf(x.value / s.total, 1) : "") + "</span></i>").join("") + "</div>" +
      '<div class="bucket-grid">' + parts.map((x) => '<div class="bucket"><i style="background:' + x.color + '"></i><span>' + x.label + '</span><b>' + F.num(x.value) + '</b><em>' + pctf(x.value / s.total, 1) + "</em></div>").join("") + "</div>" +
      '<div class="muted small">Bonded and unbonding from the staking pool; community pool from the distribution module; liquid / other is the rest of total supply.</div>');
    const gaugeTone = s.bondedRatio >= goal ? COL.green : s.bondedRatio >= goal * 0.5 ? COL.unbonding : "#f0635f";
    const g = card("Bonded ratio vs target", '<div class="gauge-wrap">' + root.LC.gauge(s.bondedRatio, { target: goal, targetLabel: "goal " + pctf(goal, 0), color: gaugeTone, label: pctf(s.bondedRatio, 1), sub: "bonded", aria: "Bonded ratio gauge" }) +
      '<div class="gauge-side"><div><span class="k">Bonded</span><b>' + lunaAmt(s.bonded) + '</b></div><div><span class="k">At goal</span><b>' + lunaAmt(goal * s.total) + '</b></div><div><span class="k">Gap</span><b class="' + (s.bondedRatio >= goal ? "up" : "warn") + '">' + lunaAmt(Math.max(0, goal * s.total - s.bonded)) + "</b></div></div></div>");

    const ratioPts = hp.map((x) => x);
    const ratioChart = card("Bonded ratio over time", root.LC.timeSeries(ratioPts, [{ key: "ratio", label: "Bonded ratio", color: COL.bonded, type: "area" }], { width: 640, height: 230, pct: true, lfmt: (v) => (v * 100).toFixed(0) + "%", refs: [{ value: goal, label: "goal " + pctf(goal, 0), color: "#fff" }], tip: (x) => F.utc(new Date(x.t).toISOString()) + "\nBonded ratio " + pctf(x.ratio, 2) + "\nActive validators " + (x.active == null ? "—" : x.active) }));
    const bucketsTrend = card("Supply buckets over time", root.LC.timeSeries(hp, [
      { key: "bonded", label: "Bonded", color: COL.bonded },
      { key: "unbonding", label: "Unbonding", color: COL.unbonding },
      { key: "community", label: "Community pool", color: "#e0242f" },
      { key: "liquid", label: "Liquid / other", color: "#9aa1ad" },
    ], { width: 640, height: 230, lfmt: (v) => lunaAmt(v, 2), tip: (x) => F.utc(new Date(x.t).toISOString()) + "\nBonded " + lunaAmt(x.bonded) + "\nUnbonding " + lunaAmt(x.unbonding) + "\nCommunity " + lunaAmt(x.community) + "\nLiquid " + lunaAmt(x.liquid) }) +
      legend([{ color: COL.bonded, label: "Bonded" }, { color: COL.unbonding, label: "Unbonding" }, { color: "#e0242f", label: "Community pool" }, { color: "#9aa1ad", label: "Liquid / other" }]));
    const setTrend = card("Active validators &amp; Nakamoto", root.LC.timeSeries(hp, [{ key: "active", label: "Active validators", color: COL.green }, { key: "nakamoto", label: "Nakamoto", color: "#e0242f" }], { width: 640, height: 200, zeroBase: true, lfmt: (v) => String(Math.round(v)), tip: (x) => F.utc(new Date(x.t).toISOString()) + "\nActive " + x.active + "\nNakamoto " + x.nakamoto }) +
      legend([{ color: COL.green, label: "Active validators" }, { color: "#e0242f", label: "Nakamoto coefficient" }]));

    let changes = "";
    if (first && hp.length > 1) {
      const last = hp[hp.length - 1];
      const rows = [["Total supply", "supply"], ["Bonded", "bonded"], ["Unbonding", "unbonding"], ["Community pool", "community"], ["Liquid / other", "liquid"]].map(([lab, k]) => {
        const d = last[k] - first[k];
        return '<div class="chg-row"><span>' + lab + '</span><b>' + lunaAmt(first[k]) + '</b><i>→</i><b>' + lunaAmt(last[k]) + '</b><em class="' + (k === "supply" ? "" : cls(d)) + '">' + (d >= 0 ? "+" : "") + lunaAmt(d) + " · " + pctPts((last[k] / first[k] - 1) * 100, 1) + "</em></div>";
      }).join("");
      changes = card("Change since " + F.utc(new Date(first.t).toISOString(), { dateOnly: true }), '<div class="chg">' + rows + "</div>");
    }
    el.innerHTML = kpis + '<div class="grid-2 sup-top">' + split + g + "</div>" + trendCard(S.trendRange, false) + '<div class="grid-2">' + ratioChart + bucketsTrend + "</div>" + '<div class="grid-2">' + setTrend + changes + "</div>";
  }

  // ---------- network ----------
  function renderNetwork(m) {
    const el = $("#tab-network");
    const mp = m.mint.params;
    const apr = m.apr;
    const s = m.supply;
    const infl = card("Inflation &amp; staking APR", '<div class="apr-flow">' +
      '<div class="apr-step"><span class="k">Inflation</span><b>' + pctf(m.mint.inflation, 2) + "</b><small>mint params</small></div><div class='apr-op'>×</div>" +
      '<div class="apr-step"><span class="k">Annual provisions</span><b>' + lunaAmt(m.mint.annualProvisions) + "</b><small>LUNA / yr</small></div><div class='apr-op'>÷</div>" +
      '<div class="apr-step"><span class="k">Bonded</span><b>' + lunaAmt(s.bonded) + "</b><small>" + pctf(s.bondedRatio, 1) + " of supply</small></div><div class='apr-op'>=</div>" +
      '<div class="apr-step result"><span class="k">Staking APR</span><b>' + pctf(apr.value, 2) + "</b><small>before commission</small></div></div>" +
      '<div class="formula muted small">APR = annual provisions × (1 − community tax ' + pctf(m.distribution.communityTax, 0) + ") ÷ bonded LUNA. Cross-check: inflation × (1 − tax) ÷ bonded ratio = " + pctf(apr.fromInflation, 2) + ". Rewards compound only if restaked.</div>" +
      '<div class="params four">' +
      param("Inflation min / max", pctf(mp.inflationMin, 1) + " / " + pctf(mp.inflationMax, 1)) +
      param("Rate change", pctf(mp.inflationRateChange, 1)) +
      param("Goal bonded", pctf(mp.goalBonded, 0)) +
      param("Blocks / year", F.num(mp.blocksPerYear)) +
      "</div>");

    const sp = m.staking, sl = m.slashing;
    const staking = card("Staking &amp; slashing params", '<div class="params four">' +
      param("Unbonding", F.duration(parseInt(sp.unbondingTime, 10))) +
      param("Max validators", sp.maxValidators) +
      param("Min commission", pctf(sp.minCommission, 1)) +
      param("Community tax", pctf(m.distribution.communityTax, 1)) +
      param("Signed blocks window", F.num(sl.signedBlocksWindow)) +
      param("Min signed / window", pctf(sl.minSignedPerWindow, 0)) +
      param("Downtime jail", fmtDur(parseInt(sl.downtimeJail, 10))) +
      param("Slash downtime", pctf(sl.slashDowntime, 2)) +
      param("Slash double sign", pctf(sl.slashDoubleSign, 1)) +
      param("Avg block (24h)", m.block.avgBlockTimeDay ? m.block.avgBlockTimeDay.toFixed(2) + " s" : "—") +
      param("Avg block (1000)", m.block.avgBlockTime1000 ? m.block.avgBlockTime1000.toFixed(2) + " s" : "—") +
      param("Block height", "#" + F.num(m.block.height)) +
      "</div>");

    const ib = m.ibc;
    let ibcCard = "";
    if (ib) {
      const bs = ib.byState || {};
      const states = [["STATE_OPEN", "Open", COL.green], ["STATE_TRYOPEN", "Try-open", COL.unbonding], ["STATE_INIT", "Init", COL.blue], ["STATE_CLOSED", "Closed", "#f0635f"]];
      const ports = Object.entries(ib.openByPort || {}).sort((a, b) => b[1] - a[1]);
      const portGroups = {};
      for (const [k, v] of ports) { const g = k === "transfer" ? "ICS-20 transfer" : k.startsWith("wasm.") ? "CosmWasm (ICA / IBC hooks)" : k === "icahost" ? "ICA host" : k === "icacontroller" ? "ICA controller" : k; portGroups[g] = (portGroups[g] || 0) + v; }
      ibcCard = card("IBC", '<div class="stack-bar big">' + states.map(([k, lab, col]) => '<i style="width:' + ((bs[k] || 0) / ib.channels * 100).toFixed(2) + "%;background:" + col + '" title="' + lab + ": " + (bs[k] || 0) + '"></i>').join("") + "</div>" +
        '<div class="bucket-grid">' + states.map(([k, lab, col]) => '<div class="bucket"><i style="background:' + col + '"></i><span>' + lab + " channels</span><b>" + (bs[k] || 0) + "</b></div>").join("") +
        '<div class="bucket"><i style="background:#9aa1ad"></i><span>Connections</span><b>' + (ib.connections == null ? "—" : ib.connections) + "</b></div>" +
        '<div class="bucket"><i style="background:#9aa1ad"></i><span>IBC denoms</span><b>' + (ib.denomTraces == null ? "—" : ib.denomTraces) + "</b></div></div>" +
        '<div class="port-list">' + Object.entries(portGroups).sort((a, b) => b[1] - a[1]).map(([k, v]) => '<span class="chip">' + esc(k) + " <b>" + v + "</b></span>").join("") + "</div>", ib.channels + " channels");
    }
    const act = m.activity;
    const actCard = card("Chain activity", '<div class="params three">' +
      param("Txs / block", act && act.perBlock != null ? act.perBlock.toFixed(2) : "—") +
      param("Txs in last " + (act ? act.span : 300) + " blocks", act ? F.num(act.txs) : "—") +
      param("Est. txs / day", act && act.perBlock != null && m.block.avgBlockTimeDay ? F.num(act.perBlock * 86400 / m.block.avgBlockTimeDay) : "—") +
      "</div>" + (m.snapshotAt ? '<div class="muted small">From the hourly snapshot, ' + F.utc(m.snapshotAt) + "</div>" : ""));

    const g = m.gov;
    let govCard = "";
    if (g) {
      const gp = g.params || {};
      const row = (p) => {
        const t = p.tally; const tot = t ? t.yes + t.no + t.abstain + t.veto : 0;
        const seg = (v, c) => (tot ? '<i style="width:' + (v / tot * 100).toFixed(2) + "%;background:" + c + '"></i>' : "");
        return '<div class="gov-row"><a class="pid" href="' + C.explorerProposal + p.id + '">#' + p.id + '</a><span class="gov-title">' + esc(p.title) + '</span><span class="chip ' + esc(p.status) + '">' + esc(p.status.replace("_", " ")) + '</span>' +
          '<span class="gov-bar">' + (t ? seg(t.yes, COL.green) + seg(t.no, "#f0635f") + seg(t.veto, COL.purple) + seg(t.abstain, "#7d8799") : "") + "</span>" +
          '<span class="gov-yes">' + (tot ? pctf(t.yes / tot, 0) + " yes" : "") + '</span><span class="muted small">' + F.utc(p.end, { dateOnly: true }) + "</span></div>";
      };
      govCard = card("Governance", (g.open.length ? '<div class="gov-open">' + g.open.map(row).join("") + "</div>" : '<div class="gov-none"><span class="chip passed">No vote open</span></div>') +
        '<div class="gov-list">' + g.recent.slice(0, 5).map(row).join("") + "</div>" +
        '<div class="params four">' + param("Quorum", pctf(gp.quorum, 0)) + param("Pass threshold", pctf(gp.threshold, 0)) + param("Veto line", pctf(gp.veto, 1)) + param("Voting period", gp.votingPeriod ? F.duration(parseInt(gp.votingPeriod, 10)) : "—") + param("Min deposit", gp.minDeposit != null ? lunaAmt(gp.minDeposit) + " LUNA" : "—") + param("Expedited deposit", gp.expeditedMinDeposit != null ? lunaAmt(gp.expeditedMinDeposit) + " LUNA" : "—") + "</div>",
        '<a href="' + CFG.governanceUrl + '">Governance tracker ↗</a>');
    }
    el.innerHTML = '<div class="grid-2">' + infl + staking + '</div><div class="grid-2">' + ibcCard + actCard + "</div>" + govCard;
  }
  function param(k, v) { return '<div class="param"><div class="k">' + k + '</div><div class="v">' + v + "</div></div>"; }

  // ---------- shell ----------
  function renderStatus(m) {
    const st = $("#topStatus");
    const txt = $("#topStatusText");
    st.classList.remove("stale", "err");
    const banner = $("#banner");
    banner.hidden = true;
    if (!m) {
      st.classList.add("err"); txt.textContent = "No data";
      banner.hidden = false; banner.className = "banner err"; banner.textContent = "Could not load chain data. Retrying every minute.";
      return;
    }
    const blockAge = (Date.now() - Date.parse(m.block.time)) / 1000;
    if (!m.isLive) {
      st.classList.add("stale");
      txt.textContent = "Snapshot · " + F.utc(m.generatedAt);
      banner.hidden = false; banner.className = "banner";
      banner.textContent = "Live LCD queries failed, showing the hourly snapshot from " + F.utc(m.generatedAt) + ".";
    } else if (blockAge > 300) {
      st.classList.add("stale");
      txt.textContent = "Stale · block " + F.utc(m.block.time, { seconds: true });
    } else {
      txt.textContent = "Live · #" + F.num(m.block.height) + " · " + F.utc(m.block.time, { seconds: true });
    }
    $("#footerSources").innerHTML = 'Sources: phoenix-1 LCD (' + esc((m.lcd || "").replace("https://", "")) + ') · price ' + esc((m.price && m.price.source) || "unavailable") + ' · history: Polkachu archive + hourly snapshots · <a href="https://github.com/Sidtheslothx42/terra-luna-dashboard">GitHub</a>';
    const h = S.history && S.history.updatedAt;
    $("#footerUpdated").textContent = "Last updated " + F.utc((S.loadedAt || new Date()).toISOString(), { seconds: true }) + (h ? " · history built " + F.utc(h) : "");
  }

  function renderAll() {
    const m = model();
    renderStatus(m);
    if (!m) return;
    renderOverview(m);
    renderValidators(m);
    renderSupply(m);
    renderNetwork(m);
    showTab(S.tab);
    document.dispatchEvent(new Event("luna-rendered"));
    bindTrend();
    tipify();
  }

  function bindTrend() {
    $$("[data-trend]").forEach((b) => b.addEventListener("click", () => {
      S.trendRange = b.dataset.trend;
      const m = model();
      renderOverview(m); renderSupply(m); bindTrend(); tipify();
    }));
  }

  function showTab(tab) {
    if (!["overview", "validators", "supply", "flows", "helper", "defi", "treasury", "moves", "network"].includes(tab)) tab = "overview";
    S.tab = tab;
    $$(".tab").forEach((s) => { s.hidden = s.dataset.tab !== tab; });
    $$(".tabbar a[data-tab]").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
    if (tab === "overview" && S.priceChart) S.priceChart.draw();
    document.dispatchEvent(new Event("tg-tab"));
  }

  function route() {
    const h = (location.hash || "#overview").slice(1).split("/")[0];
    showTab(h);
  }

  // tooltip for trend hover rects
  function tipify() {
    const tip = $("#tip");
    document.querySelectorAll("svg.ts").forEach((svg) => {
      svg.addEventListener("mousemove", (e) => {
        const r = e.target.closest("[data-tip]");
        if (!r) { tip.hidden = true; return; }
        tip.hidden = false;
        tip.textContent = r.dataset.tip;
        tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 14) + "px";
        tip.style.top = e.clientY + 14 + "px";
      });
      svg.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
  }

  window.addEventListener("hashchange", route);
  route();
  refresh(true);
  setInterval(() => refresh(false), CFG.refreshMs);
  root.LUNA_APP = S;
})(typeof window !== "undefined" ? window : this);
