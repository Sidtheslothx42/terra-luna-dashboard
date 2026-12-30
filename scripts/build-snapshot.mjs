// Builds data/snapshot.json (latest chain state, used as fallback and for validator history)
// and data/history.json (supply / bonded / price trend: archive backfill from Sep 2026 + hourly snapshots).
// Read-only public queries. Run: node scripts/build-snapshot.mjs
import fs from "fs";
import crypto from "crypto";

const LCDS = [
  "https://terra-rest.publicnode.com",
  "https://terra-lcd.publicnode.com",
  "https://terra2-api.meshrpc.com",
  "https://terra-api.cosmosrescue.dev:8443",
];
const ARCHIVE = "https://terra-api.polkachu.com";
const DEEPSTATE = "terravaloper1re2zywqcy5j9a55mzln0c8wya35qluen2w5vnr";
const dataDir = new URL("../data/", import.meta.url);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, headers, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: Object.assign({ Accept: "application/json" }, headers || {}) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    if (!res.ok || !json) { const e = new Error("HTTP " + res.status + " " + url); e.status = res.status; throw e; }
    return json;
  } finally { clearTimeout(t); }
}

let activeLcd = null;
async function lcd(path, headers) {
  const order = LCDS.slice();
  if (activeLcd) order.sort((a, b) => (a === activeLcd ? -1 : b === activeLcd ? 1 : 0));
  let last;
  for (const base of order) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { const j = await getJson(base + path, headers); activeLcd = base; return j; }
      catch (e) { last = e; if (e.status && e.status < 500 && e.status !== 429) break; await sleep(600); }
    }
  }
  throw last;
}
async function lcdPages(path, key) {
  const out = [];
  let next = null;
  for (let i = 0; i < 30; i++) {
    const sep = path.includes("?") ? "&" : "?";
    const j = await lcd(path + sep + "pagination.limit=500" + (next ? "&pagination.key=" + encodeURIComponent(next) : ""));
    out.push(...(j[key] || []));
    next = j.pagination && j.pagination.next_key;
    if (!next) break;
  }
  return out;
}
async function archive(path, height) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await getJson(ARCHIVE + path, height ? { "x-cosmos-block-height": String(height) } : {}); }
    catch (e) { last = e; await sleep(800 * (attempt + 1)); }
  }
  throw last;
}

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
  const values = exp.concat(data, [0, 0, 0, 0, 0, 0]);
  const mod = polymod(values) ^ 1;
  const chk = []; for (let i = 0; i < 6; i++) chk.push((mod >> (5 * (5 - i))) & 31);
  return hrp + "1" + data.concat(chk).map((d) => B32[d]).join("");
}
function consAddr(v) {
  const key = v.consensus_pubkey && v.consensus_pubkey.key;
  if (!key) return null;
  const h = crypto.createHash("sha256").update(Buffer.from(key, "base64")).digest().subarray(0, 20);
  return bech32("terravalcons", h);
}

const n = (x) => (x == null ? null : Number(x));
const luna = (uluna) => Math.round(Number(uluna) / 1e6 * 1e6) / 1e6;

function statusKey(s) { return s === "BOND_STATUS_BONDED" ? "bonded" : s === "BOND_STATUS_UNBONDING" ? "unbonding" : "unbonded"; }

function summariseValidators(vals) {
  const bonded = vals.filter((v) => v.status === "BOND_STATUS_BONDED").sort((a, b) => Number(b.tokens) - Number(a.tokens));
  const total = bonded.reduce((s, v) => s + Number(v.tokens), 0);
  let cum = 0, nak = 0;
  for (const v of bonded) { cum += Number(v.tokens); nak++; if (cum / total > 1 / 3) break; }
  return { bonded, total, nakamoto: bonded.length ? nak : null };
}

async function price() {
  try {
    const d = await getJson("https://api.coingecko.com/api/v3/coins/terra-luna-2?localization=false&tickers=false&community_data=false&developer_data=false");
    const m = d.market_data;
    return {
      source: "CoinGecko", usd: m.current_price.usd, change24h: m.price_change_percentage_24h, change7d: m.price_change_percentage_7d, change30d: m.price_change_percentage_30d,
      marketCap: m.market_cap.usd, volume24h: m.total_volume.usd, high24h: m.high_24h && m.high_24h.usd, low24h: m.low_24h && m.low_24h.usd,
      circulating: m.circulating_supply, rank: d.market_cap_rank, updatedAt: m.last_updated,
    };
  } catch (e) { console.warn("coingecko failed", e.message); }
  try {
    const d = await getJson("https://api.coinpaprika.com/v1/tickers/luna-terra-v2");
    const q = d.quotes.USD;
    return { source: "CoinPaprika", usd: q.price, change24h: q.percent_change_24h, change7d: q.percent_change_7d, change30d: q.percent_change_30d, marketCap: q.market_cap, volume24h: q.volume_24h, high24h: null, low24h: null, circulating: null, rank: d.rank, updatedAt: d.last_updated };
  } catch (e) { console.warn("coinpaprika failed", e.message); }
  return null;
}

