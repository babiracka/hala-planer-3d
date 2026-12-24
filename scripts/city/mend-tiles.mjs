/**
 * Mends finished tiles in place, for the times the map data cannot be built anew.
 *
 *   node scripts/city/mend-tiles.mjs [public/city] [--dry]     (after build-tiles.mjs and aerial.mjs; needs Node 22.18+)
 *   node scripts/city/build-traffic.mjs && node scripts/city/build-transit.mjs     (they take their heights from the tiles)
 *
 * decks.mjs lets a ramp of 5.5 % run down from every bridge until it meets the next one: between two bridges close by
 * the street sags like a V, and where ways part on one bridge the lanes stand at different heights. On the way to Poznań
 * some points of slip roads took the height of the motorway next to or above them, and stick out like spikes. So:
 *  0. what no street climbs is cut off, down to the clearance over whatever is below. Then decks are only raised:
 *  1. dips between higher places on both sides are filled up to a gentle slope,
 *  2. ways that overlap come up to the higher one, those beside them come along,
 *  3. ends on the ground stay on it, and whatever crosses above keeps its clearance.
 * Lamps, benches and traffic lights on these decks come along. Run it once on fresh tiles: a second run would raise
 * some places a little further. The roads of the underpasses (src/city/underpass.ts) are added to the map of the whole
 * city as well.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { appendPhoto, decodeTile, encodeTile, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { UNDERPASS_ROADS } from '../../src/city/underpass.ts';
import { root } from './street-tiles.mjs';

const own = path.join(root, 'public/city');
const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? own), DRY = process.argv.includes('--dry');
const HALF = T / 2;
/** Slope that is left in a dip, how far to both sides its edges are looked for, and what is too little to bother (m) */
const GENTLE = 0.012, LOOK = 200, LITTLE = 0.3;
/** How fast the raise may grow along a deck (m per m) */
const RATE = 0.04;
/** The same for a side street: it meets the edge of the deck, not its axis */
const SIDE_RATE = 0.01;
/** Lower than this above the terrain a deck stays where it is (m) */
const LOW = 0.15;
const CLEAR = 4.8;
/** Steeper than this is a mistake of the data, and what is left of it (slope) */
const SPIKE = 0.12, CLIMB = 0.08;
/** The game evens out less than this between ways that overlap (BLEND in src/city/cityWorld.ts) */
const STEP = 0.5;

const read = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const tiles = new Map();
for (const f of fs.readdirSync(dir)) {
  const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
  if (!m) continue;
  const data = read(path.join(dir, f)), t = decodeTile(data);
  if (t.base) throw new Error('mountain tiles have a road of their own');
  delete t.base; delete t.step; // encodeTile takes tiles without them for ordinary ones
  // Written as whole steps, cut off rather than rounded: 0.3 must not come out as 2 of them
  const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; };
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

// --- nodes and stretches --------------------------------------------------------
const nodes = [], byCell = new Map();
/** The node at a point; tiles round the same point by up to a step of 2 cm */
function node(x, z, make = true) {
  const cx = Math.round(x / 0.1), cz = Math.round(z / 0.1);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = byCell.get((cx + a) * 4194304 + cz + b); if (n && Math.abs(n.x - x) < 0.07 && Math.abs(n.z - z) < 0.07) return n; }
  if (!make) return null;
  const n = { id: nodes.length, x, z, y: -Infinity, up: 0, cap: Infinity, cut: 0, segs: [] };
  byCell.set(cx * 4194304 + cz, n); nodes.push(n);
  return n;
}
const segs = [], known = new Set();
const drives = (k) => k >= LINE.service || k === LINE.tram;
for (const { t, ox, oz } of tiles.values()) for (const d of t.decks) for (let q = 1; q < d.y.length; q++) {
  const a = node(d.pts[q * 2 - 2] + ox, d.pts[q * 2 - 1] + oz), b = node(d.pts[q * 2] + ox, d.pts[q * 2 + 1] + oz), k = `${a.id}_${b.id}_${d.kind}`;
  if (a === b || known.has(k)) continue;
  known.add(k);
  a.y = Math.max(a.y, d.y[q - 1]); b.y = Math.max(b.y, d.y[q]);
  if (d.flags & L_BRIDGE) a.over = b.over = true;
  const s = { a, b, kind: d.kind, w: d.width, len: Math.hypot(b.x - a.x, b.z - a.z) };
  segs.push(s); a.segs.push(s); b.segs.push(s);
}
const other = (s, n) => (s.a === n ? s.b : s.a);
const turn = (n, s, o) => { const [p, q] = [other(s, n), other(o, n)]; return ((p.x - n.x) * (q.x - n.x) + (p.z - n.z) * (q.z - n.z)) / s.len / o.len; };
for (const s of segs) s.rate = [s.a, s.b].some((n) => { const all = n.segs.filter((o) => o !== s && drives(o.kind)); return all.length > 1 && !all.some((o) => turn(n, s, o) < -0.7); }) ? SIDE_RATE : RATE;
const C = 30, grid = new Map(), ck = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
for (const s of segs) { const n = Math.ceil(s.len / 10); for (const k of new Set(Array.from({ length: n + 1 }, (_, i) => ck(s.a.x + ((s.b.x - s.a.x) * i) / n, s.a.z + ((s.b.z - s.a.z) * i) / n)))) (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
const around = (x, z) => { const out = new Set(); for (const a of [-C, 0, C]) for (const b of [-C, 0, C]) for (const s of grid.get(ck(x + a, z + b)) ?? []) out.add(s); return out; };
const project = (x, z, s) => { const [dx, dz] = [s.b.x - s.a.x, s.b.z - s.a.z], t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (s.len * s.len))); return [Math.hypot(x - s.a.x - dx * t, z - s.a.z - dz * t), t]; };
const mix = (s, t, key) => s.a[key] + (s.b[key] - s.a[key]) * t;

