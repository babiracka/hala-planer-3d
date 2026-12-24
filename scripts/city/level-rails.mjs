/**
 * Takes the waves out of railway viaducts and embankments, in the finished tiles.
 *
 *   node scripts/city/level-rails.mjs [public/city] [--dry]     (after mend-tiles.mjs; needs Node 22.18+)
 *   node scripts/city/build-transit.mjs     (trains take their heights from the tiles)
 *
 * decks.mjs lets the tracks run down by 3 % from every bridge until they meet the next one, so a long viaduct with
 * streets under it rises and falls like a roller coaster, and where it is lowest nobody gets through below
 * (Zapolskiej). mend-tiles.mjs does this for streets and trams; here tracks are only raised:
 *  1. dips between higher places on both sides are filled up to a nearly level line,
 *  2. tracks beside them come along,
 *  3. ends on the ground stay on it, and what crosses above keeps its clearance.
 *  4. where a street or path passes below an embankment with room enough, it gets a bridge.
 * A second run changes nothing worth mentioning.
 */
import path from 'node:path';
import { HEIGHT_N as N, HEIGHT_STEP as S, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';
import { readTiles, writeTiles } from './tile-files.mjs';

const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? path.join(root, 'public/city')), DRY = process.argv.includes('--dry');
/** Slope that is left in a dip, how far to both sides its edges are looked for, and what is too little to bother (m) */
const GENTLE = 0.004, LOOK = 900, LITTLE = 0.15;
/** How fast the raise may grow along a track (m per m) */
const RATE = 0.025;
/** How fast the track may climb from where it is held down: an end on the ground, a bridge above */
const STEEP = 0.035;
/** Tracks closer than this lie on the same embankment; room for a train under a bridge (m) */
const BESIDE = 7, CLEAR = 5.8;

const tiles = readTiles(dir);

// --- nodes and stretches --------------------------------------------------------
const nodes = [], byCell = new Map();
/** The node at a point; tiles round the same point by up to a step of 2 cm */
function node(x, z, make = true) {
  const cx = Math.round(x / 0.1), cz = Math.round(z / 0.1);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const n = byCell.get((cx + a) * 4194304 + cz + b); if (n && Math.abs(n.x - x) < 0.07 && Math.abs(n.z - z) < 0.07) return n; }
  if (!make) return null;
  const n = { id: nodes.length, x, z, y: -Infinity, up: 0, cap: Infinity, segs: [] };
  byCell.set(cx * 4194304 + cz, n); nodes.push(n);
  return n;
}
const C = 30, grid = new Map(), ck = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
const known = new Set();
for (const { t, ox, oz } of tiles.values()) for (const d of t.decks) for (let q = 1; q < d.y.length; q++) {
  const [ax, az, bx, bz] = [d.pts[q * 2 - 2] + ox, d.pts[q * 2 - 1] + oz, d.pts[q * 2] + ox, d.pts[q * 2 + 1] + oz], rail = d.kind === LINE.rail;
  const a = rail ? node(ax, az) : { x: ax, z: az, y: d.y[q - 1] }, b = rail ? node(bx, bz) : { x: bx, z: bz, y: d.y[q] };
  if (a === b) continue;
  const s = { a, b, rail, w: d.width, len: Math.hypot(bx - ax, bz - az) };
  if (rail) {
    const k = `${a.id}_${b.id}`;
    if (known.has(k)) continue;
    known.add(k);
    a.y = Math.max(a.y, d.y[q - 1]); b.y = Math.max(b.y, d.y[q]);
    a.segs.push(s); b.segs.push(s);
  }
  const n = Math.ceil(s.len / 10);
  for (const c of new Set(Array.from({ length: n + 1 }, (_, i) => ck(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)))) (grid.get(c) ?? grid.set(c, []).get(c)).push(s);
}
const other = (s, n) => (s.a === n ? s.b : s.a);
const around = (x, z) => { const out = new Set(); for (const a of [-C, 0, C]) for (const b of [-C, 0, C]) for (const s of grid.get(ck(x + a, z + b)) ?? []) out.add(s); return out; };
const project = (x, z, s) => { const [dx, dz] = [s.b.x - s.a.x, s.b.z - s.a.z], t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / (s.len * s.len || 1))); return [Math.hypot(x - s.a.x - dx * t, z - s.a.z - dz * t), t]; };
const mix = (s, t, key) => s.a[key] + (s.b[key] - s.a[key]) * t;

