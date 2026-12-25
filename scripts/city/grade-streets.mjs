/**
 * Grades the terrain along streets that climb it like stairs, in the finished tiles.
 *
 *   node scripts/city/grade-streets.mjs [public/city] [--dry] [--list]     (after level-rails.mjs; needs Node 22.18+)
 *   node scripts/city/build-traffic.mjs, build-transit.mjs, build-gps.mjs     (they take their heights from the tiles)
 *
 * The height model has a point every 20 m and is older than some streets: banks that are gone cross the S5, and streets
 * that pass under a bridge climb the embankment beside it. So points of the terrain near such places move, each as
 * little as will do, until no stretch is steeper than LIMIT; ends of ramps and embankments go with them. Under bridges
 * the ground only goes down. Buildings, lamps, benches and signs nearby come along. A second run changes next to nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { REDZIN, redzinOf } from '../../src/city/landmarks/redzinPlan.ts';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { HEIGHT_N as N, HEIGHT_STEP as S, L_BRIDGE, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { underpassesOf } from '../../src/city/underpass.ts';
import { root } from './street-tiles.mjs';
import { readTiles, writeTiles } from './tile-files.mjs';

const own = path.join(root, 'public/city');
const dir = path.resolve(process.argv.slice(2).find((q) => !q.startsWith('--')) ?? own), DRY = process.argv.includes('--dry');
/** Steepest slope that is left */
const LIMIT = (kind) => (kind >= LINE.trunk ? 0.06 : kind >= LINE.tertiary ? 0.08 : 0.12);
/** The same for ramps and bridges, which are smooth already where nothing went wrong */
const RAMP = 0.09;
const counts = (kind) => kind >= LINE.service;
/** No point of the terrain moves further than this (m) */
const FAR = 6;
/** Metres between points a slope is measured at, rounds, slope over the limit that is left alone */
const EVERY = 6, ROUNDS = 600, SPARE = 0.004;
const tiles = readTiles(dir);

// --- what can move: points of the terrain, points of decks ----------------------------
const val = [], was = [], mass = [], low = [], high = [];
const add = (y, m) => { val.push(y); was.push(y); mass.push(m); low.push(-Infinity); high.push(Infinity); return val.length - 1; };
const PER = T / S, grid = new Map(), at = (i, j) => i * 1048576 + j;
const placeOf = (key) => { const j = ((((key + 524288) % 1048576) + 1048576) % 1048576) - 524288; return [((key - j) / 1048576) * S, j * S]; };
for (const [k, { t }] of tiles) {
  const [ix, iz] = k.split('_').map(Number);
  for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) { const key = at(ix * PER + p, iz * PER + q); if (!grid.has(key)) grid.set(key, add(t.heights[p * N + q], 1)); }
  // Tiles of another folder may join here
  for (const [a, b, on] of [[-1, 0, (p) => p === 0], [1, 0, (p) => p === N - 1], [0, -1, (p, q) => q === 0], [0, 1, (p, q) => q === N - 1]]) {
    if (tiles.has(`${ix + a}_${iz + b}`)) continue;
    for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) if (on(p, q)) mass[grid.get(at(ix * PER + p, iz * PER + q))] = 0;
  }
}
/** The terrain under a point as a mix of its three nearest points, turned like the triangles of the game */
function mixAt(x, z) {
  const u = x / S, v = z / S, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const p = grid.get(at(i, j)), r = grid.get(fu > fv ? at(i + 1, j) : at(i, j + 1)), s = grid.get(at(i + 1, j + 1));
  if (p === undefined || r === undefined || s === undefined) return null;
  return fu > fv ? [[p, 1 - fu], [r, fu - fv], [s, fv]] : [[p, 1 - fv], [r, fv - fu], [s, fu]];
}
const height = (m, from = val) => m.reduce((h, [n, w]) => h + from[n] * w, 0);
for (const [n, y] of was.entries()) { low[n] = y - FAR; high[n] = y + FAR; }
// Landmarks stand on heights of their own (src/city/landmarks/sites.ts): x, z, radius
const LANDMARKS = [
  [-7040, 3890, 120], [-7560, 2700, 220], [-7287, 2843, 130], [-8600, -60, 260], [-8738, 3076, 100], [-9295, 2110, 100], [-9230, 2978, 130], [-8070, 3067, 90], [-8432, 3454, 90],
  [-8958, 3207, 60], [-9658, 6098, 220], [-9169, 1181, 160], [-8645, 2500, 110], [-12545, -649, 220], [-11962, 9411, 300], [-10060, -1389, 260], [-8985, 1372, 140], [-12360, -165, 90], [-8796, 1644, 130],
  [-8740, 2867, 60], [-9330, 2461, 70], [-9375, 2261, 60], [-5995, 3966, 40], [-7854, 2473, 40], [-9085, 2515, 70], [-8302, 3157, 70], [-8934, 1994, 80], [-8841, 2218, 80],
  [-10053, 1820, 60], [-8735, 2564, 60], [-8852, 1838, 110], [-8500, 3965, 110], [-10505, 3131, 65], [-8600, 2224, 85], [-8267, 1250, 40], [-9387, 617, 70], [-8708, 431, 60], [-8308, 28, 110],
];
// The viaduct of the eastern ring road at Długołęka: its embankments are right, the street below would pull them down
const KEPT = [[-16080, -6220, 130]];
if (dir === own || path.basename(dir) === 'obwodnica') for (const [key, n] of grid) { const [x, z] = placeOf(key); if (KEPT.some(([a, b, r]) => Math.hypot(a - x, b - z) < r)) mass[n] = 0; }
if (dir === own) for (const [key, n] of grid) {
  const [x, z] = placeOf(key);
  const [s, t] = redzinOf(x, z);
  if (LANDMARKS.some(([a, b, r]) => Math.hypot(a - x, b - z) < r) || (Math.abs(t) < 70 && s > REDZIN.north - 60 && s < REDZIN.south + 60)) mass[n] = 0;
}
// So do the floors of the underpasses
if (dir === own) for (const [k, { ox, oz }] of tiles) for (const u of underpassesOf(...k.split('_').map(Number))) {
  const [i, j] = [Math.round((u.ax + ox) / S), Math.round((u.az + oz) / S)];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const n = grid.get(at(i + a, j + b)); if (n !== undefined) mass[n] = 0; }
}