async function priceHistory() {
  try {
    const d = await getJson("https://api.coingecko.com/api/v3/coins/terra-luna-2/market_chart?vs_currency=usd&days=90");
    const vol = new Map((d.total_volumes || []).map((p) => [p[0], p[1]]));
    return { source: "CoinGecko", points: d.prices.map((p) => [p[0], +p[1].toPrecision(7), vol.has(p[0]) ? Math.round(vol.get(p[0])) : null]) };
  } catch (e) { console.warn("price history coingecko failed", e.message); }
  try {
    const start = new Date(Date.now() - 90 * 86400e3).toISOString().slice(0, 10);
    const d = await getJson("https://api.coinpaprika.com/v1/tickers/luna-terra-v2/historical?start=" + start + "&interval=1d");
    return { source: "CoinPaprika", points: d.map((p) => [Date.parse(p.timestamp), p.price, Math.round(p.volume_24h || 0)]) };
  } catch (e) { console.warn("price history paprika failed", e.message); }
  return null;
}

async function blockTime(height) {
  const b = await lcd("/cosmos/base/tendermint/v1beta1/blocks/" + height);
  return b.block.header.time;
}

async function activity(height) {
  // Transactions in the latest 300 blocks, sampled from block data (cheap, no tx index needed).
  const span = 300;
  let txs = 0, ok = 0;
  const counts = [];
  const hs = [];
  for (let h = height - span + 1; h <= height; h++) hs.push(h);
  for (let i = 0; i < hs.length; i += 20) {
    const batch = await Promise.all(hs.slice(i, i + 20).map((h) => lcd("/cosmos/base/tendermint/v1beta1/blocks/" + h).catch(() => null)));
    for (const b of batch) { if (!b) continue; const c = (b.block.data.txs || []).length; txs += c; ok++; counts.push(c); }
  }
  return { blocks: ok, span, txs, perBlock: ok ? txs / ok : null };
}

async function ibc() {
  try {
    const chans = await lcdPages("/ibc/core/channel/v1/channels", "channels");
    const byState = {};
    for (const c of chans) byState[c.state] = (byState[c.state] || 0) + 1;
    const ports = {};
    for (const c of chans) if (c.state === "STATE_OPEN") { const p = c.port_id.startsWith("icacontroller") ? "icacontroller" : c.port_id; ports[p] = (ports[p] || 0) + 1; }
    let traces = null;
    try { const t = await lcd("/ibc/apps/transfer/v1/denom_traces?pagination.limit=1&pagination.count_total=true"); traces = n(t.pagination && t.pagination.total); } catch (e) {}
    let conns = null;
    try { const t = await lcd("/ibc/core/connection/v1/connections?pagination.limit=1&pagination.count_total=true"); conns = n(t.pagination && t.pagination.total); } catch (e) {}
    return { channels: chans.length, byState, openByPort: ports, denomTraces: traces, connections: conns };
  } catch (e) { console.warn("ibc failed", e.message); return null; }
}

