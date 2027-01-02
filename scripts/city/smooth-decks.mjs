/**
 * Evens out bridges, viaducts and the embankments leading to them, in the finished tiles of all regions.
 *
 *   node scripts/city/smooth-decks.mjs [--only=region,region] [--dry]     (after clear-streets.mjs, before lay-lanes.mjs; needs Node 22.18+)
 *   node scripts/city/lay-lanes.mjs, build-traffic.mjs, build-traffic-a4.mjs, build-transit.mjs     (they take the heights from the tiles)
 *
 * decks.mjs draws straight lines from abutment to abutment and ramps of one slope, so there is an edge in the road
 * wherever two of them meet. Here every chain of decks becomes the curve that bends least and still stays near to what
 * was there. Ends on the ground stay and take over the slope of the street they join. Decks that lie side by side or
 * overlap get one height, and whatever passes below or above keeps its clearance (less only where it had less).
 * Railways stay as level-rails.mjs left them, and so do the bridges modelled by hand.
 * Run it once on tiles made anew: another run rounds the crests a little more.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REDZIN, redzinOf } from '../../src/city/landmarks/redzinPlan.ts';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { HEIGHT_N as N, HEIGHT_STEP as S, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';
import { readTiles, writeTiles } from './tile-files.mjs';

/** `--only a,b`: change the tiles of these alone, for a region that has come later; the others are read, and stay */
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const ALL = ['', 'poznan', 'gokart', 'poznan-miasto', 'trasa', 'krzywa', 'trasa-krzywa', 'trasa-sowie'];
// Those that stay come first: where tiles share a deck, theirs counts
const REGIONS = ONLY ? [...ALL.filter((r) => !ONLY.includes(r)), ...ONLY] : ALL;
const DRY = process.argv.includes('--dry');
/** Metres between the points of a curve, and how far (m) a point may lie off the line between its neighbours to be left out */
const EVERY = 8, FLAT = 0.012;
/** Length over which an edge is rounded */
const SOFT = (kind) => (kind >= LINE.trunk ? 38 : kind >= LINE.tertiary || kind === LINE.tram ? 24 : kind >= LINE.service ? 16 : 7);
/** Room needed above a way */
const ROOM = (kind) => (kind === LINE.rail ? 5.8 : kind === LINE.tram ? 5 : kind >= LINE.service ? 4.7 : 2.6);
/** Higher than this above another way is a level of its own */
const LEVEL = 2.4;
/** Steeper than this is a mistake: a point with such stretches on all sides is a spike and holds nothing in its place, any other is the edge of a drop that stays */
const WRONG = (kind) => (kind >= LINE.service || kind === LINE.tram ? 0.13 : 0.3);
/** Bridges modelled by hand keep their heights (src/city/landmarks/plans.ts): from, to, half width */
const KEPT = [[-8819.1, 1591.3, -8774.2, 1696.6, 14], [-8699.9, 403.2, -8716.3, 459.5, 14], [-11183.7, 6081.8, -11364.4, 5836.1, 16], [-9340.3, 2366, -9344.3, 2415.5, 8]];

const regions = REGIONS.map((r) => { const dir = path.join(root, 'public/city', r); return { dir, tiles: readTiles(dir), stays: !!ONLY && !ONLY.includes(r) }; });

// --- terrain ------------------------------------------------------------------
const PER = T / S, terrain = new Map(), at = (i, j) => i * 1048576 + j;
for (const { tiles } of regions) for (const [k, { t }] of tiles) {
  const [ix, iz] = k.split('_').map(Number);
  for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) { const key = at(ix * PER + p, iz * PER + q); if (!terrain.has(key)) terrain.set(key, t.heights[p * N + q]); }
}
function groundAt(x, z) {
  const u = x / S, v = z / S, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const p = terrain.get(at(i, j)), r = terrain.get(fu > fv ? at(i + 1, j) : at(i, j + 1)), s = terrain.get(at(i + 1, j + 1));
  if (p === undefined || r === undefined || s === undefined) return null;
  return fu > fv ? p * (1 - fu) + r * (fu - fv) + s * fv : p * (1 - fv) + r * (fv - fu) + s * fu;
}