const nodes = new Map(), spot = (x, z) => `${Math.round(x * 4)}_${Math.round(z * 4)}`;
/** Points of decks by place; several where decks lie above each other */
function deckNode(x, z, y) {
  for (const a of [0, -0.1, 0.1]) for (const b of [0, -0.1, 0.1]) for (const n of nodes.get(spot(x + a, z + b)) ?? []) if (Math.abs(was[n.v] - y) < 0.5 && Math.hypot(n.x - x, n.z - z) < 0.08) return n;
  const n = { x, z, v: add(y, 1), ground: mixAt(x, z) }, k = spot(x, z);
  (nodes.get(k) ?? nodes.set(k, []).get(k)).push(n);
  return n;
}
const C = 20, ways = new Map(), cell = (x, z) => `${Math.floor(x / C)}_${Math.floor(z / C)}`;
for (const { t, ox, oz } of tiles.values()) for (const l of t.lines) if (l.kind !== LINE.stream) for (let i = 2; i < l.pts.length; i += 2) {
  const [ax, az, bx, bz] = [l.pts[i - 2] + ox, l.pts[i - 1] + oz, l.pts[i] + ox, l.pts[i + 1] + oz], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 8), room = l.kind === LINE.rail ? 5.8 : l.kind === LINE.tram || l.kind >= LINE.service ? 4.8 : 2.8;
  for (let k = 0; k <= n; k++) { const c = cell(ax + ((bx - ax) * k) / (n || 1), az + ((bz - az) * k) / (n || 1)); ways.set(c, Math.max(room, ways.get(c) ?? 0)); }
}
/** Room that streets, paths and tracks on the ground around a point need above them */
const roomAt = (x, z) => Math.max(0.3, ...[-C / 2, C / 2].flatMap((a) => [-C / 2, C / 2].map((b) => ways.get(cell(x + a, z + b)) ?? 0)));
/** |a - b| <= most, each a mix of points; or a - b = `off`, or a - b >= `off` */
const rules = [], decks = [];
for (const { t, ox, oz } of tiles.values()) for (const d of t.decks) {
  const ns = d.y.map((y, i) => deckNode(d.pts[i * 2] + ox, d.pts[i * 2 + 1] + oz, y));
  decks.push([d, ns]);
  for (let i = 1; i < ns.length; i++) {
    const [a, b] = [ns[i - 1], ns[i]], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (a === b) continue;
    if (counts(d.kind) && len > 1.5) rules.push({ a: [[a.v, 1]], b: [[b.v, 1]], most: Math.max(RAMP, LIMIT(d.kind)) * len, kind: d.kind });
    if (!(d.flags & L_BRIDGE)) continue;
    // The ground stays below a bridge, with room for what passes under it
    const n = Math.max(1, Math.ceil(len / 8));
    for (let k = 0; k <= n; k++) {
      const [x, z] = [a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n], y = was[a.v] + ((was[b.v] - was[a.v]) * k) / n, m = mixAt(x, z);
      if (!m) continue;
      const room = y - height(m, was) > 2.4 ? roomAt(x, z) : 0.3;
      for (const [g] of m) high[g] = Math.min(high[g], Math.max(was[g], y - room));
    }
  }
}
const all = [...nodes.values()].flat();
for (const n of all) {
  if (!n.ground) { mass[n.v] = 0; continue; }
  const off = was[n.v] - height(n.ground, was);
  if (off < 0.3) rules.push({ a: [[n.v, 1]], b: n.ground, off });
  else { rules.push({ a: [[n.v, 1]], b: n.ground, off: 0.2, over: true }); if (off > 2) low[n.v] = was[n.v]; }
  for (const o of nodes.get(spot(n.x, n.z)) ?? []) if (was[o.v] - was[n.v] > 2.4) high[n.v] = was[n.v];
}
for (const { t, ox, oz } of tiles.values()) for (const l of t.lines) {
  if (!counts(l.kind)) continue;
  // Evenly along the street, whatever its own points are
  let last = null, left = 0, gone = 0;
  const p = l.pts;
  for (let i = 2; i < p.length; i += 2) {
    const len = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    if (!last) last = mixAt(p[0] + ox, p[1] + oz);
    for (let s = EVERY - left; s <= len; s += EVERY) {
      const m = mixAt(p[i - 2] + ((p[i] - p[i - 2]) * s) / len + ox, p[i - 1] + ((p[i + 1] - p[i - 1]) * s) / len + oz);
      if (m && last) rules.push({ a: last, b: m, most: LIMIT(l.kind) * EVERY, kind: l.kind, x: p[i] + ox, z: p[i + 1] + oz });
      last = m; gone = s;
    }
    left = len < EVERY - left ? left + len : len - gone;
  }
}

