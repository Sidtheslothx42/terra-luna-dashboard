// Builds data/defi.json (community pool / treasury, DefiLlama TVL + DEX volume, stablecoin supply, Astroport token liquidity)
// and data/activity.json (daily tx counts and active accounts from block scans, IBC transfers in/out by counterparty).
// Read-only public queries. Run: node scripts/build-defi.mjs
import fs from "fs";

const LCDS = ["https://terra-rest.publicnode.com", "https://terra-lcd.publicnode.com", "https://terra2-api.meshrpc.com"];
const ARCHIVE = "https://terra-api.polkachu.com";
const dataDir = new URL("../data/", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers, timeoutMs = 40000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: Object.assign({ Accept: "application/json" }, headers || {}) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    if (!res.ok || !json) { const e = new Error("HTTP " + res.status); e.status = res.status; throw e; }
    return json;
  } finally { clearTimeout(t); }
}
async function lcd(path) {
  let last;
  for (const base of LCDS) {
    for (let i = 0; i < 2; i++) {
      try { return await getJson(base + path); } catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) break; await sleep(700); }
    }
  }
  throw last;
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
function readJson(name, fallback) { try { return JSON.parse(fs.readFileSync(new URL(name, dataDir), "utf8")); } catch (e) { return fallback; } }
const dayOf = (iso) => new Date(iso).toISOString().slice(0, 10);

// ---------------- treasury ----------------
async function registry() {
  const map = {};
  try {
    const d = await getJson("https://raw.githubusercontent.com/cosmos/chain-registry/master/terra2/assetlist.json");
    for (const a of d.assets || []) {
      const units = a.denom_units || [];
      const disp = units.find((u) => u.denom === a.display) || units[units.length - 1];
      map[a.base] = { symbol: a.symbol, exponent: disp ? disp.exponent : 6, coingecko: a.coingecko_id || null };
    }
  } catch (e) { console.warn("chain registry failed", e.message); }
  return map;
}
async function denomInfo(denom, reg) {
  const r = reg[denom];
  let trace = null;
  if (denom.startsWith("ibc/")) {
    try { const t = await lcd("/ibc/apps/transfer/v1/denom_traces/" + denom.slice(4)); trace = t.denom_trace; } catch (e) {}
  }
  // Well-known IBC assets missing from the Terra assetlist.
  const KNOWN = {
    "ibc/B3504E092456BA618CC28AC671A71FB08C6CA0FD0BE7C8A5B5A3E2DD933CC9E4": { symbol: "USDC.axl", exponent: 6, coingecko: "usd-coin" },
    "ibc/9B19062D46CAB50361CE9B0A3E6D0A7A53AC9E7CB361F32A73CC733144A9A9E5": { symbol: "USDT", exponent: 6, coingecko: "tether" },
  };
  const k = !r && KNOWN[denom];
  let symbol = (r && r.symbol) || (k && k.symbol);
  let exponent = r ? r.exponent : k ? k.exponent : 6;
  if (!symbol && trace) symbol = trace.base_denom;
  if (!symbol && denom.startsWith("factory/")) symbol = denom.split("/").pop();
  if (!symbol && denom.startsWith("cw20:")) symbol = "CW20";
  if (!symbol) symbol = denom;
  let kind = denom === "uluna" ? "native" : denom.startsWith("ibc/") ? "IBC" : denom.startsWith("factory/") ? "tokenfactory" : denom.startsWith("cw20:") ? "CW20" : "other";
  return { denom, symbol, exponent, kind, trace: trace ? { path: trace.path, baseDenom: trace.base_denom } : null, coingecko: (r && r.coingecko) || (k && k.coingecko) || null };
}
const STABLES = new Set(["USDC", "USDC.axl", "USDC.n", "USDC.inj", "USDC.nbl", "USDT", "USDt", "USDT.axl", "axlUSDC"]);

async function prices(ids) {
  const out = {};
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return out;
  try {
    const d = await getJson("https://api.coingecko.com/api/v3/simple/price?ids=" + list.join(",") + "&vs_currencies=usd");
    for (const k of Object.keys(d)) out[k] = d[k].usd;
  } catch (e) { console.warn("coingecko simple price failed", e.message); }
  return out;
}