// --- decks: nodes, stretches between them, points every few metres ---------------------
const nodes = [], cells = new Map(), segs = new Map();
const put = (x, z, y) => { const n = { id: nodes.length, x, z, was: y, by: [], w: 0, kind: 0, ds: 0, hold: 1, low: -Infinity, fix: false }; nodes.push(n); return n; };
function node(x, z, y) {
  const cx = Math.round(x * 5), cz = Math.round(z * 5);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const n of cells.get((cx + a) * 4194304 + cz + b) ?? []) if (Math.hypot(n.x - x, n.z - z) < 0.1 && Math.abs(n.was - y) < 0.5) return n;
  const n = put(x, z, y), k = cx * 4194304 + cz;
  (cells.get(k) ?? cells.set(k, []).get(k)).push(n);
  return n;
}
const segOf = (a, b) => segs.get(a.id < b.id ? a.id * 1e7 + b.id : b.id * 1e7 + a.id);
for (const { tiles, stays } of regions) for (const q of tiles.values()) for (const d of q.t.decks) {
  const ns = d.y.map((y, i) => node(d.pts[i * 2] + q.ox, d.pts[i * 2 + 1] + q.oz, y));
  (q.ns ??= new Map()).set(d, ns);
  for (let i = 1; i < ns.length; i++) {
    let [a, b] = [ns[i - 1], ns[i]];
    if (a === b) continue;
    const have = segOf(a, b);
    if (have) { have.w = Math.max(have.w, d.width); have.kind = Math.max(have.kind, d.kind); continue; }
    if (a.id > b.id) [a, b] = [b, a];
    segs.set(a.id * 1e7 + b.id, { a, b, kind: d.kind, w: d.width, bridge: !!(d.flags & L_BRIDGE), stays, len: Math.hypot(b.x - a.x, b.z - a.z) });
  }
}
const pieces = [], C = 16, grid = new Map(), cell = (x, z) => Math.floor(x / C) * 1048576 + Math.floor(z / C);
for (const s of segs.values()) {
  const n = Math.max(1, Math.ceil(s.len / EVERY));
  s.ns = [s.a];
  for (let k = 1; k < n; k++) s.ns.push(put(s.a.x + ((s.b.x - s.a.x) * k) / n, s.a.z + ((s.b.z - s.a.z) * k) / n, s.a.was + ((s.b.was - s.a.was) * k) / n));
  s.ns.push(s.b);
  s.wrong = s.len > 1 && Math.abs(s.b.was - s.a.was) / s.len > WRONG(s.kind);
  for (const q of s.ns) { q.w = Math.max(q.w, s.w); q.kind = Math.max(q.kind, s.kind); q.bridge ||= s.bridge; if (s.kind === LINE.rail || s.stays) q.fix = true; }
  for (let k = 1; k <= n; k++) {
    const p = { a: s.ns[k - 1], b: s.ns[k], s, len: Math.max(0.05, s.len / n) };
    pieces.push(p); p.a.by.push(p); p.b.by.push(p); p.a.ds += p.len / 2; p.b.ds += p.len / 2;
    const r = s.w / 2 + 12, seen = new Set();
    for (let x = Math.min(p.a.x, p.b.x) - r; ; x += C) { x = Math.min(x, Math.max(p.a.x, p.b.x) + r); for (let z = Math.min(p.a.z, p.b.z) - r; ; z += C) { z = Math.min(z, Math.max(p.a.z, p.b.z) + r); seen.add(cell(x, z)); if (z >= Math.max(p.a.z, p.b.z) + r) break; } if (x >= Math.max(p.a.x, p.b.x) + r) break; }
    for (const c of seen) (grid.get(c) ?? grid.set(c, []).get(c)).push(p);
  }
}
const inGraph = nodes.length, ends = new Map();
for (const s of segs.values()) for (const n of [s.a, s.b]) (ends.get(n) ?? ends.set(n, []).get(n)).push(s);
for (const [n, l] of ends) if (l.length > 1 && l.every((s) => s.wrong)) for (const s of l) for (const q of s.ns) if (q !== s.a && q !== s.b || q === n) q.hold = 0.01;
for (const s of segs.values()) s.drop = s.wrong && s.a.hold === 1 && s.b.hold === 1;
const around = (x, z) => grid.get(cell(x, z)) ?? [];
/** Distance from the axis of a piece and the place along it, 0 to 1; null past its ends */
function onto(p, x, z) {
  const [dx, dz] = [p.b.x - p.a.x, p.b.z - p.a.z], t = ((x - p.a.x) * dx + (z - p.a.z) * dz) / (dx * dx + dz * dz || 1);
  return t < -0.02 || t > 1.02 ? null : [Math.abs((x - p.a.x) * dz - (z - p.a.z) * dx) / p.len, Math.max(0, Math.min(1, t))];
}
const wasOn = (p, t) => p.a.was + (p.b.was - p.a.was) * t;

