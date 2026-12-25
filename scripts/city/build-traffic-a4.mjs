/**
 * The traffic of the A4 -> public/traffic-a4.bin, one closed loop in the format of traffic-city.bin (src/traffic/routes.ts).
 *
 *   node scripts/city/build-traffic-a4.mjs        (after build-tiles.mjs; needs Node 22.18+, reads only public/city)
 *
 * From Bielany to the exit Krzywa and back: the shortest way on the finished tiles through a point on each carriageway
 * near both ends, so the cars turn round on the real slip roads. A file of its own, because the place of a route in the
 * city's file is part of the cars' ids and of the timetable.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOnSite } from '../../src/city/bounds.ts';
import { MARGIN, SHOULDER } from '../../src/city/markings.ts';
import { HEIGHT_N, HEIGHT_STEP, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { readRoute } from './regions.mjs';
import { key, streetSegments } from './street-segments.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HALF = T / 2;
/** m/s. The motorway's own makes the limit 110 km/h (limitOf in routes.ts), as on all of the real one from Krzyżowa to Wrocław */
const SPEED = { [LINE.tertiary]: 12, [LINE.secondary]: 13, [LINE.primary]: 14, [LINE.trunk]: 18, [LINE.motorway]: 28 };
/** Slip roads and the way round at the ends */
const SLIP = 18;
const STEP = 4;