async function treasury(history) {
  const reg = await registry();
  const cp = await lcd("/cosmos/distribution/v1beta1/community_pool");
  const coins = (cp.pool || []).filter((c) => Number(c.amount) > 0);
  const infos = await pool(coins, 4, (c) => denomInfo(c.denom, reg));
  const lunaPx = history && history.price && history.price.points.length ? history.price.points[history.price.points.length - 1][1] : null;
  const px = await prices(infos.map((i) => i.coingecko));
  const holdings = coins.map((c, i) => {
    const info = infos[i];
    const amount = Number(c.amount) / Math.pow(10, info.exponent);
    let usd = null, priceSource = null;
    if (c.denom === "uluna" && lunaPx) { usd = amount * lunaPx; priceSource = "CoinGecko LUNA"; }
    else if (STABLES.has(info.symbol)) { usd = amount; priceSource = "stablecoin ≈ $1"; }
    else if (info.coingecko && px[info.coingecko] != null) { usd = amount * px[info.coingecko]; priceSource = "CoinGecko"; }
    return { ...info, amount, raw: c.amount, usd, priceSource };
  }).sort((a, b) => (b.usd || 0) - (a.usd || 0) || b.amount - a.amount);
  const totalUsd = holdings.reduce((s, h) => s + (h.usd || 0), 0);

  // USD trend: daily archive samples of the pool (history.json heights) valued at that day's LUNA price; stables at $1.
  const trend = [];
  const pts = (history && history.points) || [];
  const pricePts = (history && history.price && history.price.points) || [];
  const priceOn = (ms) => {
    let best = null;
    for (const p of pricePts) { if (!best || Math.abs(p[0] - ms) < Math.abs(best[0] - ms)) best = p; }
    return best && Math.abs(best[0] - ms) < 2 * 86400e3 ? best[1] : null;
  };
  const prev = readJson("defi.json", {});
  const prevTrend = new Map(((prev.treasury && prev.treasury.trend) || []).map((p) => [p.day, p]));
  const otherDenoms = holdings.filter((h) => h.denom !== "uluna");
  for (const p of pts) {
    const day = p.t.slice(0, 10);
    if (prevTrend.has(day) && p.src === "archive") { trend.push(prevTrend.get(day)); continue; }
    let poolCoins = null;
    if (p.src === "archive") {
      try { poolCoins = (await getJson(ARCHIVE + "/cosmos/distribution/v1beta1/community_pool", { "x-cosmos-block-height": String(p.h) })).pool; } catch (e) { poolCoins = null; }
    } else poolCoins = cp.pool;
    if (!poolCoins) continue;
    const lp = priceOn(Date.parse(p.t));
    let usd = 0, luna = 0;
    for (const c of poolCoins) {
      const amt = Number(c.amount);
      if (c.denom === "uluna") { luna = amt / 1e6; if (lp) usd += luna * lp; }
      else {
        const info = otherDenoms.find((h) => h.denom === c.denom);
        if (info && STABLES.has(info.symbol)) usd += amt / Math.pow(10, info.exponent);
      }
    }
    trend.push({ day, t: p.t, luna, price: lp, usd: Math.round(usd), src: p.src });
  }
  // spends: passed community-pool-spend proposals from the governance tracker snapshot (same account).
  let spends = [];
  try {
    const g = await getJson("https://sidtheslothx42.github.io/terra-governance-tracker/data/luna.json");
    const cand = (g.proposals || []).filter((p) => (p.types || []).some((t) => /CommunityPoolSpend/.test(t)) && p.status === "passed").sort((a, b) => b.id - a.id).slice(0, 10);
    spends = await pool(cand, 3, async (p) => {
      let amounts = [];
      try {
        const d = await lcd("/cosmos/gov/v1/proposals/" + p.id);
        for (const m of d.proposal.messages || []) if (/CommunityPoolSpend/.test(m["@type"] || "")) amounts.push(...(m.amount || []));
      } catch (e) {}
      const lunaAmt = amounts.filter((a) => a.denom === "uluna").reduce((s, a) => s + Number(a.amount) / 1e6, 0);
      return { id: p.id, title: p.title, end: p.voteEnd, luna: lunaAmt, other: amounts.filter((a) => a.denom !== "uluna").map((a) => ({ denom: a.denom, amount: a.amount })) };
    });
  } catch (e) { console.warn("spends failed", e.message); }
  return { holdings, totalUsd: Math.round(totalUsd), unpriced: holdings.filter((h) => h.usd == null).map((h) => h.symbol), trend, spends, lunaPrice: lunaPx };
}