// --- rows: sum of c * y = d, as heavy as w; `over`: at least d -----------------------------
const rows = [];
const row = (w, d, over, ...c) => rows.push({ w, d, over, c, on: !over });
const touching = new Map();
for (const { tiles } of regions) for (const { t, ox, oz } of tiles.values()) for (const l of t.lines) {
  if (l.kind === LINE.stream) continue;
  for (let i = 0; i < l.pts.length; i += 2) {
    const [x, z] = [l.pts[i] + ox, l.pts[i + 1] + oz];
    for (const n of (() => { const o = [], cx = Math.round(x * 5), cz = Math.round(z * 5); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) o.push(...(cells.get((cx + a) * 4194304 + cz + b) ?? [])); return o; })()) {
      if (Math.hypot(n.x - x, n.z - z) > 0.12) continue;
      const g = groundAt(x, z);
      if (g === null || Math.abs(n.was - g) > 0.6) continue;
      const on = touching.get(n) ?? touching.set(n, new Map()).get(n);
      for (const j of [i - 2, i + 2]) if (j >= 0 && j < l.pts.length) {
        const [dx, dz] = [l.pts[j] - l.pts[i], l.pts[j + 1] - l.pts[i + 1]], len = Math.hypot(dx, dz);
        if (len < 2) continue;
        const r = Math.min(EVERY, len), h = groundAt(x + (dx / len) * r, z + (dz / len) * r);
        if (h !== null) on.set(Math.round(Math.atan2(dz, dx) * 20), { u: [dx / len, dz / len], r, y: h + n.was - g, kind: l.kind });
      }
    }
    // What passes below
    if (i === 0) continue;
    const [px, pz] = [l.pts[i - 2] + ox, l.pts[i - 1] + oz], k = Math.ceil(Math.hypot(x - px, z - pz) / 5);
    for (let q = 0; q <= k; q++) {
      const [mx, mz] = [px + ((x - px) * q) / (k || 1), pz + ((z - pz) * q) / (k || 1)];
      let g;
      for (const p of around(mx, mz)) {
        if (p.s.kind === LINE.rail) continue;
        const o = onto(p, mx, mz);
        if (!o || o[0] > (p.s.w + l.width) / 2) continue;
        g ??= groundAt(mx, mz);
        const gap = wasOn(p, o[1]) - g;
        if (g === null || gap < LEVEL) continue;
        row(400, g + Math.min(gap, ROOM(l.kind)), true, [p.a, 1 - o[1]], [p.b, o[1]]);
      }
    }
  }
}
for (const n of nodes.slice(0, inGraph)) {
  const g = groundAt(n.x, n.z);
  if (g === null || touching.has(n) || (n.by.length === 1 && Math.abs(n.was - g) < 0.4)) n.fix = true;
  if (KEPT.some(([ax, az, bx, bz, half]) => { const [dx, dz] = [bx - ax, bz - az], l = Math.hypot(dx, dz), s = ((n.x - ax) * dx + (n.z - az) * dz) / l; return s > -12 && s < l + 12 && Math.abs((n.x - ax) * dz - (n.z - az) * dx) / l < half; })) n.fix = true;
  const [s, t] = redzinOf(n.x, n.z);
  if (Math.abs(t) < 70 && s > REDZIN.north - 60 && s < REDZIN.south + 60) n.fix = true;
  if (n.fix) continue;
  // Above the ground over its whole width
  const p = n.by[0], [ux, uz] = [(p.b.x - p.a.x) / p.len, (p.b.z - p.a.z) / p.len];
  let top = g;
  if (!n.bridge) for (const f of [-0.5, 0.5]) top = Math.max(top, groundAt(n.x - uz * n.w * f, n.z + ux * n.w * f) ?? g);
  n.low = n.bridge && n.hold === 1 ? n.was - 1 : Math.min(n.was, top + 0.12);
  row(400, n.low, true, [n, 1]);
}
/** Bending at `n` between two neighbours in line */
const bend = (n, a, la, b, lb, kind) => { const ds = Math.max(1, (la + lb) / 2), [p, q] = [1 / Math.max(la, 0.8), 1 / Math.max(lb, 0.8)]; row(SOFT(kind) ** 4 / ds, 0, false, [a, p], [n, -p - q], [b, q]); };
const toward = (n, p) => { const o = p.a === n ? p.b : p.a; return [(o.x - n.x) / p.len, (o.z - n.z) / p.len, o]; };
for (const n of nodes.slice(0, inGraph)) {
  const by = n.by.filter((p) => p.s.kind !== LINE.rail && !p.s.drop);
  if (!n.fix) row(Math.max(0.3, n.ds) * n.hold, n.was, false, [n, 1]);
  for (let i = 0; i < by.length; i++) {
    const [x, z, a] = toward(n, by[i]);
    for (let j = i + 1; j < by.length; j++) { const [u, v, b] = toward(n, by[j]); if (x * u + z * v < -0.8) bend(n, a, by[i].len, b, by[j].len, Math.min(by[i].s.kind, by[j].s.kind)); }
    for (const e of touching.get(n)?.values() ?? []) if (x * e.u[0] + z * e.u[1] < -0.8) { const o = put(n.x, n.z, e.y); o.fix = true; bend(n, a, by[i].len, o, e.r, Math.min(by[i].s.kind, e.kind)); }
  }
}
// Side by side, and above each other
let tied = 0;
for (const n of nodes.slice(0, inGraph)) {
  const mine = n.by[0];
  if (mine.s.kind === LINE.rail && n.by.every((p) => p.s.kind === LINE.rail)) {
    for (const p of around(n.x, n.z)) { if (p.s.kind === LINE.rail) continue; const o = onto(p, n.x, n.z), gap = o && wasOn(p, o[1]) - n.was; if (o && o[0] < (p.s.w + n.w) / 2 && Math.abs(gap) > LEVEL) row(400, gap > 0 ? n.was + Math.min(gap, ROOM(LINE.rail)) : -n.was + Math.min(-gap, ROOM(p.s.kind)), true, [p.a, Math.sign(gap) * (1 - o[1])], [p.b, Math.sign(gap) * o[1]]); }
    continue;
  }
  const d = [(mine.b.x - mine.a.x) / mine.len, (mine.b.z - mine.a.z) / mine.len];
  for (const p of around(n.x, n.z)) {
    if (p.a === n || p.b === n || p.s === mine.s) continue;
    const o = onto(p, n.x, n.z), reach = (p.s.w + n.w) / 2;
    if (!o || o[0] > reach + 2.5) continue;
    const gap = n.was - wasOn(p, o[1]), free = !n.fix || !p.a.fix || !p.b.fix;
    if (!free) continue;
    if (Math.abs(gap) > LEVEL) { if (o[0] < reach) row(400, Math.min(Math.abs(gap), ROOM(gap > 0 ? p.s.kind : n.kind)), true, [n, Math.sign(gap)], [p.a, -Math.sign(gap) * (1 - o[1])], [p.b, -Math.sign(gap) * o[1]]); continue; }
    if (p.s.kind === LINE.rail) continue;
    const along = Math.abs(((p.b.x - p.a.x) * d[0] + (p.b.z - p.a.z) * d[1]) / p.len), over = o[0] < reach - 0.2;
    if (over ? Math.abs(gap) > 1.1 : along < 0.95 || Math.abs(gap) > 0.6) continue;
    tied++;
    row((over ? 12 : 2) * Math.max(1, n.ds), 0, false, [n, 1], [p.a, o[1] - 1], [p.b, -o[1]]);
  }
}