for (const { t, ox, oz } of tiles.values()) for (const l of t.lines) if (l.kind === LINE.rail) for (let q = 0; q < l.pts.length; q += 2) { const n = node(l.pts[q] + ox, l.pts[q + 1] + oz, false); if (n) n.ground = true; } // goes on on the ground
const cosine = (p, c, q) => ((q.x - c.x) * (c.x - p.x) + (q.z - c.z) * (c.z - p.z)) / (Math.hypot(q.x - c.x, q.z - c.z) * Math.hypot(c.x - p.x, c.z - p.z) || 1);
/** The highest gentle line that comes down to a node from one side */
function from(n, first) {
  let p = n, c = other(first, n), s = first.len, best = -Infinity;
  const seen = new Set([n]);
  while (s < LOOK && !seen.has(c)) {
    seen.add(c); best = Math.max(best, c.y - s * GENTLE);
    let next = null;
    for (const e of c.segs) { const q = other(e, c), k = q === p ? 0 : cosine(p, c, q); if (k > 0.85 && (!next || k > next[0])) next = [k, q, e.len]; }
    if (!next) break;
    p = c; c = next[1]; s += next[2];
  }
  return best;
}
function spread() {
  const queue = nodes.filter((n) => n.up > 0.01);
  for (let k = 0; k < queue.length; k++) { const n = queue[k]; for (const s of n.segs) { const o = other(s, n), v = Math.min(o.cap, n.up - s.len * RATE); if (v > o.up + 0.005) { o.up = v; queue.push(o); } } }
}

// --- how far each may rise --------------------------------------------------------
for (const n of nodes) {
  n.was = n.y;
  n.top = n.ground ? n.y : Infinity;
  for (const o of around(n.x, n.z)) {
    if (o.a === n || o.b === n) continue;
    const [d, t] = project(n.x, n.z, o), gap = mix(o, t, 'y') - n.y;
    if (d < (3.4 + o.w) / 2 + 8 && gap > 3) n.top = Math.min(n.top, n.y + Math.max(0, gap - CLEAR));
  }
}
{
  const queue = nodes.filter((n) => n.top < Infinity);
  for (let k = 0; k < queue.length; k++) { const n = queue[k]; for (const s of n.segs) { const o = other(s, n), v = Math.max(o.y, n.top + s.len * STEEP); if (v < o.top - 1e-4) { o.top = v; queue.push(o); } } }
}

// Each round lays the tracks a little higher beside those of the last one
for (let round = 0, most = 1; round < 12 && most > 0.05; round++) {
  for (const n of nodes) {
    n.cap = Math.max(0, n.top - n.y);
    n.beside = [];
    for (const o of around(n.x, n.z)) {
      if (!o.rail || o.a === n || o.b === n) continue;
      const [d, t] = project(n.x, n.z, o);
      if (d < BESIDE && Math.abs(mix(o, t, 'y') - n.y) < 2.2) n.beside.push([o, t]);
    }
  }
  // --- 1. dips ---
  for (const n of nodes) {
    if (!n.cap) continue;
    const side = n.segs.map((s) => from(n, s));
    for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++) if (cosine(other(n.segs[i], n), n, other(n.segs[j], n)) > 0.8) n.up = Math.max(n.up, Math.min(side[i], side[j]) - n.y);
    n.up = Math.min(n.cap, n.up > LITTLE ? n.up : 0);
  }
  // --- 2. what joins or lies beside ---------------------------------------------------
  spread();
  { // as much as the track beside, but not above it, so that they do not lift each other for ever
    const was = nodes.map((n) => n.up);
    for (const n of nodes) for (const [o, t] of n.beside) { const up = was[o.a.id] + (was[o.b.id] - was[o.a.id]) * t; n.up = Math.max(n.up, Math.min(n.cap, up, mix(o, t, 'y') + up - n.y)); }
    spread();
  }
  most = 0;
  for (const n of nodes) { most = Math.max(most, n.up); n.y += n.up; n.up = 0; }
}
for (const n of nodes) n.up = n.y - n.was;

// --- back into the tiles --------------------------------------------------------------
const MIN = 0.05;
const changed = [];
let [moved, most] = [0, 0];
for (const [k, { t, ox, oz }] of tiles) {
  const before = moved;
  for (const d of t.decks) if (d.kind === LINE.rail) d.y = d.y.map((y, i) => { const n = node(d.pts[i * 2] + ox, d.pts[i * 2 + 1] + oz, false); if (!n || n.up < MIN) return y; moved++; most = Math.max(most, n.up); return y + n.up; });
  if (moved > before) changed.push(k);
}

