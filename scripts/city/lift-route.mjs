/**
 * Lifts the motorway of the way to Poznań over the streets that pass under it, in the finished tiles.
 *
 *   node scripts/city/lift-route.mjs [public/city/trasa] [--dry]     (after build-tiles.mjs, before mend-tiles.mjs; needs Node 22.18+)
 *
 * The height model is older than parts of the S5: where the embankment of a viaduct is missing in it, regions.mjs lays
 * the motorway across the flat field, at the height of the street it should pass over. There the motorway gets a hill
 * with the clearance it needs, on embankment decks. Slip roads rise with it as far as the street at their other end and
 * the bridges above let them. A second run changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { appendPhoto, decodeTile, encodeTile, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';

const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? path.join(root, 'public/city/trasa')), DRY = process.argv.includes('--dry');
const HALF = T / 2, ROUTE = 14;
/** Length of the way up (m), and how fast a slip road may leave the height of the main road */
const REACH = 220, SLIP = 0.05;
/** Points this close to each other on the way up (m) */
const EVERY = 12;
const clearance = (kind) => (kind === LINE.rail ? 5.8 : kind === LINE.tram ? 5 : kind >= LINE.service ? 4.8 : 3);

const read = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const tiles = new Map();
for (const f of fs.readdirSync(dir)) {
  const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
  if (!m) continue;
  const data = read(path.join(dir, f)), t = decodeTile(data);
  delete t.base; delete t.step;
  const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; }; // see mend-tiles.mjs
  up(t.lines, 'width'); up(t.decks, 'width'); up(t.buildings, 'drop'); up(t.passages, 'half'); up(t.bumps, 'dir', 'half', 'length');
  tiles.set(`${m[1]}_${m[2]}`, { t, ox: (+m[1] + 0.5) * T, oz: (+m[2] + 0.5) * T, data });
}
const N = 26, S = 20;
function groundAt(x, z) {
  const q = tiles.get(`${Math.floor(x / T)}_${Math.floor(z / T)}`);
  if (!q) return NaN;
  const h = q.t.heights, u = (x - q.ox + HALF) / S, v = (z - q.oz + HALF) / S, i = Math.min(N - 2, Math.floor(u)), j = Math.min(N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * N + j, p = h[at], s = h[at + N + 1];
  if (fu > fv) { const r = h[at + N]; return p + (r - p) * fu + (s - r) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}

/** Calls fn(gap, x, z, lower, upper) where a street or track lies below a deck of the route */
function crossings(fn) {
  for (const { t, ox, oz } of tiles.values()) {
    const all = [...t.lines, ...t.decks].flatMap((l) => Array.from({ length: l.pts.length / 2 - 1 }, (_, i) => ({ l, i, ax: l.pts[i * 2] + ox, az: l.pts[i * 2 + 1] + oz, bx: l.pts[i * 2 + 2] + ox, bz: l.pts[i * 2 + 3] + oz })));
    const height = (s, k) => (s.l.y ? s.l.y[s.i] + (s.l.y[s.i + 1] - s.l.y[s.i]) * k : groundAt(s.ax + (s.bx - s.ax) * k, s.az + (s.bz - s.az) * k));
    for (const o of all) {
      if (!o.l.y) continue;
      for (const s of all) {
        if (s === o || s.l.kind === LINE.stream || (o.l.kind !== ROUTE && s.l.kind !== ROUTE)) continue;
        const [px, pz, qx, qz] = [s.bx - s.ax, s.bz - s.az, o.bx - o.ax, o.bz - o.az], det = px * qz - pz * qx;
        if (Math.abs(det) < 1e-6) continue;
        const k = ((o.ax - s.ax) * qz - (o.az - s.az) * qx) / det, m = ((o.ax - s.ax) * pz - (o.az - s.az) * px) / det;
        if (k < 0 || k > 1 || m < 0 || m > 1) continue;
        const [x, z] = [s.ax + px * k, s.az + pz * k];
        if (Math.abs(x - ox) <= HALF && Math.abs(z - oz) <= HALF) fn(height(o, m) - height(s, k), x, z, s.l, o.l);
      }
    }
  }
}
// Where it is too low, and what is above the route
const low = [], above = [];
crossings((gap, x, z, s, o) => {
  if (o.kind === ROUTE && s.kind !== ROUTE && o.flags & L_BRIDGE && gap > -2 && gap < clearance(s.kind) - 0.7) low.push({ x, z, up: clearance(s.kind) - gap, kind: s.kind });
  if (s.kind === ROUTE && gap > 2.4) above.push({ x, z, room: Math.max(0, gap - 4.8) });
});
const smooth = (v) => { const u = Math.max(0, Math.min(1, v)); return u * u * (3 - 2 * u); };
const C = 500, near = new Map();
for (const p of low) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = `${Math.floor(p.x / C) + a}_${Math.floor(p.z / C) + b}`; (near.get(k) ?? near.set(k, []).get(k)).push(p); }
const wanted = (x, z) => (near.get(`${Math.floor(x / C)}_${Math.floor(z / C)}`) ?? []).reduce((m, p) => Math.max(m, p.up * (1 - smooth(Math.hypot(x - p.x, z - p.z) / REACH))), 0);

// --- the route as a net of points, none of which may rise faster than its neighbours let it ---------------------
const nodes = new Map();
const node = (x, z, make) => {
  const [cx, cz] = [Math.round(x / 0.1), Math.round(z / 0.1)];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = nodes.get((cx + a) * 4194304 + cz + b); if (n && Math.abs(n.x - x) < 0.07 && Math.abs(n.z - z) < 0.07) return n; }
  if (!make) return null;
  const n = { x, z, cap: Infinity, up: 0, next: [] };
  nodes.set(cx * 4194304 + cz, n);
  return n;
};
/** The points of a way with more in between on the way up: [x, z, height or undefined] ... */
function dense({ l, ox, oz }) {
  const out = [];
  for (let i = 0; i < l.pts.length / 2; i++) {
    const [x, z, y] = [l.pts[i * 2] + ox, l.pts[i * 2 + 1] + oz, l.y?.[i]];
    if (i) {
      const [px, pz, py] = [l.pts[i * 2 - 2] + ox, l.pts[i * 2 - 1] + oz, l.y?.[i - 1]], n = Math.ceil(Math.hypot(x - px, z - pz) / EVERY);
      for (let k = 1; k < n; k++) { const q = [px + ((x - px) * k) / n, pz + ((z - pz) * k) / n]; if (wanted(...q) > 0) out.push([...q, l.y && py + ((y - py) * k) / n]); }
    }
    out.push([x, z, y]);
  }
  return out;
}
const ways = [];
for (const { t, ox, oz } of tiles.values()) for (const l of [...t.lines, ...t.decks]) if (l.kind === ROUTE) {
  const p = dense({ l, ox, oz });
  if (!p.some(([x, z]) => wanted(x, z) > 0)) continue;
  ways.push(l); l.dense = p;
  p.forEach(([x, z], i) => { const n = node(x, z, true); if (Number.isNaN(groundAt(x, z))) n.cap = 0; if (i) { const o = node(p[i - 1][0], p[i - 1][1]), d = Math.hypot(o.x - x, o.z - z); n.next.push([o, d]); o.next.push([n, d]); } });
}
for (const { t, ox, oz } of tiles.values()) for (const l of [...t.lines, ...t.decks]) if (l.kind !== ROUTE && l.kind >= LINE.track) for (let i = 0; i < l.pts.length; i += 2) { const n = node(l.pts[i] + ox, l.pts[i + 1] + oz); if (n) n.cap = 0; }
for (const n of nodes.values()) for (const p of above) if (Math.hypot(p.x - n.x, p.z - n.z) < 20) n.cap = Math.min(n.cap, p.room);
const queue = [...nodes.values()].filter((n) => n.cap < 20);
for (let k = 0; k < queue.length; k++) for (const [o, d] of queue[k].next) if (queue[k].cap + d * SLIP < o.cap - 1e-3) { o.cap = queue[k].cap + d * SLIP; queue.push(o); }
for (const n of nodes.values()) n.up = Math.min(n.cap, wanted(n.x, n.z));