// --- the curve: conjugate gradients, with the limits that are overstepped switched on ----------
const M = nodes.length, y = Float64Array.from(nodes, (n) => n.was), free = Uint8Array.from(nodes, (n) => (n.fix ? 0 : 1));
{
  // Flat arrays, scaled to weight 1
  const start = new Int32Array(rows.length + 1), who = [], what = [], goal = new Float64Array(rows.length);
  rows.forEach((r, i) => { const f = Math.sqrt(r.over ? r.w * 60 : r.w); goal[i] = r.d * f; r.f = f; for (const [n, c] of r.c) { who.push(n.id); what.push(c * f); } start[i + 1] = who.length; });
  const W = Int32Array.from(who), V = Float64Array.from(what), on = Uint8Array.from(rows, (r) => (r.on ? 1 : 0));
  const e = new Float64Array(rows.length), g = new Float64Array(M), dir = new Float64Array(M), Ad = new Float64Array(M), diag = new Float64Array(M);
  const times = (x, out, off) => { out.fill(0); for (let i = 0; i < on.length; i++) { if (!on[i]) continue; let s = off ? -goal[i] : 0; for (let k = start[i]; k < start[i + 1]; k++) s += V[k] * x[W[k]]; for (let k = start[i]; k < start[i + 1]; k++) out[W[k]] += V[k] * s; } for (let i = 0; i < M; i++) if (!free[i]) out[i] = 0; };
  for (let round = 0; round < 14; round++) {
    let flips = 0;
    rows.forEach((r, i) => { if (!r.over) return; let s = -goal[i]; for (let k = start[i]; k < start[i + 1]; k++) s += V[k] * y[W[k]]; const now = s < 0 ? 1 : 0; if (now !== on[i]) { flips++; on[i] = now; } });
    if (round > 8 && flips < 25) break;
    diag.fill(1e-9); for (let i = 0; i < on.length; i++) if (on[i]) for (let k = start[i]; k < start[i + 1]; k++) diag[W[k]] += V[k] * V[k];
    times(y, g, true);
    let rz = 0; for (let i = 0; i < M; i++) { dir[i] = -g[i] / diag[i]; rz += (g[i] * g[i]) / diag[i]; }
    const first = rz; let it = 0;
    for (; it < (round < 8 ? 120 : 500) && rz > first * (round < 8 ? 1e-4 : 1e-7) && rz > 1e-6; it++) {
      times(dir, Ad, false);
      let dAd = 0; for (let i = 0; i < M; i++) dAd += dir[i] * Ad[i];
      const step = rz / dAd; let next = 0;
      for (let i = 0; i < M; i++) { y[i] += step * dir[i]; g[i] += step * Ad[i]; next += (g[i] * g[i]) / diag[i]; }
      const beta = next / rz; rz = next;
      for (let i = 0; i < M; i++) dir[i] = -g[i] / diag[i] + beta * dir[i];
    }
    if (DRY) console.log('round', round, 'flips', flips, 'steps', it);
  }
}