const heights = new Map();
const segs = streetSegments(LINE.tertiary, (i, j, tile) => heights.set(`${i}_${j}`, tile.heights), ['', 'trasa-krzywa', 'krzywa']);
function ground(x, z) { // as in tileMesh.ts
  const ti = Math.floor(x / T), tj = Math.floor(z / T), h = heights.get(`${ti}_${tj}`);
  if (!h) throw new Error(`no tile at ${x}, ${z}`);
  const u = (x - (ti + 0.5) * T + HALF) / HEIGHT_STEP, v = (z - (tj + 0.5) * T + HALF) / HEIGHT_STEP;
  const i = Math.min(HEIGHT_N - 2, Math.floor(u)), j = Math.min(HEIGHT_N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * HEIGHT_N + j, p = h[at], s = h[at + HEIGHT_N + 1];
  if (fu > fv) { const q = h[at + HEIGHT_N]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}

// --- the way ------------------------------------------------------------------------
const nodeOf = new Map(), pos = [], out = [];
/** Points up to 25 cm apart are one, also when the two regions round them differently */
const node = (p) => {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const n = nodeOf.get(key(p[0] + i / 5, p[1] + j / 5));
    if (n !== undefined && Math.hypot(pos[n][0] - p[0], pos[n][1] - p[1]) < 0.25) return n;
  }
  nodeOf.set(key(...p), pos.length); out.push([]);
  return pos.push(p) - 1;
};
for (const s of segs.values()) {
  const [a, b] = [node(s.a), node(s.b)], len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  if (a === b) continue;
  out[a].push({ a, b, len, s, back: false });
  if (!s.one) out[b].push({ a: b, b: a, len, s, back: true });
}
// Next to some bridges a line ends a few metres before the deck or on it: its last piece leads to the start of the deck instead
for (const e of out.flat()) {
  if (out[e.b].length || e.s.kind !== LINE.motorway) continue;
  const [from, end] = [pos[e.a], pos[e.b]], [ux, uz] = [(end[0] - from[0]) / e.len, (end[1] - from[1]) / e.len];
  let best = null, gap = 10;
  pos.forEach((q, n) => {
    const d = Math.hypot(q[0] - end[0], q[1] - end[1]), [dx, dz] = [q[0] - from[0], q[1] - from[1]];
    if (d < gap && n !== e.b && n !== e.a && dx * ux + dz * uz > 0.5 && Math.abs(dx * uz - dz * ux) < 1 && out[n].some((f) => f.s.kind === LINE.motorway)) { gap = d; best = n; }
  });
  if (best !== null) out[e.a].push({ ...e, b: best, len: Math.hypot(pos[best][0] - from[0], pos[best][1] - from[1]) });
}
// A slip road may meet the street between two of its points
const slips = new Set(out.flat().filter((e) => e.s.kind === LINE.motorway && e.s.w < 8).flatMap((e) => [e.a, e.b]));
for (const e of out.flat()) {
  if (e.s.one) continue;
  const [p, q] = [pos[e.a], pos[e.b]], [ux, uz] = [(q[0] - p[0]) / e.len, (q[1] - p[1]) / e.len];
  for (const n of slips) {
    const [dx, dz] = [pos[n][0] - p[0], pos[n][1] - p[1]], s = dx * ux + dz * uz;
    if (s < 0.3 || s > e.len - 0.3 || Math.abs(dx * uz - dz * ux) > 0.7) continue;
    const y = e.s.y && e.s.y[0] + ((e.s.y[1] - e.s.y[0]) * (e.back ? e.len - s : s)) / e.len;
    out[e.a].push({ ...e, b: n, len: s, s: { ...e.s, y: y && (e.back ? [y, e.s.y[1]] : [e.s.y[0], y]) } });
    out[n].push({ ...e, a: n, len: e.len - s, s: { ...e.s, y: y && (e.back ? [e.s.y[0], y] : [y, e.s.y[1]]) } });
  }
}
const reached = new Set(out.flat().map((e) => e.b));
/** Start of the motorway piece nearest to where the route of the GPS crosses this z */
function via(pts, z) {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    if ((pts[i + 1] - z) * (pts[i + 3] - z) > 0) continue;
    const [ux, uz] = [pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]];
    let best = null, off = 60;
    for (const list of out) for (const e of list) {
      if (e.s.kind !== LINE.motorway || !reached.has(e.a)) continue; // not a copy cut off at a tile's edge
      const [p, q] = [pos[e.a], pos[e.b]], d = Math.hypot(p[0] - pts[i], p[1] - pts[i + 1]);
      if (d < off && (q[0] - p[0]) * ux + (q[1] - p[1]) * uz > 0) { off = d; best = e.a; }
    }
    if (best !== null) return best;
  }
  throw new Error(`the route does not pass z = ${z} on the motorway`);
}
function shortest(from, to) {
  const dist = new Map([[from, 0]]), by = new Map(), heap = [[0, from]];
  const push = (x) => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } } return top; };
  while (heap.length) {
    const [d, u] = pop();
    if (u === to) break;
    if (d > dist.get(u)) continue;
    for (const e of out[u]) { const nd = d + e.len; if (nd < (dist.get(e.b) ?? Infinity)) { dist.set(e.b, nd); by.set(e.b, e); push([nd, e.b]); } }
  }
  if (!by.has(to)) throw new Error(`no way from ${pos[from]} to ${pos[to]}`);
  const way = [];
  for (let u = to; u !== from; u = by.get(u).a) way.push(by.get(u));
  return way.reverse();
}
const [there, back] = readRoute('trasa-krzywa-line.json');
const ends = [via(there.pts, 8000), via(there.pts, 94500), via(back.pts, 94500), via(back.pts, 8000)];
const loop = ends.flatMap((n, i) => shortest(n, ends[(i + 1) % 4]));
const dirOf = (e) => [(pos[e.b][0] - pos[e.a][0]) / e.len, (pos[e.b][1] - pos[e.a][1]) / e.len];
loop.forEach((e, i) => { const f = loop[(i + 1) % loop.length]; if (e.a === f.b) throw new Error(`turns round on the spot at ${pos[e.b]}`); });

