/**
 * OpenStreetMap roads + height model -> roads cut into the hillside (src/city/mountainRoad.ts), and the terrain
 * grid that goes with them.
 *
 *   node scripts/city/mountain-road.mjs region.v8 nmt-folder public/city/sowie/road.bin [--step 5]
 *
 * region.v8: osm-extract.mjs with the box of the region; nmt-folder: 5 m squares (heights.mjs has the address).
 * The roads (MOUNTAIN_ROADS below) do not touch: where they meet, and in the towns between them, ordinary streets of the tiles
 * take over. All of them share one file, one after another; F_LAST marks the last section of each.
 * Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import { lonLatToHall } from '../../src/city/geo.ts';
import { DITCH, encodeRoad, decodeRoad, F_BRIDGE, F_LAST, F_DITCH_L, F_DITCH_R, F_RAIL_L, F_RAIL_R, F_SETTS, F_VILLAGE, finishRoad, REACH, RoadIndex, sectionSide, SIDE_POINTS, VERGE } from '../../src/city/mountainRoad.ts';
import { HALL_ZERO, loadRegionTerrain } from './region-heights.mjs';
import { buildGraph, route } from './route.mjs';

/**
 * `via`: points of the road (hall coordinates, the nearest nodes are taken; the quickest way between them). `trim`: metres
 * left out at both ends, for a junction there. `closed`: ends behind a wall of concrete, where the map ends.
 */
export const MOUNTAIN_ROADS = [
  { name: 'Walim – Rościszów', via: [[38150, 42885], [37046, 34363]], closed: [true, false] },
  { name: 'Kamionki – Jugowska – Sokola – Walim', via: [[38910, 34369], [42946, 36748], [44458, 39070], [42650, 40800], [42428, 40983], [38842, 42577]], trim: [0, 16] },
  { name: 'Sokolec – Jugów – Wolibórz', via: [[44496, 39013], [45800, 37430], [47772, 36639], [48575, 34051], [50701, 32502]], trim: [20, 34] },
  { name: 'Bielawa – Woliborska – Srebrna – Srebrna Góra', via: [[42068, 31132], [45704, 31386], [49557, 32285], [52353, 28282], [51750, 26666], [51642, 25004]], closed: [false, true] },
];
const HALF = 3.25;
const STEP = 3;

const project = (ll) => { const out = []; for (let i = 0; i < ll.length; i += 2) out.push(lonLatToHall(ll[i], ll[i + 1])); return out; };
const gauss = (a, sigma, closed) => {
  const r = Math.ceil(sigma * 3), k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), n = a.length;
  // Mirrored through the end points, so those stay where they are
  const at = (i) => (i < 0 ? 2 * a[0] - a[Math.min(n - 1, -i)] : i >= n ? 2 * a[n - 1] - a[Math.max(0, 2 * n - 2 - i)] : a[i]);
  return a.map((_, i) => { let s = 0, w = 0; for (let q = -r; q <= r; q++) { s += at(i + q) * k[q + r]; w += k[q + r]; } return s / w; });
};
const runs = (flag, min, gap) => { // closes gaps shorter than `gap`, then drops runs shorter than `min` samples
  const f = flag.slice();
  for (const [v, len] of [[false, gap], [true, min]]) for (let i = 0; i < f.length;) { let j = i; while (j < f.length && f[j] === f[i]) j++; if (f[i] === v && j - i < len && i > 0 && j < f.length) f.fill(!v, i, j); i = j; }
  return f;
};

