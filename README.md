# Terra LUNA Dashboard

A dark, glanceable dashboard for **LUNA on Terra 2.0 (phoenix-1)**. Read-only, no wallet. Every time shown is UTC.

Live site: https://sidtheslothx42.github.io/terra-luna-dashboard/

## Tabs

- **Overview:** LUNA price and 24h/7d/30d change, market cap, total supply, community pool, bonded LUNA and bonded ratio, staking APR, inflation, block height and average block time; colour-coded signals; zoomable price chart (wheel/pinch zoom, drag to pan, 24h/7d/30d/90d); supply split donut; bonded-set summary with cumulative voting power and the 33.4% line; supply and bonded trend.
- **Bonded set:** active, jailed and inactive counts, Nakamoto coefficient, voting-power distribution, top validators, commission distribution, status donut, and a sortable, searchable validator table (rank, stake, VP %, cumulative %, commission, uptime from slashing signing info, 7-day rank change). The DeepState validator is tagged subtly and links to its dashboard.
- **Supply:** total, bonded, unbonding, community pool and liquid/other buckets, bonded-ratio gauge against the 67% goal, supply/bonded/price trend, bucket trends, active validator and Nakamoto trends, and change since 1 Sep 2026.
- **Network:** inflation and staking APR with the method, staking and slashing params, IBC channel summary, chain activity, and a compact governance summary linking to the Terra governance tracker.

## Data

- Live in the browser from phoenix-1 LCD: terra-rest.publicnode.com, with fallbacks terra-lcd.publicnode.com, terra2-api.meshrpc.com and terra-api.cosmosrescue.dev.
- Price: CoinGecko (terra-luna-2), fallback CoinPaprika (luna-terra-v2).
- `data/snapshot.json`: hourly snapshot (fallback if live queries fail; also IBC, governance and activity).
- `data/history.json`: daily archive samples from 1 Sep 2026 (Polkachu archive LCD) plus hourly snapshots, and 90 days of price history.
- `data/validators-history.json`: daily bonded-validator ranks, used for the 7-day rank change.
- Staking APR = annual provisions × (1 − community tax) ÷ bonded LUNA.
- Nakamoto coefficient = smallest number of top validators whose combined voting power exceeds 33.4%.

The scheduled workflow `.github/workflows/snapshot.yml` refreshes the data every hour. Cache-busting version: `node scripts/stamp-version.mjs`.

## Embed

Embed mode turns on automatically when the page is framed (force with `?embed=1`, disable with `?embed=0`): the big header is hidden, the tabs stay as a slim bar, and an "Open full site ↗" link is added.