// ---------------- DefiLlama ----------------
async function defillama() {
  const out = {};
  try {
    const h = await getJson("https://api.llama.fi/v2/historicalChainTvl/Terra2");
    out.tvlHistory = h.filter((p) => p.tvl > 0).slice(-365).map((p) => [p.date * 1000, Math.round(p.tvl)]);
    const last = out.tvlHistory[out.tvlHistory.length - 1];
    const ago = (d) => { const t = last[0] - d * 86400e3; let best = out.tvlHistory[0]; for (const p of out.tvlHistory) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; return best[1]; };
    out.tvl = last[1];
    out.tvlChange = { d1: last[1] / ago(1) - 1, d7: last[1] / ago(7) - 1, d30: last[1] / ago(30) - 1 };
    out.tvlDate = new Date(last[0]).toISOString();
  } catch (e) { console.warn("llama tvl failed", e.message); }
  try {
    const ps = await getJson("https://api.llama.fi/protocols");
    const rows = [];
    for (const p of ps) {
      const ct = p.chainTvls || {};
      if (ct.Terra2 == null || !(ct.Terra2 > 0)) continue;
      if (p.category === "CEX") continue;
      rows.push({ name: p.name, category: p.category, tvl: ct.Terra2, slug: p.slug });
    }
    // per-protocol changes on Terra2 from protocol detail (limit to top 15)
    rows.sort((a, b) => b.tvl - a.tvl);
    const total = rows.reduce((s, r) => s + r.tvl, 0);
    await pool(rows.slice(0, 15), 4, async (r) => {
      try {
        const d = await getJson("https://api.llama.fi/protocol/" + r.slug);
        const ch = d.chainTvls && d.chainTvls.Terra2 && d.chainTvls.Terra2.tvl;
        if (ch && ch.length) {
          const last = ch[ch.length - 1];
          const ago = (n) => ch[Math.max(0, ch.length - 1 - n)];
          r.change1d = ago(1).totalLiquidityUSD ? last.totalLiquidityUSD / ago(1).totalLiquidityUSD - 1 : null;
          r.change7d = ago(7).totalLiquidityUSD ? last.totalLiquidityUSD / ago(7).totalLiquidityUSD - 1 : null;
          r.change30d = ago(30).totalLiquidityUSD ? last.totalLiquidityUSD / ago(30).totalLiquidityUSD - 1 : null;
        }
      } catch (e) {}
    });
    out.protocols = rows.map((r) => ({ ...r, share: total ? r.tvl / total : null }));
    out.protocolTotal = total;
  } catch (e) { console.warn("llama protocols failed", e.message); }
  try {
    const d = await getJson("https://api.llama.fi/overview/dexs/Terra2?excludeTotalDataChart=false&excludeTotalDataChartBreakdown=true");
    out.dex = { total24h: d.total24h, total7d: d.total7d, total30d: d.total30d, change1d: d.change_1d, chart: (d.totalDataChart || []).slice(-90).map((p) => [p[0] * 1000, Math.round(p[1])]), protocols: (d.protocols || []).map((p) => ({ name: p.name, total24h: p.total24h, total7d: p.total7d })) };
  } catch (e) { console.warn("llama dexs failed", e.message); }
  try {
    const d = await getJson("https://api.llama.fi/overview/fees/Terra2?excludeTotalDataChart=false&excludeTotalDataChartBreakdown=true");
    out.fees = { total24h: d.total24h, total7d: d.total7d, total30d: d.total30d };
  } catch (e) { console.warn("llama fees failed", e.message); }
  return out;
}

async function stables(reg) {
  const list = [
    ["USDC.inj", "ibc/E8481AD838C31D4FC12A504B10F9B4E2F830F8818D2735C2FFC707579B5FA60B"],
    ["USDC.axl", "ibc/B3504E092456BA618CC28AC671A71FB08C6CA0FD0BE7C8A5B5A3E2DD933CC9E4"],
    ["USDC.n", "ibc/2C962DAB9F57FE0921435426AE75196009FAA1981BF86991203C8411F8980FDB"],
    ["USDT", "ibc/9B19062D46CAB50361CE9B0A3E6D0A7A53AC9E7CB361F32A73CC733144A9A9E5"],
  ];
  // add any registry stable not listed
  for (const [denom, r] of Object.entries(reg)) {
    if (/^(EURe|UST|USDC.*|USDT.*)$/.test(r.symbol) && !list.some((x) => x[1] === denom)) list.push([r.symbol, denom]);
  }
  const rows = [];
  for (const [sym, denom] of list) {
    try {
      const d = await lcd("/cosmos/bank/v1beta1/supply/by_denom?denom=" + encodeURIComponent(denom));
      const exp = reg[denom] ? reg[denom].exponent : 6;
      rows.push({ symbol: sym, denom, supply: Number(d.amount.amount) / Math.pow(10, exp) });
    } catch (e) {}
  }
  rows.sort((a, b) => b.supply - a.supply);
  return { rows, total: rows.reduce((s, r) => s + r.supply, 0), source: "phoenix-1 bank supply (DefiLlama stablecoins does not track Terra2)" };
}