// --- until all of them hold -------------------------------------------------------------
for (const r of rules) {
  const by = new Map();
  for (const [n, w] of r.a) by.set(n, (by.get(n) ?? 0) + w);
  for (const [n, w] of r.b) by.set(n, (by.get(n) ?? 0) - w);
  r.sum = [...by].filter(([, w]) => Math.abs(w) > 1e-9);
}
const wrong = (r) => {
  const d = r.sum.reduce((h, [n, w]) => h + val[n] * w, 0);
  if (r.most === undefined) return r.over ? Math.min(0, d - r.off) : d - r.off;
  return d > r.most ? d - r.most : d < -r.most ? d + r.most : 0;
};
const steep = () => rules.filter((r) => r.most !== undefined && Math.abs(wrong(r)) > SPARE * EVERY);
const first = steep();
// Only what is near to a wrong one ever moves: the rest is looked at when a point of it did
const of = new Map();
rules.forEach((r, i) => { for (const [n] of r.sum) (of.get(n) ?? of.set(n, []).get(n)).push(i); });
let active = new Set(first.map((r) => rules.indexOf(r)));
for (let round = 0; round < ROUNDS && active.size; round++) {
  const next = new Set();
  for (const i of active) {
    const r = rules[i], e = wrong(r);
    if (Math.abs(e) < 0.004) continue;
    // Points that are held by their bounds take no part
    const free = r.sum.filter(([n, w]) => mass[n] && !(e * w > 0 ? val[n] <= low[n] : val[n] >= high[n]));
    const total = free.reduce((q, [, w]) => q + w * w, 0);
    if (total < 0.02) continue; // points this far off would have to move too much
    for (const [n, w] of free) {
      val[n] = Math.max(low[n], Math.min(high[n], val[n] - (e * w) / total));
      for (const o of of.get(n)) next.add(o);
    }
  }
  active = next;
}

