// Pure functions: no network, no file system. Tested in test/lib.test.mjs.

export const SECTORS = [
  { id: 'ai-agents', label: 'AI Agents' },
  { id: 'artificial-intelligence', label: 'AI (broad)' },
  { id: 'depin', label: 'DePIN' },
  { id: 'real-world-assets-rwa', label: 'RWA' },
  { id: 'decentralized-finance-defi', label: 'DeFi' },
  { id: 'payment-solutions', label: 'Payments' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'solana-meme-coins', label: 'Memes' },
  { id: 'liquid-staked-sol', label: 'Liquid staked SOL' },
];

export const WINDOWS = ['7d', '30d'];

const PCT_FIELD = {
  '7d': 'price_change_percentage_7d_in_currency',
  '30d': 'price_change_percentage_30d_in_currency',
};

/** Market cap at the start of the window, assuming circulating supply did not change. */
export function pastMarketCap(coin, win) {
  const p = coin[PCT_FIELD[win]];
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= -100) return null;
  if (typeof coin.market_cap !== 'number' || coin.market_cap <= 0) return null;
  return coin.market_cap / (1 + p / 100);
}

/**
 * A coin is "Solana-native" when Solana is its only token platform.
 * platforms: the `platforms` object from /coins/list?include_platform=true.
 */
export function isSolanaNative(platforms) {
  if (!platforms) return false;
  const keys = Object.keys(platforms).filter((k) => k && platforms[k]);
  return keys.length === 1 && keys[0] === 'solana';
}

export function solanaMint(platforms) {
  return platforms && typeof platforms.solana === 'string' && platforms.solana ? platforms.solana : null;
}

/**
 * Build the coin universe: Solana-ecosystem coins minus stablecoins and SOL itself.
 * Returns Map id -> { ...marketRow, mint, native }.
 */
export function buildUniverse(solanaRows, stableIds, platformsById) {
  const stable = new Set(stableIds);
  const out = new Map();
  for (const row of solanaRows) {
    if (!row || !row.id || row.id === 'solana' || stable.has(row.id)) continue;
    if (typeof row.market_cap !== 'number' || row.market_cap <= 0) continue;
    const platforms = platformsById.get(row.id) || null;
    out.set(row.id, { ...row, mint: solanaMint(platforms), native: isSolanaNative(platforms) });
  }
  return out;
}

function sum(xs) {
  return xs.reduce((a, b) => a + b, 0);
}

/** Window stats for a list of coins: market cap now/then using only coins that have both. */
export function windowStats(coins, win) {
  const rows = coins
    .map((c) => ({ c, then: pastMarketCap(c, win) }))
    .filter((r) => r.then !== null);
  const now = sum(rows.map((r) => r.c.market_cap));
  const then = sum(rows.map((r) => r.then));
  const up = rows.filter((r) => r.c.market_cap > r.then).length;
  let top = null;
  for (const r of rows) {
    const delta = r.c.market_cap - r.then;
    if (!top || Math.abs(delta) > Math.abs(top.deltaUsd)) {
      top = { id: r.c.id, symbol: r.c.symbol, name: r.c.name, deltaUsd: delta };
    }
  }
  return {
    n: rows.length,
    mcapNow: now,
    mcapThen: then,
    returnPct: then > 0 ? (now / then - 1) * 100 : null,
    breadthPct: rows.length ? (up / rows.length) * 100 : null,
    topMover: top,
  };
}

/**
 * Compute sector rows for one universe variant.
 * sectorIds: Map sectorId -> Set(coinId) (category membership from CoinGecko).
 * onchain: Map mint -> { liquidityUsd, volume24hUsd }.
 * solRow: the market row for SOL (benchmark).
 */
export function computeSectors({ universe, sectorIds, onchain, solRow, topN = 15 }) {
  const all = [...universe.values()];
  const totals = {};
  for (const w of WINDOWS) totals[w] = windowStats(all, w);
  const solRet = {};
  for (const w of WINDOWS) {
    const then = pastMarketCap(solRow || {}, w);
    solRet[w] = then ? (solRow.market_cap / then - 1) * 100 : null;
  }

  const sectors = SECTORS.map((s) => {
    const ids = sectorIds.get(s.id) || new Set();
    const coins = all.filter((c) => ids.has(c.id)).sort((a, b) => b.market_cap - a.market_cap);
    const mcap = sum(coins.map((c) => c.market_cap));
    const windows = {};
    for (const w of WINDOWS) {
      const st = windowStats(coins, w);
      const t = totals[w];
      const shareNow = t.mcapNow > 0 ? (st.mcapNow / t.mcapNow) * 100 : null;
      const shareThen = t.mcapThen > 0 ? (st.mcapThen / t.mcapThen) * 100 : null;
      windows[w] = {
        ...st,
        shareNowPct: shareNow,
        shareThenPct: shareThen,
        shareChangePp: shareNow !== null && shareThen !== null && st.n > 0 ? shareNow - shareThen : null,
        vsSolPp: st.returnPct !== null && solRet[w] !== null ? st.returnPct - solRet[w] : null,
      };
    }
    // Onchain layer: top N coins by market cap that have a Solana mint.
    const probed = coins.filter((c) => c.mint).slice(0, topN);
    let liq = 0;
    let vol = 0;
    let covered = 0;
    let probedMcap = 0;
    for (const c of probed) {
      const o = onchain.get(c.mint);
      if (!o) continue;
      covered += 1;
      liq += o.liquidityUsd || 0;
      vol += o.volume24hUsd || 0;
      probedMcap += c.market_cap;
    }
    return {
      id: s.id,
      label: s.label,
      coinCount: coins.length,
      marketCapUsd: mcap,
      windows,
      onchain: {
        probed: probed.length,
        covered,
        dexLiquidityUsd: liq,
        dexVolume24hUsd: vol,
        // Liquidity depth: DEX liquidity per $10k of market cap (basis points), on the covered coins only.
        depthBps: probedMcap > 0 ? (liq / probedMcap) * 10000 : null,
        turnover: liq > 0 ? vol / liq : null,
      },
      topCoins: coins.slice(0, 5).map((c) => ({
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        marketCapUsd: c.market_cap,
        r7d: c[PCT_FIELD['7d']] ?? null,
        r30d: c[PCT_FIELD['30d']] ?? null,
        dexLiquidityUsd: c.mint && onchain.get(c.mint) ? onchain.get(c.mint).liquidityUsd : null,
      })),
    };
  });
  return { totals, solReturnPct: solRet, sectors };
}