// --- bridges over streets --------------------------------------------------------------
/** Room under an embankment that makes it a bridge (slab included), and what it leaves free on both sides of the street (m) */
const ROOM = (kind) => (kind >= LINE.service ? 4 : 3), FREE = 1.5;
/** Ground of a tile, folded into triangles as in the game */
function terrainAt(h, x, z) {
  const u = (x + T / 2) / S, v = (z + T / 2) / S, i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v))), fu = u - i, fv = v - j, k = i * N + j, p = h[k], s = h[k + N + 1];
  return fu > fv ? p + (h[k + N] - p) * fu + (s - h[k + N]) * fv : p + (h[k + 1] - p) * fv + (s - h[k + 1]) * fu;
}
let bridges = 0;
for (const [k, { t }] of tiles) {
  const ways = t.lines.filter((l) => l.kind >= LINE.footway).flatMap((l) => Array.from({ length: l.pts.length / 2 - 1 }, (_, i) => [l, ...l.pts.slice(i * 2, i * 2 + 4)]));
  t.decks = t.decks.flatMap((d) => {
    if (d.kind !== LINE.rail || d.flags & L_BRIDGE) return [d];
    const spans = [], at = [0];
    for (let i = 1; i < d.y.length; i++) {
      const [ax, az, bx, bz] = d.pts.slice(i * 2 - 2, i * 2 + 2), [dx, dz] = [bx - ax, bz - az], len = Math.hypot(dx, dz);
      for (const [l, px, pz, qx, qz] of ways) {
        const det = dx * (qz - pz) - dz * (qx - px), wide = Math.hypot(qx - px, qz - pz);
        if (Math.abs(det) < 0.3 * len * wide) continue;
        const u = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / det, v = ((px - ax) * dz - (pz - az) * dx) / det;
        if (u < 0 || u > 1 || v < 0 || v > 1 || d.y[i - 1] + (d.y[i] - d.y[i - 1]) * u - terrainAt(t.heights, ax + dx * u, az + dz * u) < ROOM(l.kind)) continue;
        const half = ((l.width / 2 + FREE) * len * wide + (d.width / 2) * Math.sqrt(Math.max(0, (len * wide) ** 2 - det * det))) / Math.abs(det);
        spans.push([at[i - 1] + u * len - half, at[i - 1] + u * len + half]);
      }
      at.push(at[i - 1] + len);
    }
    if (!spans.length) return [d];
    const end = at[at.length - 1], cuts = [];
    for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) { const last = cuts[cuts.length - 1]; if (last && a < last[1] + 4) last[1] = Math.max(last[1], b); else cuts.push([a, b]); }
    // No crumbs of an embankment at the ends
    const marks = [0, ...cuts.flatMap(([a, b]) => [a < 2 ? 0 : a, b > end - 2 ? end : b]), end], out = [];
    for (let m = 1; m < marks.length; m++) {
      const [a, b] = [marks[m - 1], marks[m]], pts = [], y = [];
      if (b - a < 0.05) continue;
      const put = (s) => { let i = 1; while (i < at.length - 1 && s > at[i]) i++; const f = (s - at[i - 1]) / (at[i] - at[i - 1] || 1); pts.push(d.pts[i * 2 - 2] + (d.pts[i * 2] - d.pts[i * 2 - 2]) * f, d.pts[i * 2 - 1] + (d.pts[i * 2 + 1] - d.pts[i * 2 - 1]) * f); y.push(d.y[i - 1] + (d.y[i] - d.y[i - 1]) * f); };
      put(a);
      at.forEach((s, i) => { if (s > a + 0.1 && s < b - 0.1) { pts.push(d.pts[i * 2], d.pts[i * 2 + 1]); y.push(d.y[i]); } });
      put(b);
      out.push({ ...d, flags: m % 2 ? d.flags : d.flags | L_BRIDGE, pts, y });
    }
    bridges += cuts.length;
    if (!changed.includes(k)) changed.push(k);
    return out;
  });
}
if (!DRY) writeTiles(dir, tiles, changed);
console.log({ tiles: tiles.size, changed: changed.length, bridges, moved, most: +most.toFixed(2) });
