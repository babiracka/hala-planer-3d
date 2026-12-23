/**
 * OpenStreetMap road + height model -> a road cut into the hillside (src/city/mountainRoad.ts), and the terrain
 * grid that goes with it.
 *
 *   node scripts/city/mountain-road.mjs region.v8 nmt-folder public/city/sowie/road.bin [--step 5]
 *
 * region.v8: osm-extract.mjs with the box of the region; nmt-folder: 5 m squares (heights.mjs has the address).
 * The road here: 383 over Przełęcz Walimska, from Walim to Rościszów, the rally stage.
 * Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { fileURLToPath } from 'node:url';
import { lonLatToHall } from '../../src/city/geo.ts';
import { DITCH, encodeRoad, decodeRoad, F_BRIDGE, F_DITCH_L, F_DITCH_R, F_RAIL_L, F_RAIL_R, F_SETTS, F_VILLAGE, finishRoad, REACH, RoadIndex, sectionSide, SIDE_POINTS, VERGE } from '../../src/city/mountainRoad.ts';
import { HALL_ZERO, loadRegionTerrain } from './region-heights.mjs';

/** Ends of the stretch (hall coordinates, the nearest nodes of the road are taken) and where the stage starts */
export const WALIM_ROSCISZOW = { ref: '383', from: [38150, 42885], to: [37046, 34363], start: [38842, 42577] };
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