async function astroport() {
  try {
    const d = await getJson("https://api.astroport.fi/api/pools?chainId=phoenix-1");
    const tok = new Map();
    let tvl = 0, vol = 0;
    for (const p of d) {
      const t = Number(p.totalLiquidityUSD) || 0;
      tvl += t; vol += Number(p.dayVolumeUSD) || 0;
      for (const a of p.assets || []) {
        const k = a.symbol || a.denom || a.address;
        const cur = tok.get(k) || { symbol: k, liquidity: 0, pools: 0 };
        cur.liquidity += t / (p.assets.length || 2); cur.pools++;
        tok.set(k, cur);
      }
    }
    const tokens = [...tok.values()].sort((a, b) => b.liquidity - a.liquidity).slice(0, 12).map((x) => ({ ...x, liquidity: Math.round(x.liquidity) }));
    const pools = d.map((p) => ({ pair: (p.assets || []).map((a) => a.symbol).join("/"), type: p.poolType, tvl: Math.round(Number(p.totalLiquidityUSD) || 0), vol: Math.round(Number(p.dayVolumeUSD) || 0) })).sort((a, b) => b.tvl - a.tvl).slice(0, 10);
    return { pools: d.length, tvl: Math.round(tvl), dayVolume: Math.round(vol), tokens, topPools: pools };
  } catch (e) { console.warn("astroport failed", e.message); return null; }
}