// --- back into the tiles --------------------------------------------------------------------
const cm = (v) => Math.round(v * 100) / 100, count = { nodes: inGraph, fixed: nodes.filter((n) => n.fix).length, tied, moved: 0, points: 0, tiles: 0 };
for (const n of nodes) { n.y = n.fix ? n.was : cm(y[n.id]); if (Math.abs(n.y - n.was) > 0.05) count.moved++; }
/** Points between the ends of a stretch that the curve needs */
for (const s of segs.values()) {
  s.keep = [];
  const split = (i, j) => { let [worst, k] = [FLAT, -1]; for (let q = i + 1; q < j; q++) { const off = Math.abs(s.ns[q].y - s.ns[i].y - ((s.ns[j].y - s.ns[i].y) * (q - i)) / (j - i)); if (off > worst) [worst, k] = [off, q]; } if (k < 0) return; split(i, k); s.keep.push(s.ns[k]); split(k, j); };
  split(0, s.ns.length - 1);
}
for (const { dir, tiles, stays } of regions) {
  if (stays) continue;
  const changed = [];
  for (const [k, { t, ox, oz, ns: of }] of tiles) {
    let any = false;
    for (const d of t.decks) {
      const ns = of.get(d), pts = [], ys = [];
      ns.forEach((n, i) => {
        const s = i && n !== ns[i - 1] && segOf(ns[i - 1], n);
        if (s) for (const q of s.a === ns[i - 1] ? s.keep : [...s.keep].reverse()) { pts.push(q.x - ox, q.z - oz); ys.push(q.y); count.points++; }
        pts.push(d.pts[i * 2], d.pts[i * 2 + 1]); ys.push(Math.abs(n.y - (ONLY ? d.y[i] : n.was)) < 0.005 ? d.y[i] : n.y);
      });
      if (ys.length === d.y.length && ys.every((v, i) => Math.abs(v - d.y[i]) < 0.005)) continue;
      d.pts = pts; d.y = ys; any = true;
      delete d.shape; // lay-lanes.mjs makes it anew
    }
    if (any) changed.push(k);
  }
  count.tiles += changed.length;
  if (!DRY) writeTiles(dir, tiles, changed);
}
console.log(count);
{
  const far = [];
  for (const n of [...nodes].sort((a, b) => Math.abs(b.y - b.was) - Math.abs(a.y - a.was))) { if (!far.some((f) => Math.hypot(f.x - n.x, f.z - n.z) < 300)) far.push(n); if (far.length > 14) break; }
  console.log('most', far.map((n) => `${n.x.toFixed(0)},${n.z.toFixed(0)} ${(n.y - n.was).toFixed(2)}`).join(' | '));
  const short = rows.filter((r) => r.over && r.c.length > 1).map((r) => [r.c.reduce((s, [n, c]) => s + n.y * c, 0) - r.d, r.c[0][0]]).filter((q) => q[0] < -0.1).sort((a, b) => a[0] - b[0]);
  console.log('less room than wanted:', short.length, short.slice(0, 6).map(([v, n]) => `${n.x.toFixed(0)},${n.z.toFixed(0)} ${v.toFixed(2)}`).join(' | '));
}
if (DRY || (ONLY && !ONLY.includes(''))) process.exit(); // the lamps of Poznań are made after this

