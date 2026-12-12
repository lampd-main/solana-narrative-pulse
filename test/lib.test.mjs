import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pastMarketCap, isSolanaNative, solanaMint, buildUniverse, windowStats,
  computeSectors, flagSectors, writeNote, appendHistory, SECTORS,
} from '../scripts/lib.mjs';
import { apiConfig, buildSnapshot } from '../scripts/snapshot.mjs';

const P7 = 'price_change_percentage_7d_in_currency';
const P30 = 'price_change_percentage_30d_in_currency';
const coin = (id, mcap, r7, r30, extra = {}) => ({ id, symbol: id.slice(0, 4), name: id, market_cap: mcap, [P7]: r7, [P30]: r30, ...extra });

test('pastMarketCap reverses the percentage change', () => {
  assert.ok(Math.abs(pastMarketCap(coin('a', 110, 10, 0), '7d') - 100) < 1e-9);
  assert.ok(Math.abs(pastMarketCap(coin('a', 50, -50, 0), '7d') - 100) < 1e-9);
  assert.equal(pastMarketCap(coin('a', 100, null, 0), '7d'), null);
  assert.equal(pastMarketCap(coin('a', 100, -100, 0), '7d'), null);
  assert.equal(pastMarketCap(coin('a', 0, 5, 0), '7d'), null);
});

test('isSolanaNative and solanaMint read the platforms object', () => {
  assert.equal(isSolanaNative({ solana: 'MintA' }), true);
  assert.equal(isSolanaNative({ solana: 'MintA', ethereum: '0x1' }), false);
  assert.equal(isSolanaNative({ '': '' , solana: 'MintA' }), true);
  assert.equal(isSolanaNative(null), false);
  assert.equal(solanaMint({ solana: 'MintA' }), 'MintA');
  assert.equal(solanaMint({ ethereum: '0x1' }), null);
});

test('buildUniverse drops SOL, stablecoins and empty market caps', () => {
  const rows = [coin('solana', 1000, 1, 1), coin('usdc', 500, 0, 0), coin('jup', 100, 5, 5), coin('dead', 0, 0, 0)];
  const platforms = new Map([['jup', { solana: 'JUPmint' }]]);
  const u = buildUniverse(rows, ['usdc'], platforms);
  assert.deepEqual([...u.keys()], ['jup']);
  assert.equal(u.get('jup').mint, 'JUPmint');
  assert.equal(u.get('jup').native, true);
});

test('windowStats sums market caps, breadth and the top mover', () => {
  const st = windowStats([coin('a', 110, 10, 0), coin('b', 90, -10, 0), coin('c', 300, 50, 0)], '7d');
  assert.equal(st.n, 3);
  assert.equal(st.mcapNow, 500);
  assert.ok(Math.abs(st.mcapThen - (100 + 100 + 200)) < 1e-6);
  assert.ok(Math.abs(st.returnPct - 25) < 1e-6);
  assert.ok(Math.abs(st.breadthPct - 200 / 3) < 1e-6);
  assert.equal(st.topMover.id, 'c');
});

function fixture() {
  // Two sectors with data; the rest empty. AI gains share broadly; Memes lose share.
  const ai = ['ai1', 'ai2', 'ai3', 'ai4'].map((id, i) => coin(id, 200 + i * 10, 20, 40, { mint: `M_${id}`, native: true }));
  const memes = ['m1', 'm2', 'm3'].map((id) => coin(id, 300, -20, -30, { mint: `M_${id}`, native: true }));
  const universe = new Map([...ai, ...memes].map((c) => [c.id, c]));
  const sectorIds = new Map([
    ['ai-agents', new Set(ai.map((c) => c.id))],
    ['solana-meme-coins', new Set(memes.map((c) => c.id))],
  ]);
  const onchain = new Map([
    ...ai.map((c) => [c.mint, { liquidityUsd: 1, volume24hUsd: 2 }]),
    ...memes.map((c) => [c.mint, { liquidityUsd: 100, volume24hUsd: 50 }]),
  ]);
  const solRow = coin('solana', 1000, 5, 10);
  return { universe, sectorIds, onchain, solRow };
}

test('computeSectors: shares, SOL benchmark and onchain depth', () => {
  const r = computeSectors(fixture());
  const ai = r.sectors.find((s) => s.id === 'ai-agents');
  const memes = r.sectors.find((s) => s.id === 'solana-meme-coins');
  assert.equal(r.sectors.length, SECTORS.length);
  assert.ok(ai.windows['7d'].shareChangePp > 0);
  assert.ok(memes.windows['7d'].shareChangePp < 0);
  // Shares of the two non-empty sectors add up to 100% now and then.
  assert.ok(Math.abs(ai.windows['7d'].shareNowPct + memes.windows['7d'].shareNowPct - 100) < 1e-9);
  assert.ok(Math.abs(ai.windows['7d'].shareThenPct + memes.windows['7d'].shareThenPct - 100) < 1e-9);
  assert.ok(Math.abs(ai.windows['7d'].vsSolPp - 15) < 1e-9);
  assert.equal(ai.onchain.covered, 4);
  assert.ok(ai.onchain.depthBps < memes.onchain.depthBps);
  const empty = r.sectors.find((s) => s.id === 'gaming');
  assert.equal(empty.windows['7d'].shareChangePp, null);
});