// --- back into the tiles --------------------------------------------------------------------------------
const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };
let changed = 0;
for (const [k, { t, ox, oz, data }] of tiles) {
  if (!Buffer.from(encode(t)).equals(Buffer.from(data))) throw new Error(`${k}: does not come out as it went in`);
  const rise = (p) => node(p[0], p[1])?.up ?? 0;
  const part = (l, p) => { const q = { ...l, pts: p.flatMap(([x, z]) => [x - ox, z - oz]) }; delete q.dense; delete q.y; return q; };
  const [lines, decks] = [[], []];
  let any = false;
  for (const d of t.decks) {
    if (!d.dense?.some((p) => rise(p) > 0.02)) { decks.push(d); continue; }
    any = true;
    decks.push({ ...part(d, d.dense), y: d.dense.map((p) => p[2] + rise(p)) });
  }
  for (const l of t.lines) {
    if (!l.dense?.some((p) => rise(p) > 0.02)) { lines.push(l); continue; }
    any = true;
    // Stretches that rise become decks, the rest stays on the ground
    const p = l.dense, on = p.map((q, i) => i > 0 && Math.max(rise(p[i - 1]), rise(q)) > 0.02);
    for (let a = 0, i = 1; i < p.length; i++) if (i === p.length - 1 || on[i + 1] !== on[i]) {
      const run = p.slice(a, i + 1);
      if (on[i]) decks.push({ ...part(l, run), y: run.map((q) => groundAt(q[0], q[1]) + 0.02 + rise(q)) });
      else lines.push(part(l, run));
      a = i;
    }
  }
  if (!any) continue;
  changed++;
  t.lines = lines; t.decks = decks;
  if (!DRY) fs.writeFileSync(path.join(dir, `${k}.bin`), Buffer.from(encode(t)));
}
for (const p of low) { const n = [...nodes.values()].reduce((m, q) => { const d = Math.hypot(q.x - p.x, q.z - p.z); return d < m[0] ? [d, q] : m; }, [Infinity, null]); if (p.up - (n[1]?.up ?? 0) > 0.5) console.log(`still too low at ${p.x.toFixed(0)},${p.z.toFixed(0)}: rises ${n[1]?.up.toFixed(1)} of ${p.up.toFixed(1)} m`); }
console.log({ crossings: low.length, ways: ways.length, changed });
if (changed && !DRY) { const f = path.join(dir, 'index.json'), list = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...list, v: `${list.v.split('-')[0]}-${Date.now().toString(36)}` })); }