// What stands on them: lamps, benches, signs, signals of Wrocław
const pub = (f) => path.join(root, 'public', f), things = {};
function rise(x, z, h) {
  let best = null;
  for (const p of around(x, z)) { const o = onto(p, x, z), off = o && o[0] - p.s.w / 2; if (o && off < 1.5 && Math.abs(wasOn(p, o[1]) - h) < 0.9 && (!best || off < best[0])) best = [off, p.a.y - p.a.was + (p.b.y - p.b.was - p.a.y + p.a.was) * o[1]]; }
  return best && Math.abs(best[1]) >= 0.02 ? best[1] : 0;
}
for (const f of ['lamps-city.bin', 'furniture-city.bin', 'signs-city.bin']) {
  const data = fs.readFileSync(pub(f)), all = decodeLamps(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  things[f] = 0;
  for (const l of all.values()) for (let i = 0; i < l.length; i += LAMP_N) { const up = rise(l[i], l[i + 1], l[i + 2]); if (up) { l[i + 2] += up; things[f]++; } }
  if (things[f]) fs.writeFileSync(pub(f), encodeLamps(all));
}
{
  const f = pub('signals-city.json'), all = JSON.parse(fs.readFileSync(f, 'utf8'));
  things.signals = 0;
  for (const q of [...all.lines, ...all.heads]) { const up = rise(q[0], q[1], q[2]); if (up) { q[2] = +(q[2] + up).toFixed(2); things.signals++; } }
  if (things.signals) fs.writeFileSync(f, JSON.stringify(all));
}
console.log(things);
