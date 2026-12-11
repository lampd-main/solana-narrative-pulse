// Solana Narrative Pulse front end. Reads data/latest.json and data/history.json (written by scripts/snapshot.mjs).
const state = { win: '7d', variant: 'native', sort: { key: 'shareChangePp', dir: -1 }, latest: null, history: null, histSector: null };
const $ = (s) => document.querySelector(s);
const tip = $('#tip');
const NS = 'http://www.w3.org/2000/svg';

const usd = (x) => {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  const a = Math.abs(x);
  const sign = x < 0 ? '-' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(0)}k`;
  return `${sign}$${a.toFixed(0)}`;
};
const pct = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : ''}${x.toFixed(d)}%`);
const pp = (x) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : ''}${x.toFixed(2)} pp`);
const num = (x, d = 0) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : x.toFixed(d));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = ev.clientX + 14;
  let y = ev.clientY + 14;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => { tip.hidden = true; };

const FLAG_ICON = { 'rotation-in': '▲', 'rotation-out': '▼', narrow: '◆', 'thin-liquidity': '⚠', 'thin-sample': '…' };
const FLAG_CLASS = { 'rotation-in': 'in', 'rotation-out': 'out', 'thin-sample': 'thin-sample' };
const flagHtml = (f) => `<span class="flag ${FLAG_CLASS[f.code] || ''}" title="${esc(f.text)}">${FLAG_ICON[f.code] || ''} ${esc(f.text)}</span>`;

function current() {
  return state.latest.variants[state.variant];
}

function renderKpis() {
  const v = current();
  const t = v.totals[state.win];
  const rows = v.sectors.filter((s) => s.windows[state.win].shareChangePp !== null && s.windows[state.win].n >= 3);
  const best = [...rows].sort((a, b) => b.windows[state.win].shareChangePp - a.windows[state.win].shareChangePp)[0];
  const worst = [...rows].sort((a, b) => a.windows[state.win].shareChangePp - b.windows[state.win].shareChangePp)[0];
  const cards = [
    ['Solana tokens tracked', usd(t.mcapNow), `${v.universeSize} coins, ${pct(t.returnPct)} in ${state.win}`],
    ['SOL', state.latest.sol.price ? `$${state.latest.sol.price.toFixed(2)}` : '–', `${pct(v.solReturnPct[state.win])} in ${state.win}`],
    ['Most share gained', best ? best.label : '–', best ? pp(best.windows[state.win].shareChangePp) : ''],
    ['Most share lost', worst ? worst.label : '–', worst ? pp(worst.windows[state.win].shareChangePp) : ''],
  ];
  $('#kpis').innerHTML = cards.map(([l, val, s]) => `<div class="kpi"><div class="l">${esc(l)}</div><div class="v">${esc(val)}</div><div class="s">${esc(s)}</div></div>`).join('');
}

function renderBars() {
  const box = $('#bars');
  box.innerHTML = '';
  const v = current();
  const rows = v.sectors
    .map((s) => ({ s, w: s.windows[state.win] }))
    .filter((r) => r.w.shareChangePp !== null)
    .sort((a, b) => b.w.shareChangePp - a.w.shareChangePp);
  if (!rows.length) { box.innerHTML = '<p class="empty">No sector has data for this window.</p>'; return; }
  const W = 760, rowH = 30, labelW = 150, valW = 80, top = 8;
  const H = top + rows.length * rowH + 22;
  const max = Math.max(...rows.map((r) => Math.abs(r.w.shareChangePp)), 0.01);
  const plotL = labelW, plotR = W - valW;
  const mid = (plotL + plotR) / 2;
  const scale = (plotR - plotL) / 2 / max;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Share change by sector over ${state.win}` }, box);
  for (const f of [-1, -0.5, 0.5, 1]) {
    const x = mid + f * max * scale;
    el('line', { x1: x, x2: x, y1: top, y2: H - 20, class: 'grid' }, svg);
    const t = el('text', { x, y: H - 6, 'text-anchor': 'middle' }, svg);
    t.textContent = `${f * max >= 0 ? '+' : ''}${(f * max).toFixed(2)}`;
  }
  el('line', { x1: mid, x2: mid, y1: top, y2: H - 20, class: 'zero' }, svg);
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    const val = r.w.shareChangePp;
    const len = Math.max(Math.abs(val) * scale, 2);
    const x = val >= 0 ? mid : mid - len;
    const lab = el('text', { x: 0, y: y + rowH / 2 + 4, class: 'lbl' }, svg);
    lab.textContent = r.s.label;
    const g = el('g', {}, svg);
    const hit = el('rect', { x: plotL, y, width: plotR - plotL + valW, height: rowH, class: 'hit' }, g);
    // 4px rounded data-end, square at the zero line.
    const bh = 14, by = y + (rowH - bh) / 2, rr = Math.min(4, len / 2);
    const d = val >= 0
      ? `M${x},${by} h${len - rr} a${rr},${rr} 0 0 1 ${rr},${rr} v${bh - 2 * rr} a${rr},${rr} 0 0 1 -${rr},${rr} h-${len - rr} z`
      : `M${x + len},${by} h-${len - rr} a${rr},${rr} 0 0 0 -${rr},${rr} v${bh - 2 * rr} a${rr},${rr} 0 0 0 ${rr},${rr} h${len - rr} z`;
    const bar = el('path', { d, class: 'bar', fill: val >= 0 ? 'var(--gain)' : 'var(--loss)' }, g);
    const vt = el('text', { x: val >= 0 ? mid + len + 6 : mid - len - 6, y: y + rowH / 2 + 4, 'text-anchor': val >= 0 ? 'start' : 'end', class: 'val' }, g);
    vt.textContent = pp(val);
    const html = `<b>${esc(r.s.label)}</b><br>Share: ${num(r.w.shareThenPct, 2)}% → ${num(r.w.shareNowPct, 2)}% (${pp(val)})<br>` +
      `Sector return: ${pct(r.w.returnPct)} · vs SOL: ${pp(r.w.vsSolPp).replace(' pp', ' pts')}<br>Breadth: ${num(r.w.breadthPct)}% of ${r.w.n} coins up` +
      (r.w.topMover ? `<br>Biggest $ move: ${esc(r.w.topMover.symbol.toUpperCase())} (${usd(r.w.topMover.deltaUsd)})` : '');
    hit.addEventListener('mousemove', (ev) => { bar.classList.add('on'); showTip(html, ev); });
    hit.addEventListener('mouseleave', () => { bar.classList.remove('on'); hideTip(); });
  });
}