/** The road's ways as one line of [x, z]; out[i].w = way leading to point i */
export function chain(graph, { name, via, trim = [0, 0] }) {
  const out = [];
  for (let i = 1; i < via.length; i++) {
    const { pts, by } = route(graph, out.at(-1)?.p ?? via[0], via[i]);
    if (pts.length < 2) throw new Error(`${name}: no way to ${via[i]}`);
    pts.forEach((p, k) => { if (k || !out.length) out.push({ p, w: by[k] }); });
  }
  const cut = (d) => {
    while (d > 0) {
      const [a, b] = [out.at(-1).p, out.at(-2).p], l = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (l <= d) { out.pop(); d -= l; continue; }
      out.at(-1).p = [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
      return;
    }
  };
  cut(trim[1]);
  if (trim[0]) { // the ways belong to the stretches between the points: moved by one when turned round
    const turn = () => { const w = out.map((q) => q.w); out.reverse(); out.forEach((q, i) => { q.w = w[w.length - i]; }); };
    turn(); cut(trim[0]); turn();
  }
  return out;
}

/** One road by itself: its axis, heights along it and what stands beside it */
function layAxis(data, raw, line, housesNear) {
  // --- axis: 1 m samples, smoothed, then a section every STEP
  let X = [], Z = [], T = [];
  for (let i = 1; i < line.length; i++) { const [a, b] = [line[i - 1].p, line[i].p], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l)); for (let k = i === 1 ? 0 : 1; k <= n; k++) { X.push(a[0] + ((b[0] - a[0]) * k) / n); Z.push(a[1] + ((b[1] - a[1]) * k) / n); T.push(line[i].w.tags); } }
  X = gauss(X, 4); Z = gauss(Z, 4);
  const radiusAt = (X, Z, i, w) => { // circle through three points `w` samples apart; + = turns right
    const a = Math.max(0, i - w), b = Math.min(X.length - 1, i + w), [ux, uz, vx, vz] = [X[i] - X[a], Z[i] - Z[a], X[b] - X[i], Z[b] - Z[i]];
    const cr = ux * vz - uz * vx, k = (2 * cr) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(ux + vx, uz + vz) || 1); return Math.abs(k) < 1e-5 ? Infinity : 1 / k; };
  // Street corners and hairpins drawn too sharp for a car: rounded until they have 9 m
  for (let pass = 0; pass < 60; pass++) {
    const tight = X.map((_, i) => i > 5 && i < X.length - 6 && Math.abs(radiusAt(X, Z, i, 4)) < 9);
    if (!tight.some(Boolean)) break;
    const near = tight.map((_, i) => tight.slice(Math.max(0, i - 8), i + 9).some(Boolean)), [x, z] = [gauss(X, 2.5), gauss(Z, 2.5)];
    X = X.map((v, i) => (near[i] ? x[i] : v)); Z = Z.map((v, i) => (near[i] ? z[i] : v));
  }
  const way = [0]; for (let i = 1; i < X.length; i++) way.push(way[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]));
  const n = Math.round(way.at(-1) / STEP) + 1, xs = [], zs = [], tags = [];
  for (let i = 0, k = 0; i < n; i++) { const s = (way.at(-1) * i) / (n - 1); while (k < X.length - 2 && way[k + 1] < s) k++; const t = (s - way[k]) / (way[k + 1] - way[k]); xs.push(X[k] + (X[k + 1] - X[k]) * t); zs.push(Z[k] + (Z[k + 1] - Z[k]) * t); tags.push(T[k]); }
  const radius = xs.map((_, i) => radiusAt(xs, zs, i, 3));
  // --- heights along it; the height model has no bridges, so those are spanned
  const dem = xs.map((x, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]), nx = -(zs[b] - zs[a]) / l, nz = (xs[b] - xs[a]) / l; return [-2, 0, 2].reduce((s, d) => s + raw(x + nx * d, zs[i] + nz * d) / 3, 0); });
  if (dem.some(Number.isNaN)) throw new Error('road leaves the height data');
  const bridge = tags.map((t) => !!t.bridge && t.bridge !== 'no'), span = bridge.map((_, i) => bridge.slice(Math.max(0, i - 3), i + 4).some(Boolean));
  const base = dem.slice(); for (let i = 1; i < n;) { if (!span[i]) { i++; continue; } let j = i; while (j < n - 1 && span[j]) j++; for (let k = i; k < j; k++) base[k] = dem[i - 1] + ((dem[j] - dem[i - 1]) * (k - i + 1)) / (j - i + 1); i = j + 1; }
  const y = gauss(base, 13 / STEP);
  // --- surroundings
  const village = runs(xs.map((x, i) => housesNear(x, zs[i], 45) >= 2), 20, 40);
  // Side roads join here: no ditch and no rail across them
  const joins = new Uint8Array(n * 2);
  const own = new Set(line.map((q) => q.w?.id)), dirOf = (i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]); return [(xs[b] - xs[a]) / l, (zs[b] - zs[a]) / l]; };
  const cell = new Map(); xs.forEach((x, i) => { const k = `${Math.floor(x / 20)},${Math.floor(zs[i] / 20)}`; cell.set(k, [...(cell.get(k) ?? []), i]); });
  for (const w of data.ways) { if (!w.tags.highway || own.has(w.id) || /^(footway|path|steps|proposed|construction)$/.test(w.tags.highway)) continue; const p = project(w.ll); for (let k = 1; k < p.length; k++) { const l = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]), m = Math.ceil(l / 2); for (let q = 0; q <= m; q++) { const x = p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * q) / m, z = p[k - 1][1] + ((p[k][1] - p[k - 1][1]) * q) / m; for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const i of cell.get(`${Math.floor(x / 20) + gx},${Math.floor(z / 20) + gz}`) ?? []) { const [dx, dz] = dirOf(i), d = (z - zs[i]) * dx - (x - xs[i]) * dz, u = (x - xs[i]) * dx + (z - zs[i]) * dz; if (Math.abs(u) < 5 && Math.abs(d) > 2.5 && Math.abs(d) < 8) joins[i * 2 + (d > 0 ? 1 : 0)] = 1; } } } }
  const bank = gauss(radius.map((r) => (Number.isFinite(r) ? -Math.sign(r) * Math.min(0.055, 2.6 / Math.abs(r)) : 0)), 8 / STEP).map((b, i) => (village[i] ? b * 0.4 : b));
  return { n, xs, zs, y, bank: gauss(bank, 2), radius, dem, tags, bridge, span, village, joins, ways: own };
}

