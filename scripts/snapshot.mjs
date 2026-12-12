#!/usr/bin/env node
// Builds docs/data/latest.json and appends to docs/data/history.json.
// Usage: CG_PRO_API_KEY=... node scripts/snapshot.mjs   (or CG_DEMO_API_KEY, or no key)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  SECTORS, WINDOWS, buildUniverse, computeSectors, flagSectors, writeNote, appendHistory,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'docs', 'data');

export function apiConfig(env = process.env) {
  const cfg = baseConfig(env);
  if (env.CG_GAP_MS !== undefined && env.CG_GAP_MS !== '') cfg.gapMs = Number(env.CG_GAP_MS);
  return cfg;
}

function baseConfig(env) {
  if (env.CG_PRO_API_KEY) {
    return {
      plan: 'pro',
      base: 'https://pro-api.coingecko.com/api/v3',
      onchainBase: 'https://pro-api.coingecko.com/api/v3/onchain',
      headers: { 'x-cg-pro-api-key': env.CG_PRO_API_KEY },
      gapMs: 250,
    };
  }
  if (env.CG_DEMO_API_KEY) {
    return {
      plan: 'demo',
      base: 'https://api.coingecko.com/api/v3',
      onchainBase: 'https://api.coingecko.com/api/v3/onchain',
      headers: { 'x-cg-demo-api-key': env.CG_DEMO_API_KEY },
      gapMs: 2500,
    };
  }
  return {
    plan: 'public',
    base: 'https://api.coingecko.com/api/v3',
    onchainBase: 'https://api.geckoterminal.com/api/v2',
    headers: {},
    gapMs: 7000,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wait time before a retry: the server's Retry-After header when it sends one, else exponential backoff.
export function retryDelayMs(res, attempt) {
  const header = res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
  const secs = header !== null && header !== undefined ? Number(header) : NaN;
  if (Number.isFinite(secs) && secs >= 0) return Math.min(180000, Math.max(1000, secs * 1000));
  return Math.min(120000, 5000 * 2 ** (attempt - 1));
}

export function makeClient(cfg, fetchImpl = globalThis.fetch, log = console.error) {
  let last = 0;
  let calls = 0;
  const maxAttempts = cfg.plan === 'public' ? 8 : 5;
  async function get(url) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const wait = last + cfg.gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      calls += 1;
      const res = await fetchImpl(url, { headers: { accept: 'application/json', ...cfg.headers } });
      if (res.status === 429 || res.status >= 500) {
        const backoff = retryDelayMs(res, attempt);
        log(`  ${res.status} on ${redact(url)}; retry ${attempt} in ${Math.round(backoff / 1000)}s`);
        await sleep(cfg.gapMs === 0 ? 0 : backoff);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${redact(url)}`);
      return res.json();
    }
    throw new Error(`Gave up after retries: ${redact(url)}`);
  }
  return { get, calls: () => calls };
}

function redact(url) {
  return url.replace(/(api_key=)[^&]+/i, '$1***');
}

async function marketsPages(client, cfg, category, pages) {
  const rows = [];
  for (let page = 1; page <= pages; page++) {
    const url =
      `${cfg.base}/coins/markets?vs_currency=usd&category=${encodeURIComponent(category)}` +
      `&order=market_cap_desc&per_page=250&page=${page}&price_change_percentage=7d,30d`;
    const batch = await client.get(url);
    if (!Array.isArray(batch)) throw new Error(`Unexpected markets response for ${category}`);
    rows.push(...batch);
    if (batch.length < 250) break;
  }
  return rows;
}

async function onchainTokens(client, cfg, mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const url = `${cfg.onchainBase}/networks/solana/tokens/multi/${chunk.join(',')}`;
    const json = await client.get(url);
    for (const d of json.data || []) {
      const a = d.attributes || {};
      if (!a.address) continue;
      out.set(a.address, {
        liquidityUsd: Number(a.total_reserve_in_usd) || 0,
        volume24hUsd: Number(a.volume_usd?.h24) || 0,
      });
    }
  }
  return out;
}

export async function buildSnapshot({ env = process.env, fetchImpl, log = console.error, now = new Date() } = {}) {
  const cfg = apiConfig(env);
  const client = makeClient(cfg, fetchImpl, log);
  const universePages = Number(env.UNIVERSE_PAGES || 2);
  const sectorPages = Number(env.SECTOR_PAGES || 2);
  log(`Plan: ${cfg.plan}. Universe pages: ${universePages}. Sector pages: ${sectorPages}.`);

  log('Fetching Solana ecosystem markets...');
  const solanaRows = await marketsPages(client, cfg, 'solana-ecosystem', universePages);
  const solRow = solanaRows.find((r) => r.id === 'solana') ||
    (await client.get(`${cfg.base}/coins/markets?vs_currency=usd&ids=solana&price_change_percentage=7d,30d`))[0];

  log('Fetching stablecoin list...');
  const stableRows = await marketsPages(client, cfg, 'stablecoins', 1);

  log('Fetching coin platforms (contract addresses)...');
  const list = await client.get(`${cfg.base}/coins/list?include_platform=true`);
  const platformsById = new Map(list.map((c) => [c.id, c.platforms || {}]));

  const sectorIds = new Map();
  const sectorRows = new Map();
  for (const s of SECTORS) {
    log(`Fetching sector ${s.id}...`);
    const rows = await marketsPages(client, cfg, s.id, sectorPages);
    sectorIds.set(s.id, new Set(rows.map((r) => r.id)));
    sectorRows.set(s.id, rows);
  }

  // Sector membership can include Solana coins ranked below the universe cut; add them if they are Solana-ecosystem tokens.
  const allRows = [...solanaRows];
  const seen = new Set(solanaRows.map((r) => r.id));
  for (const rows of sectorRows.values()) {
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      const p = platformsById.get(r.id);
      if (p && p.solana) {
        allRows.push(r);
        seen.add(r.id);
      }
    }
  }

  const stableIds = stableRows.map((r) => r.id);
  const universeAll = buildUniverse(allRows, stableIds, platformsById);
  const universeNative = new Map([...universeAll].filter(([, c]) => c.native));

  // Onchain layer for the top 15 coins with a Solana mint in each sector (both variants).
  const mints = new Set();
  for (const u of [universeAll, universeNative]) {
    for (const s of SECTORS) {
      const ids = sectorIds.get(s.id);
      [...u.values()]
        .filter((c) => ids.has(c.id) && c.mint)
        .sort((a, b) => b.market_cap - a.market_cap)
        .slice(0, 15)
        .forEach((c) => mints.add(c.mint));
    }
  }
  log(`Fetching Solana DEX data for ${mints.size} tokens...`);
  const onchain = await onchainTokens(client, cfg, [...mints]);

  const variants = {};
  for (const [name, universe] of [['native', universeNative], ['all', universeAll]]) {
    const result = computeSectors({ universe, sectorIds, onchain, solRow });
    for (const w of WINDOWS) flagSectors(result, w);
    result.notes = Object.fromEntries(WINDOWS.map((w) => [w, writeNote(result, w)]));
    result.universeSize = universe.size;
    variants[name] = result;
  }

  return {
    generatedAt: now.toISOString(),
    source: 'CoinGecko API (market data and onchain DEX data)',
    plan: cfg.plan,
    apiCalls: client.calls(),
    sol: {
      price: solRow?.current_price ?? null,
      marketCapUsd: solRow?.market_cap ?? null,
    },
    variants,
  };
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function main() {
  const snap = await buildSnapshot();
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(path.join(DATA_DIR, 'latest.json'), JSON.stringify(snap, null, 1));
  const histFile = path.join(DATA_DIR, 'history.json');
  const history = appendHistory(await readJson(histFile, { points: [] }), snap);
  await writeFile(histFile, JSON.stringify(history));
  console.error(`Done: ${snap.apiCalls} API calls. History points: ${history.points.length}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