function renderNotes() {
  const notes = current().notes[state.win] || [];
  $('#notes').innerHTML = notes.map((p) => `<p>${esc(p)}</p>`).join('');
}

const COLS = [
  ['label', 'Sector', (s) => esc(s.label), (s) => s.label],
  ['marketCapUsd', 'Market cap', (s) => usd(s.marketCapUsd), (s) => s.marketCapUsd],
  ['returnPct', 'Return', (s, w) => pct(w.returnPct), (s, w) => w.returnPct],
  ['vsSolPp', 'vs SOL', (s, w) => pp(w.vsSolPp).replace(' pp', ' pts'), (s, w) => w.vsSolPp],
  ['breadthPct', 'Breadth', (s, w) => (w.n ? `${num(w.breadthPct)}% of ${w.n}` : '–'), (s, w) => w.breadthPct],
  ['shareNowPct', 'Share now', (s, w) => (w.shareNowPct === null ? '–' : `${num(w.shareNowPct, 2)}%`), (s, w) => w.shareNowPct],
  ['shareChangePp', 'Share change', (s, w) => pp(w.shareChangePp), (s, w) => w.shareChangePp],
  ['dexLiquidityUsd', 'DEX liquidity', (s) => usd(s.onchain.dexLiquidityUsd), (s) => s.onchain.dexLiquidityUsd],
  ['depthBps', 'Depth', (s) => (s.onchain.depthBps === null ? '–' : `$${num(s.onchain.depthBps, 0)}`), (s) => s.onchain.depthBps],
  ['turnover', 'Turnover', (s) => (s.onchain.turnover === null ? '–' : `${num(s.onchain.turnover, 2)}×`), (s) => s.onchain.turnover],
];

function renderTable() {
  const v = current();
  const key = state.sort.key;
  const col = COLS.find((c) => c[0] === key);
  const rows = [...v.sectors].sort((a, b) => {
    const x = col[3](a, a.windows[state.win]);
    const y = col[3](b, b.windows[state.win]);
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * state.sort.dir;
  });
  const head = COLS.map((c) => `<th data-key="${c[0]}" aria-sort="${c[0] === key ? (state.sort.dir < 0 ? 'descending' : 'ascending') : 'none'}">${c[1]}</th>`).join('') + '<th>Flags</th>';
  const body = rows.map((s) => {
    const w = s.windows[state.win];
    const flags = (s.flags?.[state.win] || []).map(flagHtml).join('');
    return `<tr>${COLS.map((c) => `<td>${c[2](s, w)}</td>`).join('')}<td class="flags">${flags}</td></tr>`;
  }).join('');
  const t = $('#table');
  t.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  t.querySelectorAll('th[data-key]').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.key;
    state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : -1 };
    renderTable();
  }));
}