// --- 0. spikes ------------------------------------------------------------------------
{
  const queue = [];
  for (const s of segs) if (s.kind >= LINE.service && Math.abs(s.a.y - s.b.y) > Math.max(0.4, s.len * SPIKE)) queue.push(s.a.y < s.b.y ? s.a : s.b);
  const floorOf = (n) => {
    if (n.floor !== undefined) return n.floor;
    n.floor = groundAt(n.x, n.z) + 0.02;
    if (Number.isNaN(n.floor)) return (n.floor = n.y);
    // Streets on the ground under a bridge are not looked up: it stays this high over the terrain
    if (n.y - n.floor > CLEAR && n.over) n.floor += CLEAR;
    for (const e of n.segs) for (const o of around(n.x, n.z)) {
      const [px, pz, qx, qz] = [e.b.x - e.a.x, e.b.z - e.a.z, o.b.x - o.a.x, o.b.z - o.a.z], det = px * qz - pz * qx;
      if (Math.abs(det) < 1e-6) continue;
      const k = ((o.a.x - e.a.x) * qz - (o.a.z - e.a.z) * qx) / det, t = ((o.a.x - e.a.x) * pz - (o.a.z - e.a.z) * px) / det;
      if (k > 0 && k < 1 && t > 0 && t < 1 && mix(e, k, 'y') - mix(o, t, 'y') > 2.4) n.floor = Math.max(n.floor, mix(o, t, 'y') + (o.kind === LINE.rail ? 5.4 : CLEAR));
    }
    return (n.floor = Math.min(n.floor, n.y));
  };
  for (const n of nodes) n.was = n.y;
  for (let k = 0; k < queue.length; k++) for (const s of queue[k].segs) {
    if (s.kind < LINE.service) continue;
    const o = other(s, queue[k]), y = Math.max(queue[k].y + s.len * CLIMB, floorOf(o));
    if (y < o.y - 0.02) { o.y = y; o.cut = o.was - y; queue.push(o); }
  }
}

// --- how far each may rise --------------------------------------------------------
for (const n of nodes) {
  const g = groundAt(n.x, n.z);
  n.ties = [];
  if (!(n.y - g > LOW) || n.segs.some((s) => s.kind === LINE.rail)) { n.cap = 0; continue; }
  const w = Math.max(...n.segs.map((s) => s.w));
  for (const o of around(n.x, n.z)) {
    if (o.a === n || o.b === n) continue;
    const [d, t] = project(n.x, n.z, o), gap = mix(o, t, 'y') - n.y;
    if (d < (w + o.w) / 2 + 1.5 && gap > 2.4) n.cap = Math.min(n.cap, Math.max(0, gap - CLEAR));
    if (d < (w + o.w) / 2 + 2.5 && Math.abs(gap) < 2.2 && drives(o.kind)) n.ties.push([o, t, d < (w + o.w) / 2 - 0.3 && n.segs.some((s) => drives(s.kind))]);
  }
}
for (const { t, ox, oz } of tiles.values()) for (const l of t.lines) for (let q = 0; q < l.pts.length; q += 2) { const n = l.kind >= LINE.path || l.kind === LINE.tram ? node(l.pts[q] + ox, l.pts[q + 1] + oz, false) : null; if (n) n.cap = 0; } // goes on on the ground
for (let round = 0; round < 3; round++) {
  // No further than what overlaps can follow
  if (round) for (const n of nodes) for (const [o, t, over] of n.ties) if (over && Math.abs(mix(o, t, 'y') - n.y) < STEP) n.cap = Math.min(n.cap, mix(o, t, 'cap') + STEP / 2);
  const queue = nodes.filter((n) => n.cap < 20);
  for (let k = 0; k < queue.length; k++) { const n = queue[k]; for (const s of n.segs) { const o = other(s, n), v = n.cap + s.len * s.rate; if (v < o.cap - 1e-4) { o.cap = v; queue.push(o); } } }
}