export function layRoads(data, terrain, roads, G = 5) {
  const raw = (x, z) => terrain.height(x, z), graph = buildGraph(data.ways);
  const houses = data.ways.filter((w) => w.tags.building).map((w) => lonLatToHall(w.ll[0], w.ll[1])), hc = new Map();
  for (const h of houses) { const k = `${Math.floor(h[0] / 50)},${Math.floor(h[1] / 50)}`; hc.set(k, [...(hc.get(k) ?? []), h]); }
  const housesNear = (x, z, r) => { let c = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const h of hc.get(`${Math.floor(x / 50) + i},${Math.floor(z / 50) + j}`) ?? []) if (Math.hypot(h[0] - x, h[1] - z) < r) c++; return c; };
  const laid = roads.map((q) => layAxis(data, raw, chain(graph, q), housesNear)), all = (k) => laid.flatMap((q) => Array.from(q[k]));
  const n = laid.reduce((s, q) => s + q.n, 0), ways = new Set(laid.flatMap((q) => [...q.ways]));
  const [xs, zs, y, radius, dem, tags, bridge, span, village, joins] = ['xs', 'zs', 'y', 'radius', 'dem', 'tags', 'bridge', 'span', 'village', 'joins'].map(all);
  /** First and last section of every road, and the road of a section */
  const parts = []; for (const q of laid) { const from = parts.length ? parts.at(-1)[1] + 1 : 0; parts.push([from, from + q.n - 1]); }
  const flags = new Uint8Array(n); for (const [, b] of parts) flags[b] = F_LAST;
  const r = finishRoad({ n, xz: Float64Array.from(xs.flatMap((x, i) => [x, zs[i]])), y: Float32Array.from(y), bank: Float32Array.from(all('bank')), half: new Float32Array(n).fill(HALF), flags, edge: new Float32Array(n * 2), edgeY: new Float32Array(n * 2), midY: new Float32Array(n * 2) });
  /** Sections near an open end: there the grid stays level with the road, for the street that goes on */
  const open = new Uint8Array(n); parts.forEach(([a, b], k) => { const c = roads[k].closed ?? []; if (!c[0]) open.fill(1, a, a + 3); if (!c[1]) open.fill(1, b - 2, b + 1); });
  const off = (i, s, d) => [r.xz[i * 2] - (s ? 1 : -1) * r.dir[i * 2 + 1] * d, r.xz[i * 2 + 1] + (s ? 1 : -1) * r.dir[i * 2] * d];
  for (let i = 0; i < n; i++) r.flags[i] |= (tags[i].surface === 'sett' || tags[i].surface === 'cobblestone' ? F_SETTS : 0) | (village[i] ? F_VILLAGE : 0) | (bridge[i] ? F_BRIDGE : 0);
  const cell = new Map(); xs.forEach((x, i) => { const k = `${Math.floor(x / 20)},${Math.floor(zs[i] / 20)}`; (cell.get(k) ?? cell.set(k, []).get(k)).push(i); });
  for (const s of [0, 1]) for (const [first, last] of parts) {
    const uphill = [], drop = [];
    for (let i = first; i <= last; i++) {
      const h = (d) => raw(...off(i, s, d)) - y[i];
      uphill.push(!village[i] && !span[i] && !joins[i * 2 + s] && h(8) > 0.3);
      drop.push(!village[i] && !joins[i * 2 + s] && (Math.min(h(9), h(13)) < -2.5 || span[i]));
    }
    runs(uphill, 6, 5).forEach((f, k) => { const i = first + k; if (f && !joins[i * 2 + s]) r.flags[i] |= s ? F_DITCH_R : F_DITCH_L; });
    runs(drop, 8, 6).forEach((f, k) => { const i = first + k; if (f && !joins[i * 2 + s]) r.flags[i] |= s ? F_RAIL_R : F_RAIL_L; });
    // How far the strip may reach: not past the centre of a bend, nor half way to another leg
    let e = [];
    for (let i = first; i <= last; i++) {
      let d = village[i] ? HALF + VERGE + 2 : 11;
      const R = radius[i];
      if (Number.isFinite(R) && (R > 0) === (s === 1)) d = Math.min(d, 0.86 * Math.abs(R));
      for (; d > HALF + 0.6; d -= 0.4) { const [x, z] = off(i, s, d); let ok = true; for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const k of cell.get(`${Math.floor(x / 20) + gx},${Math.floor(z / 20) + gz}`) ?? []) if ((k < first || k > last || Math.abs(k - i) * STEP > 30) && Math.hypot(xs[k] - x, zs[k] - z) < d + 1) ok = false; if (ok) break; }
      e.push(d);
    }
    e = e.map((_, i) => Math.min(...e.slice(Math.max(0, i - 2), i + 3)));
    e = gauss(e, 2).map((v, i) => Math.min(v, e[i] + 0.3));
    e.forEach((v, k) => { r.edge[(first + k) * 2 + s] = Math.round(Math.max(HALF + 0.6, v) * 10) / 10; });
  }
  // --- terrain grid around it
  const index = new RoadIndex(r), nodes = new Map();
  const node = (i, j) => { const k = i * 65536 + j; let v = nodes.get(k); if (!v) { const x = i * G, z = j * G; const { i: at } = index.locate(x, z); nodes.set(k, (v = { h: index.shape(x, z, raw(x, z)), under: at >= 0, open: at >= 0 && open[at] === 1 })); } return v; };
  const tri = (x, z) => { const u = x / G, v = z / G, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, p = node(i, j), s = node(i + 1, j + 1); return fu > fv ? [p, node(i + 1, j), s, 1 - fu, fu - fv, fv] : [p, node(i, j + 1), s, 1 - fv, fv - fu, fu]; };
  const at = (x, z) => { const [a, b, c, p, q, t] = tri(x, z); return a.h * p + b.h * q + c.h * t; };
  const settle = () => { for (let i = 0; i < n; i++) for (const s of [0, 1]) {
    const e = r.edge[i * 2 + s]; r.edgeY[i * 2 + s] = at(...off(i, s, e));
    const from = HALF + VERGE + (r.flags[i] & (s ? F_DITCH_R : F_DITCH_L) ? DITCH.end : 0), d = (Math.min(from, e) + e) / 2, p = off(i, s, d);
    const m = index.shape(p[0], p[1], raw(p[0], p[1])); r.midY[i * 2 + s] = Math.max(Math.min(m, Math.max(r.edgeY[i * 2 + s], y[i]) + 0.3), Math.min(r.edgeY[i * 2 + s], y[i]) - 0.3);
  } };
  let above = 0;
  for (let pass = 0; pass < 8; pass++) {
    settle(); above = 0;
    for (let i = 0; i < n - 1; i++) if (!(r.flags[i] & F_LAST)) for (const f of [0, 0.5]) for (const s of [0, 1]) for (let d = 0; d < r.edge[i * 2 + s] - 0.7; d += 0.9) {
      const [a, b] = [off(i, s, d), off(i + 1, s, d)], x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, h = index.heightAt(x, z); if (Number.isNaN(h)) continue;
      const [p, q, t, wp, wq, wt] = tri(x, z), over = p.h * wp + q.h * wq + t.h * wt - (h - 0.08); if (over <= 0) continue;
      above = Math.max(above, over);
      for (const c of [p, q, t]) if (c.under) c.h -= c.open ? Math.max(0, over - 0.07) : over + 0.05;
    }
  }
  settle();
  return { road: r, index, parts, ways, grid: { at, step: G, node: (i, j) => node(i, j).h }, info: { dem, radius, above, tags, village } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , input, dir, out, ...o] = process.argv, G = o.includes('--step') ? +o[o.indexOf('--step') + 1] : 5;
  const data = v8.deserialize(fs.readFileSync(input)), terrain = loadRegionTerrain(dir);
  console.time('road');
  const { road: r0, grid, info, parts } = layRoads(data, terrain, MOUNTAIN_ROADS, G);
  console.timeEnd('road');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const bytes = encodeRoad(r0); fs.writeFileSync(out, bytes);
  // Everything below is measured on what the game will read
  const r = decodeRoad(bytes.buffer), ix = new RoadIndex(r), n = r.n, f2 = (v) => v.toFixed(2), on = (i) => !(r.flags[i] & F_LAST);
  const asl = (i) => Math.round(r.y[i] + HALL_ZERO);
  console.log(`${out}: ${bytes.length} B, ${n} sections`);
  parts.forEach(([a, b], k) => {
    let top = a, g3 = 0, g50 = 0, dev = 0, dv = a;
    const grade = (i, w) => { const p = Math.max(a, i - w), q = Math.min(b, i + w); return Math.abs((r.y[q] - r.y[p]) / (r.way[q] - r.way[p])); };
    for (let i = a; i <= b; i++) { if (r.y[i] > r.y[top]) top = i; g3 = Math.max(g3, grade(i, 1)); g50 = Math.max(g50, grade(i, 8)); const e = Math.abs(r.y[i] - info.dem[i]); if (e > dev && !(r.flags[i] & F_BRIDGE)) { dev = e; dv = i; } }
    const tight = info.radius.slice(a + 3, b - 2).reduce((m, v) => Math.min(m, Math.abs(v)), Infinity);
    console.log(`${MOUNTAIN_ROADS[k].name}: ${Math.round(r.way[b] - r.way[a])} m; ${asl(a)} -> ${asl(top)} (at ${Math.round(r.way[top] - r.way[a])} m: ${Math.round(r.xz[top * 2])}, ${Math.round(r.xz[top * 2 + 1])}) -> ${asl(b)} m a.s.l.; grade ${f2(g3 * 100)} % (over 50 m: ${f2(g50 * 100)} %), tightest R ${f2(tight)}, profile vs model ${f2(dev)} m at ${Math.round(r.xz[dv * 2])}, ${Math.round(r.xz[dv * 2 + 1])}`);
  });
  const len = (m) => { let s = 0; for (let i = 1; i < n; i++) if (on(i - 1) && r.flags[i] & m) s += r.way[i] - r.way[i - 1]; return Math.round(s); };
  console.log(`setts ${len(F_SETTS)} m, village ${len(F_VILLAGE)} m, ditch L/R ${len(F_DITCH_L)}/${len(F_DITCH_R)} m, rail L/R ${len(F_RAIL_L)}/${len(F_RAIL_R)} m, bridges ${len(F_BRIDGE)} m, bank max ${f2(Math.max(...r.bank.map(Math.abs)) * 100)} %`);
  // Wheels: four tracks, every half metre
  const H = (x, z) => { const h = ix.heightAt(x, z); return Number.isNaN(h) ? grid.at(x, z) : h; };
  let step = 0, pit = 0, lost = 0; for (const d of [-2.6, -1, 1, 2.6]) { let h0, h1; for (let i = 0; i < n - 1; i++) if (!on(i)) h0 = h1 = undefined; else for (let q = 0; q < 6; q++) { const t = q / 6, x = r.xz[i * 2] - r.dir[i * 2 + 1] * d, z = r.xz[i * 2 + 1] + r.dir[i * 2] * d, x2 = r.xz[i * 2 + 2] - r.dir[i * 2 + 3] * d, z2 = r.xz[i * 2 + 3] + r.dir[i * 2 + 2] * d, px = x + (x2 - x) * t, pz = z + (z2 - z) * t, h = ix.heightAt(px, pz); if (Number.isNaN(h)) { lost++; continue; } if (h0 !== undefined) { step = Math.max(step, Math.abs(h - h0)); if (h1 !== undefined) pit = Math.max(pit, Math.abs(h - 2 * h0 + h1)); } h1 = h0; h0 = h; } }
  console.log(`wheel tracks: largest step ${f2(step * 100)} cm, change of step ${f2(pit * 100)} cm per half metre, points off the strip ${lost}`);
  // Mesh against heights, and the strip's rim against the grid beyond it. Both triangles of every quad, thirds of a triangle
  const da = new Float64Array(SIDE_POINTS), ya = new Float64Array(SIDE_POINTS), db = new Float64Array(SIDE_POINTS), yb = new Float64Array(SIDE_POINTS); let mesh = 0, slope = 0, rim = 0, rimAt = 0, rims = [], poke = 0, pokes = 0, total = 0;
  for (let i = 0; i < n - 1; i++) if (on(i)) for (const s of [0, 1]) { sectionSide(r, i, s, da, ya); sectionSide(r, i + 1, s, db, yb); const sg = s ? 1 : -1, V = (q, d, y) => [r.xz[q * 2] - r.dir[q * 2 + 1] * d * sg, y, r.xz[q * 2 + 1] + r.dir[q * 2] * d * sg];
    for (let k = 1; k < SIDE_POINTS; k++) { const [a, b, c, e] = [V(i, da[k - 1], ya[k - 1]), V(i, da[k], ya[k]), V(i + 1, db[k - 1], yb[k - 1]), V(i + 1, db[k], yb[k])]; for (const t of [[a, b, c], [b, e, c]]) { const m = [0, 1, 2].map((q) => (t[0][q] + t[1][q] + t[2][q]) / 3), h = ix.heightAt(m[0], m[2]); if (Number.isNaN(h)) continue; const v = Math.abs(h - m[1]); if (k === 1) mesh = Math.max(mesh, v); else slope = Math.max(slope, v); const g = grid.at(m[0], m[2]) - m[1]; total++; if (g > 0.03 && k < SIDE_POINTS - 1) { pokes++; poke = Math.max(poke, g); } } }
    for (const t of [0, 0.5]) { const [a, b] = [V(i, da[6], ya[6]), V(i + 1, db[6], yb[6])], m = [0, 1, 2].map((q) => a[q] + (b[q] - a[q]) * t), v = Math.abs(grid.at(m[0], m[2]) - m[1]); rims.push(v); if (v > rim) { rim = v; rimAt = i; } } }
  rims.sort((a, b) => a - b);
  console.log(`mesh vs heights: carriageway ${f2(mesh * 100)} cm, beside it ${f2(slope * 100)} cm; rim vs grid: 95 % ${f2(rims[Math.floor(rims.length * 0.95)] * 100)} cm, max ${f2(rim * 100)} cm at ${Math.round(r.way[rimAt])}; grid above strip: ${pokes} of ${total} triangles, max ${f2(poke)} m`);
  let steep = 0, steepN = 0, cnt = 0; for (let i = 0; i < n; i += 2) for (const s of [0, 1]) for (let d = r.edge[i * 2 + s] + 1; d < REACH - 2; d += 2) { const x = r.xz[i * 2] - (s ? 1 : -1) * r.dir[i * 2 + 1] * d, z = r.xz[i * 2 + 1] + (s ? 1 : -1) * r.dir[i * 2] * d; if (ix.locate(x, z).i >= 0 || ix.locate(x + 1, z).i >= 0) continue; const g = Math.abs(grid.at(x + 1, z) - grid.at(x, z)); cnt++; if (g > 1) steepN++; steep = Math.max(steep, g); }
  console.log(`hillside near the road: steepest ${f2(steep)} m per metre, steeper than 45° ${f2((steepN / cnt) * 100)} %`);
}