function renderHistory() {
  const box = $('#hist');
  box.innerHTML = '';
  const pts = (state.history?.points || []).map((p) => {
    const src = state.variant === 'all' ? p.sectorsAll : p.sectors;
    const s = src?.[state.histSector];
    return s && Number.isFinite(s.share7d) ? { t: new Date(p.ts), v: s.share7d, liq: s.liq } : null;
  }).filter(Boolean);
  if (pts.length < 2) {
    box.innerHTML = `<p class="empty">The history grows with each scheduled snapshot. ${pts.length} point${pts.length === 1 ? '' : 's'} so far.</p>`;
    return;
  }
  const W = 760, H = 240, L = 48, R = 16, T = 12, B = 28;
  const t0 = pts[0].t.getTime(), t1 = pts.at(-1).t.getTime();
  let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  const pad = (hi - lo) * 0.15 || 0.5; lo = Math.max(0, lo - pad); hi += pad;
  const x = (t) => L + ((t - t0) / Math.max(t1 - t0, 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Sector share over time' }, box);
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }, svg);
    const t = el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg);
    t.textContent = `${v.toFixed(1)}%`;
  }
  const fmtD = (d) => d.toISOString().slice(5, 10);
  [pts[0], pts[Math.floor(pts.length / 2)], pts.at(-1)].forEach((p, i) => {
    const t = el('text', { x: x(p.t.getTime()), y: H - 8, 'text-anchor': ['start', 'middle', 'end'][i] }, svg);
    t.textContent = fmtD(p.t);
  });
  el('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t.getTime())},${y(p.v)}`).join(' '), fill: 'none', stroke: 'var(--gain)', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
  const cross = el('line', { y1: T, y2: H - B, class: 'zero', visibility: 'hidden' }, svg);
  const dot = el('circle', { r: 4, fill: 'var(--gain)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' }, svg);
  const hit = el('rect', { x: L, y: T, width: W - L - R, height: H - T - B, class: 'hit' }, svg);
  hit.addEventListener('mousemove', (ev) => {
    const r = svg.getBoundingClientRect();
    const mx = ((ev.clientX - r.left) / r.width) * W;
    let best = pts[0];
    for (const p of pts) if (Math.abs(x(p.t.getTime()) - mx) < Math.abs(x(best.t.getTime()) - mx)) best = p;
    const px = x(best.t.getTime());
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', y(best.v)); dot.setAttribute('visibility', 'visible');
    showTip(`<b>${best.t.toISOString().slice(0, 16).replace('T', ' ')} UTC</b><br>Share: ${best.v.toFixed(2)}%<br>DEX liquidity: ${usd(best.liq)}`, ev);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); hideTip(); });
}

function renderMeta() {
  const l = state.latest;
  $('#meta').textContent = `Snapshot ${l.generatedAt.slice(0, 16).replace('T', ' ')} UTC · ${l.apiCalls} CoinGecko API calls · ` +
    `${state.variant === 'native' ? 'Solana-native tokens only (Solana is the only listed platform)' : 'All tokens with a Solana contract, including bridged ones'}.`;
}

function render() {
  renderKpis(); renderBars(); renderNotes(); renderTable(); renderHistory(); renderMeta();
}

function bindControls() {
  document.querySelectorAll('[data-win]').forEach((b) => b.addEventListener('click', () => {
    state.win = b.dataset.win;
    document.querySelectorAll('[data-win]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  document.querySelectorAll('[data-var]').forEach((b) => b.addEventListener('click', () => {
    state.variant = b.dataset.var;
    document.querySelectorAll('[data-var]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  $('#histSector').addEventListener('change', (e) => { state.histSector = e.target.value; renderHistory(); });
}

async function load() {
  try {
    const [latest, history] = await Promise.all([
      fetch('data/latest.json', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('missing'); return r.json(); }),
      fetch('data/history.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { points: [] })).catch(() => ({ points: [] })),
    ]);
    state.latest = latest;
    state.history = history;
    const sel = $('#histSector');
    sel.innerHTML = latest.variants.native.sectors.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('');
    state.histSector = latest.variants.native.sectors[0].id;
    $('#status').hidden = true;
    bindControls();
    render();
  } catch {
    $('#status').textContent = 'No data yet. Run "npm run snapshot" to create docs/data/latest.json.';
  }
}
load();