// ---------------- activity ----------------
async function blockAt(h) {
  for (let i = 0; i < 3; i++) { try { return await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + h); } catch (e) { await sleep(500); } }
  return null;
}
async function txByHash(hashHex) {
  for (let i = 0; i < 3; i++) { try { return await lcd("/cosmos/tx/v1beta1/txs/" + hashHex); } catch (e) { await sleep(500); } }
  return null;
}
async function activity() {
  const prev = readJson("activity.json", {});
  const days = prev.days || {};
  const latest = await lcd("/cosmos/base/tendermint/v1beta1/blocks/latest");
  const H = Number(latest.block.header.height);
  const nowMs = Date.parse(latest.block.header.time);
  // find first height of (today - 6 days) by scanning back day boundaries; reuse stored progress.
  const startDay = dayOf(new Date(nowMs - 6 * 86400e3).toISOString());
  const bpd = 14670;
  let from = prev.lastHeight ? prev.lastHeight + 1 : H - bpd * 7;
  if (from > H) from = H;
  // don't rescan older than 7 days
  from = Math.max(from, H - bpd * 8);
  const heights = [];
  for (let h = from; h <= H; h++) heights.push(h);
  console.log("activity scan blocks", heights.length);
  const senderSets = {};
  for (const d of Object.values(days)) senderSets[d.day] = new Set(d.senders || []);
  const crypto = await import("crypto");
  // Process in chunks so block payloads are not all held in memory.
  for (let c = 0; c < heights.length; c += 2000) {
    const chunk = heights.slice(c, c + 2000);
    const blocks = await pool(chunk, 16, (h) => blockAt(h));
    const txJobs = [];
    blocks.forEach((b) => {
      if (!b) return;
      const day = dayOf(b.block.header.time);
      days[day] = days[day] || { day, blocks: 0, txs: 0, failed: 0, fees: 0, senders: [] };
      senderSets[day] = senderSets[day] || new Set(days[day].senders || []);
      days[day].blocks++;
      for (const tx of b.block.data.txs || []) txJobs.push({ day, tx });
    });
    const decoded = await pool(txJobs, 12, async (j) => {
      const hash = crypto.createHash("sha256").update(Buffer.from(j.tx, "base64")).digest("hex").toUpperCase();
      return { day: j.day, res: await txByHash(hash) };
    });
    for (const x of decoded) {
      if (!x.res || !x.res.tx_response) continue;
      const r = x.res.tx_response;
      const d = days[x.day];
      d.txs++;
      if (r.code) d.failed++;
      const fee = x.res.tx && x.res.tx.auth_info && x.res.tx.auth_info.fee;
      for (const cc of (fee && fee.amount) || []) if (cc.denom === "uluna") d.fees += Number(cc.amount) / 1e6;
      const msgs = (x.res.tx && x.res.tx.body && x.res.tx.body.messages) || [];
      for (const m of msgs) {
        const snd = m.sender || m.delegator_address || m.from_address || m.signer || m.granter;
        if (snd && typeof snd === "string" && snd.startsWith("terra1")) senderSets[x.day].add(snd);
      }
    }
    process.stdout.write(".");
  }
  console.log("");
  for (const d of Object.values(days)) { d.senders = [...(senderSets[d.day] || [])]; d.activeAccounts = d.senders.length; d.fees = Math.round(d.fees * 1e3) / 1e3; }
  // keep 60 days
  const keys = Object.keys(days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete days[k];
  return { days, lastHeight: H, scannedFrom: from };
}

async function channelChains() {
  const chans = [];
  let key = null;
  for (let i = 0; i < 10; i++) {
    const d = await lcd("/ibc/core/channel/v1/channels?pagination.limit=500" + (key ? "&pagination.key=" + encodeURIComponent(key) : ""));
    chans.push(...d.channels);
    key = d.pagination && d.pagination.next_key;
    if (!key) break;
  }
  const transfer = chans.filter((c) => c.port_id === "transfer");
  const map = {};
  await pool(transfer, 8, async (c) => {
    try {
      const cs = await lcd("/ibc/core/channel/v1/channels/" + c.channel_id + "/ports/transfer/client_state");
      map[c.channel_id] = cs.identified_client_state.client_state.chain_id || null;
    } catch (e) { map[c.channel_id] = null; }
  });
  return map;
}
async function txSearchPages(action, sinceMs, maxPages) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    let d;
    try { d = await lcd("/cosmos/tx/v1beta1/txs?query=" + encodeURIComponent("message.action='" + action + "'") + "&order_by=ORDER_BY_DESC&pagination.limit=100&page=" + page); }
    catch (e) { console.warn("tx search", action, e.message); break; }
    const rs = d.tx_responses || [];
    out.push(...rs);
    if (rs.length < 100 || Date.parse(rs[rs.length - 1].timestamp) < sinceMs) break;
  }
  return out;
}
function evAttrs(e) { const o = {}; for (const a of e.attributes || []) if (!(a.key in o)) o[a.key] = a.value; return o; }