test('flagSectors and writeNote use only computed numbers', () => {
  const r = computeSectors(fixture());
  flagSectors(r, '7d');
  const ai = r.sectors.find((s) => s.id === 'ai-agents');
  const memes = r.sectors.find((s) => s.id === 'solana-meme-coins');
  const codes = (s) => s.flags['7d'].map((f) => f.code);
  assert.ok(codes(ai).includes('rotation-in'));
  assert.ok(codes(ai).includes('thin-liquidity'));
  assert.ok(codes(memes).includes('rotation-out'));
  assert.deepEqual(codes(r.sectors.find((s) => s.id === 'gaming')), ['thin-sample']);
  const note = writeNote(r, '7d');
  assert.match(note[0], /AI Agents gained the most share/);
  assert.match(note[0], /Memes lost the most/);
  assert.ok(note.some((p) => p.startsWith('Watch: AI Agents')));
});

test('appendHistory replaces a same-timestamp point and caps length', () => {
  const r = computeSectors(fixture());
  const snap = { generatedAt: 't1', variants: { native: r, all: r } };
  let h = appendHistory({ points: [] }, snap);
  h = appendHistory(h, snap);
  assert.equal(h.points.length, 1);
  for (let i = 0; i < 5; i++) h = appendHistory(h, { ...snap, generatedAt: `t${i + 2}` }, 3);
  assert.equal(h.points.length, 3);
  assert.equal(h.points.at(-1).ts, 't6');
});

test('apiConfig picks the plan from the key that is set', () => {
  assert.equal(apiConfig({ CG_PRO_API_KEY: 'x' }).plan, 'pro');
  assert.equal(apiConfig({ CG_DEMO_API_KEY: 'x' }).headers['x-cg-demo-api-key'], 'x');
  assert.equal(apiConfig({}).onchainBase, 'https://api.geckoterminal.com/api/v2');
  assert.equal(apiConfig({ CG_GAP_MS: '0' }).gapMs, 0);
});

test('buildSnapshot runs end to end against a fake API', async () => {
  const mk = (id, mcap, r7, r30) => coin(id, mcap, r7, r30, { current_price: 1 });
  const solanaEco = [mk('solana', 1000, 5, 10), mk('usdc', 400, 0, 0), mk('ai1', 200, 20, 40), mk('ai2', 210, 15, 30),
    mk('ai3', 220, 10, 20), mk('m1', 300, -20, -30), mk('m2', 300, -25, -35), mk('m3', 300, -10, -20), mk('bridged', 100, 1, 1)];
  const lists = {
    'solana-ecosystem': solanaEco,
    stablecoins: [mk('usdc', 400, 0, 0)],
    'ai-agents': solanaEco.filter((c) => c.id.startsWith('ai')),
    'solana-meme-coins': solanaEco.filter((c) => c.id.startsWith('m')),
  };
  const coinsList = solanaEco.map((c) => ({
    id: c.id,
    platforms: c.id === 'bridged' ? { solana: 'BRmint', ethereum: '0x1' } : c.id === 'solana' ? {} : { solana: `M_${c.id}` },
  }));
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url, opts });
    const u = new URL(url);
    let body;
    if (u.pathname.endsWith('/coins/markets')) {
      const page = Number(u.searchParams.get('page') || 1);
      body = page === 1 ? lists[u.searchParams.get('category')] || [] : [];
    } else if (u.pathname.endsWith('/coins/list')) {
      body = coinsList;
    } else if (u.pathname.includes('/tokens/multi/')) {
      const addrs = u.pathname.split('/tokens/multi/')[1].split(',');
      body = { data: addrs.map((a) => ({ attributes: { address: a, total_reserve_in_usd: '1000', volume_usd: { h24: '500' } } })) };
    } else {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => body };
  };
  const snap = await buildSnapshot({
    env: { CG_DEMO_API_KEY: 'k', CG_GAP_MS: '0' }, fetchImpl, log: () => {}, now: new Date('2026-12-11T00:00:00Z'),
  });
  assert.equal(snap.plan, 'demo');
  assert.equal(snap.generatedAt, '2026-12-11T00:00:00.000Z');
  assert.equal(snap.variants.all.universeSize, 7);
  assert.equal(snap.variants.native.universeSize, 6);
  assert.ok(seen.every((s) => s.opts.headers['x-cg-demo-api-key'] === 'k'));
  assert.ok(seen.some((s) => s.url.startsWith('https://api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/')));
  const ai = snap.variants.native.sectors.find((s) => s.id === 'ai-agents');
  assert.ok(ai.windows['7d'].shareChangePp > 0);
  assert.equal(ai.onchain.dexLiquidityUsd, 3000);
  assert.ok(snap.variants.native.notes['7d'][0].includes('AI Agents'));
});

test('retryDelayMs uses Retry-After when present, else backoff', async () => {
  const { retryDelayMs } = await import('../scripts/snapshot.mjs');
  const withHeader = { headers: { get: (k) => (k === 'retry-after' ? '30' : null) } };
  const without = { headers: { get: () => null } };
  assert.equal(retryDelayMs(withHeader, 1), 30000);
  assert.equal(retryDelayMs(without, 1), 5000);
  assert.equal(retryDelayMs(without, 3), 20000);
  assert.equal(retryDelayMs(without, 8), 120000);
});