// --- the lane -----------------------------------------------------------------------
/** Metres right of the axis, and how much further left the second lane lies. Merging lanes on the right stay free */
const laneOf = ({ one, w, kind }) => {
  if (one && kind === LINE.motorway && w > 6) { // between the edge lines: src/city/markings.ts
    const right = w / 2 - SHOULDER, all = right - MARGIN + w / 2, n = Math.max(1, Math.round(all / 3.7)), wide = all / n, k = n > 2 ? 1 : 0;
    return [right - wide * (k + 0.5), n > 1 ? wide : 0];
  }
  return !one ? [w / 4, 0] : w >= 6.2 ? [w / 4, Math.min(3.6, w / 2)] : [0, 0];
};
const main = (e) => e.s.kind === LINE.motorway && e.s.w > 8;
/** Every STEP metres: x, z, height, right of the axis, left lane, speed, on the motorway itself */
let pts = [];
for (const e of loop) {
  const [ux, uz] = dirOf(e), [off, left] = laneOf(e.s), y = e.s.y && (e.back ? [e.s.y[1], e.s.y[0]] : e.s.y), n = Math.max(1, Math.round(e.len / STEP));
  const v = main(e) ? SPEED[LINE.motorway] : Math.min(SLIP, SPEED[e.s.kind]);
  for (let k = 0; k < n; k++) {
    const s = ((k + 0.5) / n) * e.len, [x, z] = [pos[e.a][0] + ux * s, pos[e.a][1] + uz * s];
    pts.push({ x, z, y: y ? y[0] + (y[1] - y[0]) * (s / e.len) : null, off, left, v, main: main(e), ux, uz });
  }
}
/** Mean of the points up to `r` before and after */
const smooth = (r, get) => pts.map((p, i) => { const m = r(p); let sum = 0; for (let k = -m; k <= m; k++) sum += get(pts[(i + k + pts.length) % pts.length]); return sum / (2 * m + 1); });
// From lane to lane over some 80 m, not from one metre to the next
const off = smooth((p) => (p.main ? 10 : 2), (p) => p.off);
pts = pts.map((p, i) => ({ ...p, off: off[i], x: p.x - p.uz * off[i], z: p.z + p.ux * off[i] }));
const [xs, zs] = [smooth((p) => (p.main ? 3 : 2), (p) => p.x), smooth((p) => (p.main ? 3 : 2), (p) => p.z)];
pts = pts.map((p, i) => [xs[i], zs[i], p.y ?? ground(xs[i], zs[i]), p.left, p.v]);

/** Without the points a straight line passes within 8 cm of anyway */
const keep = [pts[0]];
for (let i = 0; i < pts.length - 1;) {
  let j = i + 1;
  for (let n = j + 1; n < pts.length && n < i + 60; n++) {
    const [a, b] = [pts[i], pts[n]], d = [0, 1, 2].map((c) => b[c] - a[c]), l2 = d[0] ** 2 + d[1] ** 2;
    let ok = true;
    for (let m = i + 1; m < n && ok; m++) {
      const p = pts[m], t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2;
      ok = p[3] === a[3] && p[4] === a[4] && t > 0 && t < 1 && Math.hypot(a[0] + d[0] * t - p[0], a[1] + d[1] * t - p[1]) < 0.08 && Math.abs(a[2] + d[2] * t - p[2]) < 0.1;
    }
    if (!ok) break;
    j = n;
  }
  keep.push(pts[j]); i = j;
}
if (keep.some((p) => isOnSite(p[0], p[1]))) throw new Error('on the map of the hall or a circuit');

// --- write, as build-traffic.mjs ------------------------------------------------------
const buf = new DataView(new ArrayBuffer(16 + keep.length * 8));
let [x, z] = [Math.round(keep[0][0] * 100), Math.round(keep[0][1] * 100)], o = 16;
buf.setUint32(0, 1, true); buf.setUint32(4, keep.length, true); buf.setInt32(8, x, true); buf.setInt32(12, z, true);
for (const p of keep) {
  const [nx, nz] = [Math.round(p[0] * 100), Math.round(p[1] * 100)];
  buf.setInt16(o, nx - x, true); buf.setInt16(o + 2, nz - z, true); buf.setInt16(o + 4, Math.round(p[2] * 100), true); buf.setUint8(o + 6, Math.round(p[3] * 10)); buf.setUint8(o + 7, Math.round(p[4] * 5)); o += 8;
  x = nx; z = nz;
}
fs.writeFileSync(path.join(root, 'public/traffic-a4.bin'), new Uint8Array(buf.buffer));
console.log({ km: +(loop.reduce((s, e) => s + e.len, 0) / 1000).toFixed(1), motorwayKm: +(loop.filter(main).reduce((s, e) => s + e.len, 0) / 1000).toFixed(1), points: keep.length, kB: Math.round(buf.byteLength / 1000), y: [Math.min(...keep.map((p) => p[2])), Math.max(...keep.map((p) => p[2]))].map((v) => +v.toFixed(1)) });
let run = null;
for (const e of loop) { // the ways round at both ends
  if (main(e)) { if (run) console.log(`slip roads ${run.from.map(Math.round)} -> ${pos[e.a].map(Math.round)}: ${run.len.toFixed(0)} m`); run = null; continue; }
  run ??= { from: pos[e.a], len: 0 }; run.len += e.len;
}