// --- back into the tiles --------------------------------------------------------------
const MIN = 0.02, moved = (n) => Math.abs(val[n] - was[n]) >= MIN, changed = [];
const by = (x, z) => { const m = mixAt(x, z); return m ? height(m) - height(m, was) : 0; };
const middle = (r) => { let [x, z] = [0, 0]; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; } return [(x * 2) / r.length, (z * 2) / r.length]; };
const deckOf = new Map(decks);
for (const [k, { t, ox, oz }] of tiles) {
  const [ix, iz] = k.split('_').map(Number);
  let any = false;
  for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) { const n = grid.get(at(ix * PER + p, iz * PER + q)); if (moved(n)) { t.heights[p * N + q] = val[n]; any = true; } }
  for (const d of t.decks) deckOf.get(d).forEach((n, i) => { if (moved(n.v)) { d.y[i] += val[n.v] - was[n.v]; any = true; } });
  if (!any) continue;
  for (const b of t.buildings) { const [x, z] = middle(b.rings[0]), up = by(x + ox, z + oz); if (Math.abs(up) >= MIN) { b.ground += up; b.drop += Math.abs(up); } }
  changed.push(k);
}
const now = steep(), points = [...grid.values()].filter(moved);
console.log({ tiles: tiles.size, changed: changed.length, points: points.length, most: +Math.max(0, ...points.map((n) => Math.abs(val[n] - was[n]))).toFixed(2), steep: first.length, left: now.length });
if (process.argv.includes('--list')) for (const r of now.sort((a, b) => Math.abs(wrong(b)) - Math.abs(wrong(a))).slice(0, 25)) console.log(r.kind, r.x?.toFixed(0) ?? 'deck', r.z?.toFixed(0) ?? all.filter((n) => n.v === r.a[0][0]).map((n) => `${n.x.toFixed(0)} ${n.z.toFixed(0)}`)[0], wrong(r).toFixed(2));
if (process.argv.includes('--list')) {
  const far = [];
  for (const [key, n] of grid) if (moved(n)) far.push([...placeOf(key), val[n] - was[n]]);
  const places = [];
  for (const q of far.sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]))) if (!places.some((v) => Math.hypot(v[0] - q[0], v[1] - q[1]) < 150)) places.push(q);
  console.log(places.length, 'places', places.slice(0, 60).map(([x, z, up]) => `${x},${z} ${up > 0 ? '+' : ''}${up.toFixed(1)}`).join('  '));
}
if (DRY || !changed.length) process.exit();
writeTiles(dir, tiles, changed);
if (dir !== own) process.exit(); // the rest is about Wrocław

const pub = (f) => path.join(root, 'public', f), things = {};
/** How far the ground or the deck under a thing standing at height y has moved */
function under(x, z, y) {
  const m = mixAt(x, z);
  return m && Math.abs(height(m, was) - y) < 0.6 ? height(m) - height(m, was) : 0;
}
for (const f of ['lamps-city.bin', 'furniture-city.bin', 'signs-city.bin']) {
  const data = fs.readFileSync(pub(f)), lamps = decodeLamps(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  things[f] = 0;
  for (const l of lamps.values()) for (let i = 0; i < l.length; i += LAMP_N) { const up = under(l[i], l[i + 1], l[i + 2]); if (Math.abs(up) >= MIN) { l[i + 2] += up; things[f]++; } }
  if (things[f]) fs.writeFileSync(pub(f), encodeLamps(lamps));
}
{
  const f = pub('signals-city.json'), signals = JSON.parse(fs.readFileSync(f, 'utf8'));
  things.signals = 0;
  for (const q of [...signals.lines, ...signals.heads]) { const up = under(q[0], q[1], q[2]); if (Math.abs(up) >= MIN) { q[2] = +(q[2] + up).toFixed(2); things.signals++; } }
  if (things.signals) fs.writeFileSync(f, JSON.stringify(signals));
}
console.log(things);