/** The road's ways as one line of [x, z] with the tags of each stretch */
function chain(ways, { ref, from, to }) {
  const P = [], ids = new Map(), E = [];
  const node = (lo, la) => { const k = `${lo.toFixed(7)},${la.toFixed(7)}`; let i = ids.get(k); if (i === undefined) { ids.set(k, (i = P.length)); P.push(lonLatToHall(lo, la)); E.push([]); } return i; };
  for (const w of ways) if (w.tags.ref === ref && w.tags.highway === 'secondary') for (let i = 2, a = node(w.ll[0], w.ll[1]); i < w.ll.length; i += 2) { const b = node(w.ll[i], w.ll[i + 1]); const d = Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]); E[a].push([b, d, w]); E[b].push([a, d, w]); a = b; }
  const near = (q) => P.reduce((m, p, i) => (Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(P[m][0] - q[0], P[m][1] - q[1]) ? i : m), 0);
  const s = near(from), t = near(to), dist = new Map([[s, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let n = -1; for (const [i, d] of dist) if (!done.has(i) && (n < 0 || d < dist.get(n))) n = i;
    if (n < 0) throw new Error('road is broken');
    if (n === t) break;
    done.add(n);
    for (const [m, d, w] of E[n]) if (dist.get(n) + d < (dist.get(m) ?? Infinity)) { dist.set(m, dist.get(n) + d); prev.set(m, [n, w]); }
  }
  const out = [];
  for (let n = t; n !== undefined; n = prev.get(n)?.[0]) out.push({ p: P[n], w: prev.get(n)?.[1] });
  out.reverse();
  return out; // out[i].w = way leading to point i
}

export function layRoad(data, terrain, stage, G = 5) {
  const line = chain(data.ways, stage);
  const raw = (x, z) => terrain.height(x, z);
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
  const houses = data.ways.filter((w) => w.tags.building).map((w) => lonLatToHall(w.ll[0], w.ll[1])), hc = new Map();
  for (const h of houses) { const k = `${Math.floor(h[0] / 50)},${Math.floor(h[1] / 50)}`; hc.set(k, [...(hc.get(k) ?? []), h]); }
  const housesNear = (x, z, r) => { let c = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const h of hc.get(`${Math.floor(x / 50) + i},${Math.floor(z / 50) + j}`) ?? []) if (Math.hypot(h[0] - x, h[1] - z) < r) c++; return c; };
  const village = runs(xs.map((x, i) => housesNear(x, zs[i], 45) >= 2), 20, 40);
  // Side roads join here: no ditch and no rail across them
  const joins = new Uint8Array(n * 2);
  const own = new Set(line.map((q) => q.w?.id)), dirOf = (i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]); return [(xs[b] - xs[a]) / l, (zs[b] - zs[a]) / l]; };
  const cell = new Map(); xs.forEach((x, i) => { const k = `${Math.floor(x / 20)},${Math.floor(zs[i] / 20)}`; cell.set(k, [...(cell.get(k) ?? []), i]); });
  for (const w of data.ways) { if (!w.tags.highway || own.has(w.id) || /^(footway|path|steps|proposed|construction)$/.test(w.tags.highway)) continue; const p = project(w.ll); for (let k = 1; k < p.length; k++) { const l = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]), m = Math.ceil(l / 2); for (let q = 0; q <= m; q++) { const x = p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * q) / m, z = p[k - 1][1] + ((p[k][1] - p[k - 1][1]) * q) / m; for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) for (const i of cell.get(`${Math.floor(x / 20) + gx},${Math.floor(z / 20) + gz}`) ?? []) { const [dx, dz] = dirOf(i), d = (z - zs[i]) * dx - (x - xs[i]) * dz, u = (x - xs[i]) * dx + (z - zs[i]) * dz; if (Math.abs(u) < 5 && Math.abs(d) > 2.5 && Math.abs(d) < 8) joins[i * 2 + (d > 0 ? 1 : 0)] = 1; } } } }
  const bank = gauss(radius.map((r) => (Number.isFinite(r) ? -Math.sign(r) * Math.min(0.055, 2.6 / Math.abs(r)) : 0)), 8 / STEP).map((b, i) => (village[i] ? b * 0.4 : b));
  const r = finishRoad({ n, xz: Float64Array.from(xs.flatMap((x, i) => [x, zs[i]])), y: Float32Array.from(y), bank: Float32Array.from(gauss(bank, 2)), half: new Float32Array(n).fill(HALF), flags: new Uint8Array(n), edge: new Float32Array(n * 2), edgeY: new Float32Array(n * 2), midY: new Float32Array(n * 2) });
  const off = (i, s, d) => [r.xz[i * 2] - (s ? 1 : -1) * r.dir[i * 2 + 1] * d, r.xz[i * 2 + 1] + (s ? 1 : -1) * r.dir[i * 2] * d];
  for (let i = 0; i < n; i++) r.flags[i] = (tags[i].surface === 'sett' || tags[i].surface === 'cobblestone' ? F_SETTS : 0) | (village[i] ? F_VILLAGE : 0) | (bridge[i] ? F_BRIDGE : 0);
  for (const s of [0, 1]) {
    const uphill = [], drop = [];
    for (let i = 0; i < n; i++) {
      const h = (d) => raw(...off(i, s, d)) - y[i];
      uphill.push(!village[i] && !span[i] && !joins[i * 2 + s] && h(8) > 0.3);
      drop.push(!village[i] && !joins[i * 2 + s] && (Math.min(h(9), h(13)) < -2.5 || span[i]));
    }
    runs(uphill, 6, 5).forEach((f, i) => { if (f && !joins[i * 2 + s]) r.flags[i] |= s ? F_DITCH_R : F_DITCH_L; });
    runs(drop, 8, 6).forEach((f, i) => { if (f && !joins[i * 2 + s]) r.flags[i] |= s ? F_RAIL_R : F_RAIL_L; });
    // How far the strip may reach: not past the centre of a bend, nor half way to another leg
    let e = [];
    for (let i = 0; i < n; i++) {
      let d = village[i] ? HALF + VERGE + 2 : 11;
      const R = radius[i];
      if (Number.isFinite(R) && (R > 0) === (s === 1)) d = Math.min(d, 0.86 * Math.abs(R));
      for (; d > HALF + 0.6; d -= 0.4) { const [x, z] = off(i, s, d); let ok = true; for (let k = 0; k < n && ok; k += 1) if (Math.abs(k - i) * STEP > 30 && Math.hypot(xs[k] - x, zs[k] - z) < d + 1) ok = false; else if (Math.hypot(xs[k] - x, zs[k] - z) > 60) k += 12; if (ok) break; }
      e.push(d);
    }
    e = e.map((_, i) => Math.min(...e.slice(Math.max(0, i - 2), i + 3)));
    e = gauss(e, 2).map((v, i) => Math.min(v, e[i] + 0.3));
    e.forEach((v, i) => { r.edge[i * 2 + s] = Math.round(Math.max(HALF + 0.6, v) * 10) / 10; });
  }
  // --- terrain grid around it
  const index = new RoadIndex(r), nodes = new Map();
  const node = (i, j) => { const k = i * 65536 + j; let v = nodes.get(k); if (!v) { const x = i * G, z = j * G; nodes.set(k, (v = { h: index.shape(x, z, raw(x, z)), under: index.locate(x, z).i >= 0 })); } return v; };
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
    for (let i = 0; i < n - 1; i++) for (const f of [0, 0.5]) for (const s of [0, 1]) for (let d = 0; d < r.edge[i * 2 + s] - 0.7; d += 0.9) {
      const [a, b] = [off(i, s, d), off(i + 1, s, d)], x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f, h = index.heightAt(x, z); if (Number.isNaN(h)) continue;
      const [p, q, t, wp, wq, wt] = tri(x, z), over = p.h * wp + q.h * wq + t.h * wt - (h - 0.08); if (over <= 0) continue;
      above = Math.max(above, over);
      for (const c of [p, q, t]) if (c.under) c.h -= over + 0.05;
    }
  }
  settle();
  return { road: r, index, grid: { at, step: G, node: (i, j) => node(i, j).h }, info: { dem, radius, above, tags, village } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , input, dir, out, ...o] = process.argv, G = o.includes('--step') ? +o[o.indexOf('--step') + 1] : 5;
  const data = v8.deserialize(fs.readFileSync(input)), terrain = loadRegionTerrain(dir);
  console.time('road');
  const { road: r0, grid, info } = layRoad(data, terrain, WALIM_ROSCISZOW, G);
  console.timeEnd('road');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const bytes = encodeRoad(r0); fs.writeFileSync(out, bytes);
  // Everything below is measured on what the game will read
  const r = decodeRoad(bytes.buffer), ix = new RoadIndex(r), n = r.n, f2 = (v) => v.toFixed(2);
  const S = WALIM_ROSCISZOW.start; let s0 = 0; for (let i = 0; i < n; i++) if (Math.hypot(r.xz[i * 2] - S[0], r.xz[i * 2 + 1] - S[1]) < Math.hypot(r.xz[s0 * 2] - S[0], r.xz[s0 * 2 + 1] - S[1])) s0 = i;
  let top = 0; for (let i = 0; i < n; i++) if (r.y[i] > r.y[top]) top = i;
  const asl = (i) => Math.round(r.y[i] + HALL_ZERO);
  console.log(`${out}: ${bytes.length} B, ${n} sections, ${Math.round(r.way[n - 1])} m; stage ${Math.round(r.way[n - 1] - r.way[s0])} m from section ${s0}`);
  console.log(`heights: start ${asl(s0)}, top ${asl(top)} at ${Math.round(r.way[top] - r.way[s0])} m (${Math.round(r.xz[top * 2])}, ${Math.round(r.xz[top * 2 + 1])}), end ${asl(n - 1)} m a.s.l.`);
  const grade = (i, w) => (r.y[Math.min(n - 1, i + w)] - r.y[Math.max(0, i - w)]) / (r.way[Math.min(n - 1, i + w)] - r.way[Math.max(0, i - w)]);
  let g3 = 0, g50 = 0, kink = 0, dev = 0, dv = 0; for (let i = 1; i < n - 1; i++) { g3 = Math.max(g3, Math.abs(grade(i, 1))); g50 = Math.max(g50, Math.abs(grade(i, 8))); kink = Math.max(kink, Math.abs(r.y[i + 1] - 2 * r.y[i] + r.y[i - 1]) / 3); const e = Math.abs(r.y[i] - info.dem[i]); if (e > dev && !(r.flags[i] & F_BRIDGE)) { dev = e; dv = i; } }
  console.log(`grade: max ${f2(g3 * 100)} % (over 50 m: ${f2(g50 * 100)} %), mean up ${f2(((r.y[top] - r.y[s0]) / (r.way[top] - r.way[s0])) * 100)} %, down ${f2(((r.y[top] - r.y[n - 1]) / (r.way[n - 1] - r.way[top])) * 100)} %; grade change per section ${f2(kink * 100)} %; profile vs model ${f2(dev)} m at ${Math.round(r.way[dv])}`);
  const bends = []; for (let i = s0 + 3; i < n - 3; i++) { const R = info.radius[i]; if (Math.abs(R) < 30 && Math.abs(R) <= Math.min(...info.radius.slice(i - 3, i + 4).map(Math.abs))) { let a = i, b = i; while (a > 0 && info.radius[a - 1] * R > 0 && Math.abs(info.radius[a - 1]) < 60) a--; while (b < n - 1 && info.radius[b + 1] * R > 0 && Math.abs(info.radius[b + 1]) < 60) b++; const turn = Math.acos(Math.max(-1, Math.min(1, r.dir[a * 2] * r.dir[b * 2] + r.dir[a * 2 + 1] * r.dir[b * 2 + 1]))) * 57.3; const last = bends.at(-1); if (last && i <= last.b) { if (Math.abs(R) < last.R) last.R = Math.abs(R); } else bends.push({ at: Math.round(r.way[i] - r.way[s0]), R: Math.abs(R), turn, side: R > 0 ? 'right' : 'left', b }); } }
  console.log(`bends under 30 m: ${bends.length}`); for (const b of bends.sort((p, q) => p.R - q.R).slice(0, 14)) console.log(`  ${b.at} m: R ${f2(b.R)}, ${Math.round(b.turn)}° ${b.side}`);
  const len = (m) => { let s = 0; for (let i = 1; i < n; i++) if (r.flags[i] & m) s += r.way[i] - r.way[i - 1]; return Math.round(s); };
  console.log(`setts ${len(F_SETTS)} m, village ${len(F_VILLAGE)} m, ditch L/R ${len(F_DITCH_L)}/${len(F_DITCH_R)} m, rail L/R ${len(F_RAIL_L)}/${len(F_RAIL_R)} m, bridges ${len(F_BRIDGE)} m, bank max ${f2(Math.max(...r.bank.map(Math.abs)) * 100)} %`);
  // Wheels: four tracks, every half metre
  const H = (x, z) => { const h = ix.heightAt(x, z); return Number.isNaN(h) ? grid.at(x, z) : h; };
  let step = 0, pit = 0, lost = 0; for (const d of [-2.6, -1, 1, 2.6]) { let h0, h1, sAt = 0; for (let i = 0; i < n - 1; i++) for (let q = 0; q < 6; q++) { const t = q / 6, x = r.xz[i * 2] - r.dir[i * 2 + 1] * d, z = r.xz[i * 2 + 1] + r.dir[i * 2] * d, x2 = r.xz[i * 2 + 2] - r.dir[i * 2 + 3] * d, z2 = r.xz[i * 2 + 3] + r.dir[i * 2 + 2] * d, px = x + (x2 - x) * t, pz = z + (z2 - z) * t, h = ix.heightAt(px, pz); if (Number.isNaN(h)) { lost++; continue; } if (h0 !== undefined) { step = Math.max(step, Math.abs(h - h0)); if (h1 !== undefined) pit = Math.max(pit, Math.abs(h - 2 * h0 + h1)); } h1 = h0; h0 = h; } }
  console.log(`wheel tracks: largest step ${f2(step * 100)} cm, change of step ${f2(pit * 100)} cm per half metre, points off the strip ${lost}`);
  // Mesh against heights, and the strip's rim against the grid beyond it. Both triangles of every quad, thirds of a triangle
  const da = new Float64Array(SIDE_POINTS), ya = new Float64Array(SIDE_POINTS), db = new Float64Array(SIDE_POINTS), yb = new Float64Array(SIDE_POINTS); let mesh = 0, slope = 0, rim = 0, rimAt = 0, rims = [], poke = 0, pokes = 0, total = 0;
  for (let i = 0; i < n - 1; i++) for (const s of [0, 1]) { sectionSide(r, i, s, da, ya); sectionSide(r, i + 1, s, db, yb); const sg = s ? 1 : -1, V = (q, d, y) => [r.xz[q * 2] - r.dir[q * 2 + 1] * d * sg, y, r.xz[q * 2 + 1] + r.dir[q * 2] * d * sg];
    for (let k = 1; k < SIDE_POINTS; k++) { const [a, b, c, e] = [V(i, da[k - 1], ya[k - 1]), V(i, da[k], ya[k]), V(i + 1, db[k - 1], yb[k - 1]), V(i + 1, db[k], yb[k])]; for (const t of [[a, b, c], [b, e, c]]) { const m = [0, 1, 2].map((q) => (t[0][q] + t[1][q] + t[2][q]) / 3), h = ix.heightAt(m[0], m[2]); if (Number.isNaN(h)) continue; const v = Math.abs(h - m[1]); if (k === 1) mesh = Math.max(mesh, v); else slope = Math.max(slope, v); const g = grid.at(m[0], m[2]) - m[1]; total++; if (g > 0.03 && k < SIDE_POINTS - 1) { pokes++; poke = Math.max(poke, g); } } }
    for (const t of [0, 0.5]) { const [a, b] = [V(i, da[6], ya[6]), V(i + 1, db[6], yb[6])], m = [0, 1, 2].map((q) => a[q] + (b[q] - a[q]) * t), v = Math.abs(grid.at(m[0], m[2]) - m[1]); rims.push(v); if (v > rim) { rim = v; rimAt = i; } } }
  rims.sort((a, b) => a - b);
  console.log(`mesh vs heights: carriageway ${f2(mesh * 100)} cm, beside it ${f2(slope * 100)} cm; rim vs grid: 95 % ${f2(rims[Math.floor(rims.length * 0.95)] * 100)} cm, max ${f2(rim * 100)} cm at ${Math.round(r.way[rimAt])}; grid above strip: ${pokes} of ${total} triangles, max ${f2(poke)} m`);
  let steep = 0, steepN = 0, cnt = 0; for (let i = 0; i < n; i += 2) for (const s of [0, 1]) for (let d = r.edge[i * 2 + s] + 1; d < REACH - 2; d += 2) { const x = r.xz[i * 2] - (s ? 1 : -1) * r.dir[i * 2 + 1] * d, z = r.xz[i * 2 + 1] + (s ? 1 : -1) * r.dir[i * 2] * d; if (ix.locate(x, z).i >= 0 || ix.locate(x + 1, z).i >= 0) continue; const g = Math.abs(grid.at(x + 1, z) - grid.at(x, z)); cnt++; if (g > 1) steepN++; steep = Math.max(steep, g); }
  console.log(`hillside near the road: steepest ${f2(steep)} m per metre, steeper than 45° ${f2((steepN / cnt) * 100)} %`);
}