function median(xs) {
  const v = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Rule-based flags. Each flag carries a code and a short plain-English reason. */
export function flagSectors(result, win) {
  const medDepth = median(result.sectors.map((s) => s.onchain.depthBps));
  for (const s of result.sectors) {
    const w = s.windows[win];
    const flags = [];
    if (w.n < 3) {
      flags.push({ code: 'thin-sample', text: `Only ${w.n} coins with data` });
    } else {
      if (w.shareChangePp !== null && w.shareChangePp > 0 && w.breadthPct !== null && w.breadthPct >= 60) {
        flags.push({ code: 'rotation-in', text: 'Gaining share with broad participation' });
      }
      if (w.shareChangePp !== null && w.shareChangePp < 0 && w.breadthPct !== null && w.breadthPct <= 40) {
        flags.push({ code: 'rotation-out', text: 'Losing share, most coins down' });
      }
      if (w.returnPct !== null && w.returnPct > 0 && w.breadthPct !== null && w.breadthPct < 40) {
        flags.push({ code: 'narrow', text: 'Up, but carried by a few coins' });
      }
      if (
        w.vsSolPp !== null && w.vsSolPp > 5 &&
        medDepth !== null && s.onchain.depthBps !== null && s.onchain.depthBps < medDepth
      ) {
        flags.push({ code: 'thin-liquidity', text: 'Outperforming SOL on thinner-than-median DEX liquidity' });
      }
    }
    s.flags = s.flags || {};
    s.flags[win] = flags;
  }
  result.medianDepthBps = medDepth;
  return result;
}

function fmtPp(x) {
  return `${x >= 0 ? '+' : ''}${x.toFixed(2)} pp`;
}
function fmtPct(x) {
  return `${x >= 0 ? '+' : ''}${x.toFixed(1)}%`;
}

/** Plain-text note built only from computed numbers. Returns an array of short paragraphs. */
export function writeNote(result, win) {
  const rows = result.sectors.filter((s) => s.windows[win].shareChangePp !== null && s.windows[win].n >= 3);
  if (!rows.length) return ['Not enough data for this window yet.'];
  const byShare = [...rows].sort((a, b) => b.windows[win].shareChangePp - a.windows[win].shareChangePp);
  const lead = byShare[0];
  const lag = byShare[byShare.length - 1];
  const out = [];
  const sol = result.solReturnPct[win];
  out.push(
    `Solana narratives, last ${win}: ${lead.label} gained the most share of Solana token market cap ` +
      `(${fmtPp(lead.windows[win].shareChangePp)}), while ${lag.label} lost the most (${fmtPp(lag.windows[win].shareChangePp)}).` +
      (sol !== null ? ` SOL itself moved ${fmtPct(sol)}.` : ''),
  );
  const lw = lead.windows[win];
  if (lw.topMover) {
    out.push(
      `${lead.label}: ${lw.breadthPct.toFixed(0)}% of its ${lw.n} coins rose. ` +
        `The biggest contributor was ${lw.topMover.symbol.toUpperCase()}.`,
    );
  }
  const thin = rows.filter((s) => (s.flags?.[win] || []).some((f) => f.code === 'thin-liquidity'));
  if (thin.length) {
    out.push(
      `Watch: ${thin.map((s) => s.label).join(', ')} outperformed SOL, but their tokens have less DEX liquidity ` +
        `per dollar of market cap than the median sector.`,
    );
  }
  const narrow = rows.filter((s) => (s.flags?.[win] || []).some((f) => f.code === 'narrow'));
  if (narrow.length) {
    out.push(`Narrow moves: ${narrow.map((s) => s.label).join(', ')} rose, but fewer than 40% of their coins did.`);
  }
  return out;
}

/** Append a compact history point; keep at most maxPoints. */
export function appendHistory(history, snapshot, maxPoints = 500) {
  const point = {
    ts: snapshot.generatedAt,
    sectors: Object.fromEntries(
      snapshot.variants.native.sectors.map((s) => [
        s.id,
        { mcap: s.marketCapUsd, share7d: s.windows['7d'].shareNowPct, liq: s.onchain.dexLiquidityUsd },
      ]),
    ),
    sectorsAll: Object.fromEntries(
      snapshot.variants.all.sectors.map((s) => [
        s.id,
        { mcap: s.marketCapUsd, share7d: s.windows['7d'].shareNowPct, liq: s.onchain.dexLiquidityUsd },
      ]),
    ),
  };
  const points = [...(history.points || []).filter((p) => p.ts !== point.ts), point];
  return { points: points.slice(-maxPoints) };
}
