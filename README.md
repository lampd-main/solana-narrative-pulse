# Solana Narrative Pulse

**Which Solana sectors are gaining share of Solana token market cap, and is there DEX liquidity behind the move?**

Solana Narrative Pulse is a free, static dashboard for the Long Tail hackathon (Analytics, Data & Media track). Every 6 hours a GitHub Action pulls data from the CoinGecko API, measures how nine Solana sectors (AI agents, DePIN, RWA, DeFi, payments, gaming, memes, liquid staked SOL and broad AI) moved against each other and against SOL, checks the moves against onchain DEX liquidity on Solana, and publishes the result to GitHub Pages.

- **Live demo:** `https://lampd-main.github.io/solana-narrative-pulse/`
- **Embed card:** `https://lampd-main.github.io/solana-narrative-pulse/embed.html?win=7d`
- **Demo video (2:26):** https://lampd-main.github.io/solana-narrative-pulse/demo.html
- **Raw data:** `docs/data/latest.json` (current snapshot) and `docs/data/history.json` (time series)

## What it shows

| Metric | Meaning |
|---|---|
| Share change (pp) | Sector market cap as a share of all tracked Solana tokens, now vs the start of the window. The core "rotation" signal. |
| Return / vs SOL | Market-cap-weighted sector return, and the same minus SOL's return. |
| Breadth | Share of coins in the sector that rose. Separates broad moves from one-coin moves. |
| DEX liquidity, Depth, Turnover | For the top 15 tokens with a Solana mint: total DEX pool liquidity, liquidity per $10k of market cap, and 24h DEX volume ÷ liquidity. |
| Flags | Rule-based labels: rotation in, rotation out, narrow move, outperforming on thin liquidity, thin sample. |
| Notes | A short plain-English summary written only from the computed numbers (no LLM, no invented text). |

Two views: **Solana-native** (Solana is the token's only listed platform) and **All on Solana** (includes bridged tokens). Two windows: **7 days** and **30 days**.

## How CoinGecko API is used

All data comes from the CoinGecko API. `scripts/snapshot.mjs` makes about 25–30 calls per run:

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?category=solana-ecosystem` | The universe of Solana tokens: market cap, price, 7d and 30d change. |
| `GET /coins/markets?category=stablecoins` | Stablecoins to exclude from the total, so the share is about risk assets. |
| `GET /coins/markets?category=<sector>` | Sector membership for the nine sectors (CoinGecko categories). |
| `GET /coins/list?include_platform=true` | Each coin's contract addresses: finds the Solana mint and tells native from bridged tokens. |
| `GET /onchain/networks/solana/tokens/multi/{mints}` | Onchain DEX data for each sector's top tokens: total pool reserve (liquidity) and 24h volume. |

The market cap at the start of each window is reconstructed as `market_cap / (1 + change%)`, which assumes circulating supply did not change during the window. Sector share = sector market cap ÷ market cap of all tracked Solana tokens (SOL and stablecoins excluded).

The script works with a Demo key (`CG_DEMO_API_KEY`), a paid key (`CG_PRO_API_KEY`), or no key (public endpoints, slower). Calls are spaced to stay under the rate limit and are retried on 429/5xx. The key lives in a GitHub Actions secret and is never committed.

## How Solana is used

- The whole analysis is about the Solana token economy: the universe is CoinGecko's Solana ecosystem category, and every share is a share of Solana token market cap.
- Each token's **Solana mint address** is read from CoinGecko's platform data and used to query **Solana onchain DEX pools** through CoinGecko's onchain endpoints (network `solana`).
- Liquidity depth and turnover come from those Solana DEX pools, so a sector that "pumps" on thin Solana liquidity is flagged.
- The native/bridged split uses the token's platform list, so you can see whether a narrative is driven by tokens born on Solana or by bridged assets.

## Run it yourself

Requires Node 20+. No dependencies.

```bash
cp .env.example .env          # add CG_DEMO_API_KEY (free key from coingecko.com/en/api)
export $(grep -v '^#' .env | xargs)
npm test                      # unit and end-to-end tests with a fake API
npm run snapshot              # writes docs/data/latest.json and history.json
npm run serve                 # http://127.0.0.1:8080/
```

## Deploy

1. Push this repo to GitHub.
2. Settings → Secrets and variables → Actions → add `CG_DEMO_API_KEY` (or `CG_PRO_API_KEY`).
3. Settings → Pages → Deploy from branch → `main`, folder `/docs`.
4. Actions → **snapshot** → Run workflow. After that it runs every 6 hours and the history chart fills in.

## Limits

- Start-of-window market cap assumes constant supply; token unlocks can bias a sector's share change.
- CoinGecko categories overlap (a token can sit in AI agents and AI broad), so sector shares do not add up to 100%.
- Onchain data covers the top 15 tokens with a Solana mint per sector, not every token.
- This is analytics, not financial advice.

## Project layout

```
scripts/lib.mjs        pure functions (metrics, flags, notes, history)
scripts/snapshot.mjs   CoinGecko API client and snapshot builder
scripts/serve.mjs      local static server
test/lib.test.mjs      node:test suite with fixtures and a fake API
docs/                  static site served by GitHub Pages
.github/workflows/     scheduled snapshot job
```

License: MIT.