async function ibcFlows(reg) {
  const since = Date.now() - 7 * 86400e3;
  const chains = await channelChains();
  const [outs, ins] = await Promise.all([
    txSearchPages("/ibc.applications.transfer.v1.MsgTransfer", since, 40),
    txSearchPages("/ibc.core.channel.v1.MsgRecvPacket", since, 60),
  ]);
  const rows = [];
  const seen = new Set();
  for (const r of outs) {
    if (r.code) continue;
    for (const e of r.events || []) {
      if (e.type !== "send_packet") continue;
      const a = evAttrs(e);
      if (a.packet_src_port !== "transfer") continue;
      let pd = {}; try { pd = JSON.parse(a.packet_data); } catch (x) {}
      const id = "o" + a.packet_src_channel + ":" + a.packet_sequence;
      if (seen.has(id)) continue; seen.add(id);
      rows.push({ t: r.timestamp, dir: "out", channel: a.packet_src_channel, chain: chains[a.packet_src_channel] || a.packet_src_channel, denom: pd.denom, amount: pd.amount });
    }
  }
  for (const r of ins) {
    if (r.code) continue;
    const evs = r.events || [];
    // ack success check
    const acks = evs.filter((e) => e.type === "write_acknowledgement").map(evAttrs);
    evs.forEach((e, i) => {
      if (e.type !== "recv_packet") return;
      const a = evAttrs(e);
      if (a.packet_dst_port !== "transfer") return;
      let pd = {}; try { pd = JSON.parse(a.packet_data); } catch (x) {}
      const ok = !acks.some((k) => k.packet_sequence === a.packet_sequence && k.packet_dst_channel === a.packet_dst_channel && /error/.test(k.packet_ack || ""));
      if (!ok) return;
      const id = "i" + a.packet_dst_channel + ":" + a.packet_sequence;
      if (seen.has(id)) return; seen.add(id);
      rows.push({ t: r.timestamp, dir: "in", channel: a.packet_dst_channel, chain: chains[a.packet_dst_channel] || a.packet_dst_channel, denom: pd.denom, amount: pd.amount });
    });
  }
  const within = (h) => rows.filter((x) => Date.parse(x.t) >= Date.now() - h * 3600e3);
  function summarise(xs) {
    const by = {};
    for (const x of xs) {
      const k = x.chain;
      by[k] = by[k] || { chain: k, in: 0, out: 0 };
      by[k][x.dir]++;
    }
    return Object.values(by).sort((a, b) => (b.in + b.out) - (a.in + a.out));
  }
  const daily = {};
  for (const x of rows) { const d = dayOf(x.t); daily[d] = daily[d] || { day: d, in: 0, out: 0 }; daily[d][x.dir]++; }
  const oldestOut = outs.length ? outs[outs.length - 1].timestamp : null;
  const oldestIn = ins.length ? ins[ins.length - 1].timestamp : null;
  return {
    h24: summarise(within(24)), d7: summarise(within(24 * 7)),
    totals24h: { in: within(24).filter((x) => x.dir === "in").length, out: within(24).filter((x) => x.dir === "out").length },
    totals7d: { in: within(168).filter((x) => x.dir === "in").length, out: within(168).filter((x) => x.dir === "out").length },
    daily: Object.values(daily).sort((a, b) => a.day.localeCompare(b.day)),
    coverage: { oldestOut, oldestIn, outTxs: outs.length, inTxs: ins.length },
  };
}

async function main() {
  const history = readJson("history.json", null);
  const reg = await registry();
  const [tre, llama, st, astro, act, ibc] = await Promise.all([
    treasury(history).catch((e) => { console.warn("treasury", e.message); return null; }),
    defillama(),
    stables(reg),
    astroport(),
    activity().catch((e) => { console.warn("activity", e.message); return null; }),
    ibcFlows(reg).catch((e) => { console.warn("ibc", e.message); return null; }),
  ]);
  const defi = { generatedAt: new Date().toISOString(), treasury: tre, llama, stables: st, astroport: astro };
  fs.writeFileSync(new URL("defi.json", dataDir), JSON.stringify(defi));
  if (act || ibc) {
    const prev = readJson("activity.json", {});
    const days = act ? act.days : prev.days || {};
    const pub = {};
    for (const [k, d] of Object.entries(days)) pub[k] = { day: d.day, blocks: d.blocks, txs: d.txs, failed: d.failed, fees: d.fees, activeAccounts: d.activeAccounts, senders: d.senders };
    fs.writeFileSync(new URL("activity.json", dataDir), JSON.stringify({ generatedAt: new Date().toISOString(), lastHeight: act ? act.lastHeight : prev.lastHeight, days: pub, ibc }));
  }
  if (tre) console.log("treasury", tre.holdings.map((h) => h.symbol + " " + h.amount.toFixed(2) + " $" + (h.usd == null ? "?" : Math.round(h.usd))).join(" | "), "total $" + tre.totalUsd, "trend", tre.trend.length, "spends", tre.spends.map((s) => s.id + ":" + Math.round(s.luna)).join(","));
  console.log("tvl", llama.tvl, JSON.stringify(llama.tvlChange), "protocols", (llama.protocols || []).length, "dex24h", llama.dex && llama.dex.total24h, "fees", JSON.stringify(llama.fees));
  console.log("stables", JSON.stringify(st.rows.map((r) => [r.symbol, Math.round(r.supply)])), Math.round(st.total));
  console.log("astro", astro && astro.pools, astro && astro.tvl, astro && JSON.stringify(astro.tokens.slice(0, 5)));
  if (act) console.log("activity days", Object.values(act.days).map((d) => d.day + ":" + d.txs + "/" + d.activeAccounts + "/" + d.fees + "/" + d.blocks).join(" "));
  if (ibc) console.log("ibc", JSON.stringify(ibc.totals24h), JSON.stringify(ibc.totals7d), JSON.stringify(ibc.coverage), JSON.stringify(ibc.d7.slice(0, 6)));
}
main().catch((e) => { console.error(e); process.exit(1); });