async function gov() {
  try {
    const latest = await lcd("/cosmos/gov/v1/proposals?pagination.limit=8&pagination.reverse=true");
    const voting = await lcd("/cosmos/gov/v1/proposals?proposal_status=2&pagination.limit=20").catch(() => ({ proposals: [] }));
    const deposit = await lcd("/cosmos/gov/v1/proposals?proposal_status=1&pagination.limit=20").catch(() => ({ proposals: [] }));
    const tally = await lcd("/cosmos/gov/v1/params/tallying").catch(() => null);
    const tp = tally && (tally.params || tally.tally_params) || {};
    const map = (p) => ({ id: Number(p.id), title: p.title || (p.messages && p.messages[0] && p.messages[0].content && p.messages[0].content.title) || "", status: String(p.status || "").replace("PROPOSAL_STATUS_", "").toLowerCase(), end: p.voting_end_time, expedited: !!p.expedited,
      tally: p.final_tally_result ? { yes: n(p.final_tally_result.yes_count), no: n(p.final_tally_result.no_count), abstain: n(p.final_tally_result.abstain_count), veto: n(p.final_tally_result.no_with_veto_count) } : null });
    return {
      open: [...(voting.proposals || []), ...(deposit.proposals || [])].map(map),
      recent: (latest.proposals || []).map(map).sort((a, b) => b.id - a.id),
      params: { quorum: n(tp.quorum), threshold: n(tp.threshold), veto: n(tp.veto_threshold), votingPeriod: tp.voting_period, minDeposit: tp.min_deposit && tp.min_deposit[0] ? n(tp.min_deposit[0].amount) / 1e6 : null, expeditedVotingPeriod: tp.expedited_voting_period, expeditedThreshold: n(tp.expedited_threshold), expeditedMinDeposit: tp.expedited_min_deposit && tp.expedited_min_deposit[0] ? n(tp.expedited_min_deposit[0].amount) / 1e6 : null },
    };
  } catch (e) { console.warn("gov failed", e.message); return null; }
}

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(new URL(name, dataDir), "utf8")); } catch (e) { return fallback; }
}