// --- 1. dips ------------------------------------------------------------------------
/** The highest gentle line that comes down to a node from one side */
function from(n, first) {
  let p = n, c = other(first, n), s = first.len, best = -Infinity;
  const seen = new Set([n]);
  while (s < LOOK && !seen.has(c)) {
    seen.add(c); best = Math.max(best, c.y - s * GENTLE);
    let next = null;
    for (const e of c.segs) { const q = other(e, c); if (q === p || !drives(e.kind)) continue; const k = ((q.x - c.x) * (c.x - p.x) + (q.z - c.z) * (c.z - p.z)) / e.len / Math.hypot(c.x - p.x, c.z - p.z); if (k > 0.85 && (!next || k > next[0])) next = [k, q, e.len]; }
    if (!next) break;
    p = c; c = next[1]; s += next[2];
  }
  return best;
}
for (const n of nodes) {
  if (!n.cap) continue;
  const mine = n.segs.filter((s) => drives(s.kind)), side = mine.map((s) => from(n, s));
  for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
    if (turn(n, mine[i], mine[j]) < -0.8) n.up = Math.max(n.up, Math.min(side[i], side[j]) - n.y - LITTLE);
  }
  n.up = Math.min(n.up, n.cap);
}
// --- 2. what joins, overlaps or lies beside ---------------------------------------------
function spread() {
  const queue = nodes.filter((n) => n.up > 0.01);
  for (let k = 0; k < queue.length; k++) { const n = queue[k]; for (const s of n.segs) { const o = other(s, n), v = Math.min(o.cap, n.up - s.len * s.rate); if (v > o.up + 0.005) { o.up = v; queue.push(o); } } }
}
spread();
{ // once and from the state before: on a slope two ways would lift each other for ever
  const was = nodes.map((n) => n.up), upAt = (o, t) => was[o.a.id] + (was[o.b.id] - was[o.a.id]) * t;
  for (const n of nodes) for (const [o, t, over] of n.ties) {
    const y = mix(o, t, 'y') + upAt(o, t), step = y - n.y - was[n.id];
    if (over ? step > STEP && step < 2.2 : upAt(o, t) > n.up) n.up = Math.max(n.up, Math.min(n.cap, over ? y - n.y : upAt(o, t)));
  }
  spread();
}

// --- back into the tiles --------------------------------------------------------------
const MIN = 0.05;
let [changed, moved, cut, most] = [0, 0, 0, 0];
const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };
for (const [k, { t, ox, oz, data }] of tiles) {
  if (!Buffer.from(encode(t)).equals(Buffer.from(data))) throw new Error(`${k}: does not come out as it went in`);
  let any = false;
  for (const d of t.decks) d.y = d.y.map((y, i) => { const n = node(d.pts[i * 2] + ox, d.pts[i * 2 + 1] + oz, false); if (!n || Math.max(n.up, n.cut) < MIN) return y; any = true; moved++; most = Math.max(most, n.up); if (n.cut >= MIN) cut++; return y + n.up - n.cut; });
  if (!any) continue;
  changed++;
  if (!DRY) fs.writeFileSync(path.join(dir, `${k}.bin`), Buffer.from(encode(t)));
}
console.log({ tiles: tiles.size, changed, moved, cut, most: +most.toFixed(2) });
if (DRY) process.exit();
if (changed) { const f = path.join(dir, 'index.json'), list = JSON.parse(fs.readFileSync(f, 'utf8')); fs.writeFileSync(f, JSON.stringify({ ...list, v: `${list.v.split('-')[0]}-${Date.now().toString(36)}` })); }
if (dir !== own) process.exit(); // the rest is about Wrocław

/** How far the deck near height `y` at a point has risen */
function riseAt(x, z, y) {
  let best = null;
  for (const s of around(x, z)) { const [d, t] = project(x, z, s); if (d < s.w / 2 + 1.5 && Math.abs(mix(s, t, 'was') - y) < 0.9 && (!best || d - s.w / 2 < best[0])) best = [d - s.w / 2, mix(s, t, 'up') - mix(s, t, 'cut')]; }
  return best && Math.abs(best[1]) >= MIN ? best[1] : 0;
}
const pub = (f) => path.join(root, 'public', f), count = {};
for (const f of ['lamps-city.bin', 'furniture-city.bin']) {
  const all = decodeLamps(read(pub(f)));
  count[f] = 0;
  for (const l of all.values()) for (let i = 0; i < l.length; i += LAMP_N) { const up = riseAt(l[i], l[i + 1], l[i + 2]); if (up) { l[i + 2] += up; count[f]++; } }
  if (count[f]) fs.writeFileSync(pub(f), encodeLamps(all));
}
{
  const f = pub('signals-city.json'), all = JSON.parse(fs.readFileSync(f, 'utf8'));
  count.signals = 0;
  for (const q of [...all.lines, ...all.heads]) { const up = riseAt(q[0], q[1], q[2]); if (up) { q[2] = +(q[2] + up).toFixed(2); count.signals++; } }
  if (count.signals) fs.writeFileSync(f, JSON.stringify(all));
}
{
  const f = path.join(dir, 'overview.json'), all = JSON.parse(fs.readFileSync(f, 'utf8')), have = new Set(all.roads.map(String));
  const add = UNDERPASS_ROADS.map((r) => [7, ...r]).filter((r) => !have.has(String(r)));
  if (add.length) { all.roads.push(...add); fs.writeFileSync(f, JSON.stringify(all)); }
  count.roads = add.length;
}
console.log(count);