async function stateAt(height) {
  const h = { "x-cosmos-block-height": String(height) };
  const [pool, supply, cp, infl, vals, blk] = await Promise.all([
    archive("/cosmos/staking/v1beta1/pool", height),
    archive("/cosmos/bank/v1beta1/supply/by_denom?denom=uluna", height),
    archive("/cosmos/distribution/v1beta1/community_pool", height),
    archive("/cosmos/mint/v1beta1/inflation", height).catch(() => null),
    archive("/cosmos/staking/v1beta1/validators?pagination.limit=500", height).catch(() => null),
    archive("/cosmos/base/tendermint/v1beta1/blocks/" + height),
  ]);
  const cpu = ((cp.pool || []).find((c) => c.denom === "uluna") || {}).amount || 0;
  const bondedVals = vals ? vals.validators.filter((v) => v.status === "BOND_STATUS_BONDED") : null;
  const s = summariseValidators(vals ? vals.validators : []);
  const supplyL = luna(supply.amount.amount), bondedL = luna(pool.pool.bonded_tokens);
  const pt = {
    t: blk.block.header.time.replace(/\.(\d{3})\d*Z$/, ".$1Z"),
    h: height,
    supply: supplyL,
    bonded: bondedL,
    unbonding: luna(pool.pool.not_bonded_tokens),
    community: luna(cpu),
    inflation: infl ? n(infl.inflation) : null,
    active: bondedVals ? bondedVals.length : null,
    nakamoto: vals ? s.nakamoto : null,
    src: "archive",
  };
  const ranks = {};
  if (bondedVals) bondedVals.sort((a, b) => Number(b.tokens) - Number(a.tokens)).forEach((v, i) => { ranks[v.operator_address] = [i + 1, Math.round(Number(v.tokens) / 1e6)]; });
  return { pt, ranks };
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });
  const latest = await lcd("/cosmos/base/tendermint/v1beta1/blocks/latest");
  const height = Number(latest.block.header.height);
  const blockTimeNow = latest.block.header.time;
  const [supply, pool, infl, mintP, annual, distP, cp, stakeP, slashP] = await Promise.all([
    lcd("/cosmos/bank/v1beta1/supply/by_denom?denom=uluna"),
    lcd("/cosmos/staking/v1beta1/pool"),
    lcd("/cosmos/mint/v1beta1/inflation"),
    lcd("/cosmos/mint/v1beta1/params"),
    lcd("/cosmos/mint/v1beta1/annual_provisions"),
    lcd("/cosmos/distribution/v1beta1/params"),
    lcd("/cosmos/distribution/v1beta1/community_pool"),
    lcd("/cosmos/staking/v1beta1/params"),
    lcd("/cosmos/slashing/v1beta1/params"),
  ]);
  const vals = await lcdPages("/cosmos/staking/v1beta1/validators", "validators");
  const signing = await lcdPages("/cosmos/slashing/v1beta1/signing_infos", "info").catch(() => []);
  const signMap = new Map(signing.map((s) => [s.address, s]));
  const window = Number(slashP.params.signed_blocks_window) || 10000;

  // Block time: average over the last 1000 blocks, and over ~1 day (14400 blocks).
  const [t1000, tDay] = await Promise.all([blockTime(height - 1000), blockTime(height - 14400).catch(() => null)]);
  const bt1000 = (Date.parse(blockTimeNow) - Date.parse(t1000)) / 1000 / 1000;
  const btDay = tDay ? (Date.parse(blockTimeNow) - Date.parse(tDay)) / 1000 / 14400 : null;

  const cpu = ((cp.pool || []).find((c) => c.denom === "uluna") || {}).amount || "0";
  const supplyL = luna(supply.amount.amount);
  const bondedL = luna(pool.pool.bonded_tokens);
  const unbondingL = luna(pool.pool.not_bonded_tokens);
  const communityL = luna(cpu);
  const inflation = n(infl.inflation);
  const communityTax = n(distP.params.community_tax);
  const provisions = n(annual.annual_provisions) / 1e6;
  const bondedRatio = bondedL / supplyL;
  const aprProvisions = provisions * (1 - communityTax) / bondedL;
  const aprInflation = inflation * (1 - communityTax) / bondedRatio;

  const summ = summariseValidators(vals);
  const validators = vals.map((v) => {
    const ca = consAddr(v);
    const si = ca ? signMap.get(ca) : null;
    const missed = si ? Number(si.missed_blocks_counter) : null;
    return {
      op: v.operator_address,
      moniker: (v.description && v.description.moniker) || v.operator_address,
      status: statusKey(v.status),
      jailed: !!v.jailed,
      tokens: luna(v.tokens),
      commission: n(v.commission.commission_rates.rate),
      maxCommission: n(v.commission.commission_rates.max_rate),
      cons: ca,
      missed,
      uptime: missed == null ? null : Math.max(0, 1 - missed / window),
      jailedUntil: si && si.jailed_until && !si.jailed_until.startsWith("1970") ? si.jailed_until : null,
      tombstoned: si ? !!si.tombstoned : null,
      website: (v.description && v.description.website) || "",
    };
  });

  const [px, pxHist, ibcInfo, govInfo, act] = await Promise.all([price(), priceHistory(), ibc(), gov(), activity(height).catch((e) => { console.warn("activity", e.message); return null; })]);

  const snapshot = {
    generatedAt: new Date().toISOString(),
    lcd: activeLcd,
    block: { height, time: blockTimeNow, avgBlockTime1000: bt1000, avgBlockTimeDay: btDay },
    supply: { total: supplyL, bonded: bondedL, unbonding: unbondingL, community: communityL, liquid: supplyL - bondedL - unbondingL - communityL, bondedRatio },
    mint: { inflation, annualProvisions: provisions, params: { inflationMax: n(mintP.params.inflation_max), inflationMin: n(mintP.params.inflation_min), inflationRateChange: n(mintP.params.inflation_rate_change), goalBonded: n(mintP.params.goal_bonded), blocksPerYear: n(mintP.params.blocks_per_year) } },
    distribution: { communityTax },
    staking: { unbondingTime: stakeP.params.unbonding_time, maxValidators: stakeP.params.max_validators, minCommission: n(stakeP.params.min_commission_rate) },
    slashing: { signedBlocksWindow: window, minSignedPerWindow: n(slashP.params.min_signed_per_window), downtimeJail: slashP.params.downtime_jail_duration, slashDoubleSign: n(slashP.params.slash_fraction_double_sign), slashDowntime: n(slashP.params.slash_fraction_downtime) },
    apr: { value: aprProvisions, fromProvisions: aprProvisions, fromInflation: aprInflation },
    nakamoto: summ.nakamoto,
    counts: {
      total: vals.length,
      bonded: vals.filter((v) => v.status === "BOND_STATUS_BONDED").length,
      unbonding: vals.filter((v) => v.status === "BOND_STATUS_UNBONDING").length,
      unbonded: vals.filter((v) => v.status === "BOND_STATUS_UNBONDED").length,
      jailed: vals.filter((v) => v.jailed).length,
    },
    validators,
    price: px,
    ibc: ibcInfo,
    gov: govInfo,
    activity: act,
    communityPoolOther: (cp.pool || []).filter((c) => c.denom !== "uluna").length,
  };

  // ---- history ----
  const hist = readJson("history.json", { points: [], price: null });
  const points = Array.isArray(hist.points) ? hist.points : [];
  const valHist = readJson("validators-history.json", { days: {} });

  // Archive backfill: one sample per UTC day since 1 Sep 2026, only for days not already stored.
  const haveDay = new Set(points.filter((p) => p.src === "archive").map((p) => p.t.slice(0, 10)));
  const dayMs = 86400e3;
  const startDay = Date.UTC(2026, 8, 1);
  const today = Math.floor(Date.now() / dayMs) * dayMs;
  const blocksPerDay = 86400 / (btDay || bt1000 || 6);
  const missing = [];
  for (let d = startDay; d < today; d += dayMs) { const key = new Date(d).toISOString().slice(0, 10); if (!haveDay.has(key)) missing.push(d); }
  if (missing.length) console.log("backfill days missing:", missing.length);
  // Estimate height for a time from the latest block, then correct once using the block time.
  async function heightAt(ms) {
    let h = Math.round(height - ((Date.parse(blockTimeNow) - ms) / 1000) / (btDay || bt1000 || 6));
    for (let i = 0; i < 3; i++) {
      let t;
      try { t = Date.parse(await archive("/cosmos/base/tendermint/v1beta1/blocks/" + h).then((b) => b.block.header.time)); }
      catch (e) { h += Math.round(blocksPerDay / 2); continue; }
      const diff = (ms - t) / 1000 / (btDay || 6);
      if (Math.abs(diff) < 200) break;
      h = Math.round(h + diff);
    }
    return h;
  }
  for (const d of missing) {
    const target = d + 12 * 3600e3; // midday UTC
    try {
      const h = await heightAt(target);
      const { pt, ranks } = await stateAt(h);
      if (Date.parse(pt.t) < startDay - dayMs) { console.log("skip too early", pt.t); continue; }
      points.push(pt);
      if (Object.keys(ranks).length) valHist.days[pt.t.slice(0, 10)] = { h, ranks };
      process.stdout.write(".");
    } catch (e) { console.warn("\nbackfill failed for", new Date(d).toISOString().slice(0, 10), e.message); }
  }
  if (missing.length) console.log("");

  // Hourly snapshot point (skip if the last snapshot is under 50 minutes old).
  const snaps = points.filter((p) => p.src === "snapshot").sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const lastSnap = snaps[snaps.length - 1];
  if (!lastSnap || Date.now() - Date.parse(lastSnap.t) > 50 * 60e3) {
    points.push({ t: new Date(blockTimeNow).toISOString(), h: height, supply: supplyL, bonded: bondedL, unbonding: unbondingL, community: communityL, inflation, active: snapshot.counts.bonded, nakamoto: summ.nakamoto, price: px ? px.usd : null, src: "snapshot" });
  }
  // Daily validator ranks for today (latest snapshot of the day wins).
  {
    const ranks = {};
    summ.bonded.forEach((v, i) => { ranks[v.operator_address] = [i + 1, Math.round(Number(v.tokens) / 1e6)]; });
    valHist.days[new Date(blockTimeNow).toISOString().slice(0, 10)] = { h: height, ranks };
  }
  // Keep validator history to the last 120 days.
  const vdays = Object.keys(valHist.days).sort();
  for (const k of vdays.slice(0, Math.max(0, vdays.length - 120))) delete valHist.days[k];

  points.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  // Thin hourly snapshots older than 14 days down to one per day.
  const cutoff = Date.now() - 14 * dayMs;
  const seenOldDay = new Set();
  const kept = points.filter((p) => {
    if (p.src !== "snapshot" || Date.parse(p.t) >= cutoff) return true;
    const k = p.t.slice(0, 10);
    if (seenOldDay.has(k)) return false;
    seenOldDay.add(k); return true;
  });

  if (pxHist) hist.price = pxHist;
  hist.points = kept;
  hist.updatedAt = new Date().toISOString();
  hist.archive = { source: "Polkachu archive LCD (terra-api.polkachu.com)", note: "Daily midday-UTC samples of archive state" };
  valHist.updatedAt = hist.updatedAt;

  fs.writeFileSync(new URL("snapshot.json", dataDir), JSON.stringify(snapshot));
  fs.writeFileSync(new URL("history.json", dataDir), JSON.stringify(hist));
  fs.writeFileSync(new URL("validators-history.json", dataDir), JSON.stringify(valHist));
  console.log("snapshot block", height, "supply", supplyL.toFixed(0), "bonded", bondedL.toFixed(0), "ratio", (bondedRatio * 100).toFixed(2) + "%", "apr", (aprProvisions * 100).toFixed(2) + "%", "nakamoto", summ.nakamoto, "validators", JSON.stringify(snapshot.counts));
  console.log("history points", kept.length, "archive", kept.filter((p) => p.src === "archive").length, "price pts", hist.price ? hist.price.points.length : 0, "validator days", Object.keys(valHist.days).length);
  const ds = validators.find((v) => v.op === DEEPSTATE);
  console.log("deepstate", ds && JSON.stringify(ds));
}
main().catch((e) => { console.error(e); process.exit(1); });
