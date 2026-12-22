/**
 * Lifts the S67 over Wrocław: takes its line (s67-line.json, from s67-survey.mjs) and finds heights that clear
 * every street, track, bridge and river below, then writes them for the game as src/utils/s67Route.ts.
 */
import fs from 'node:fs';
import { L_BRIDGE, LINE } from '../../src/city/tileFormat.ts';
import { isKept, POZNAN_ORIGIN } from '../../src/city/bounds.ts';

const STEP = 10, HALF = 15, SLAB = 1.3;
/** Half of the bridge at sample i: it starts as an ordinary street (see s67Section) and widens over 110 m */
const half = (i) => { const t = Math.max(0, Math.min(1, (i * STEP - 55) / 110)); return 6 + 9 * t * t * (3 - 2 * t); };
/** Steeper at the start: the first street to clear is only 150 m away */
const slope = (i) => (i < 40 ? 0.06 : 0.035);
/** Samples that stay on the ground at the start, until the street to the city has forked off */
const START = 4;
const span = (i) => Math.max(0, Math.min(6, (i - START) >> 2));
const clearance = (kind) => SLAB + (kind === LINE.rail ? 5.8 : kind >= LINE.service || kind === LINE.tram ? 4.8 : 3);

export function layS67(file, out, ways, relief, isWater) {
  const line = JSON.parse(fs.readFileSync(file, 'utf8')), P = [];
  for (let i = 1, left = 0; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], l = Math.hypot(bx - ax, bz - az);
    for (; left < l; left += STEP) P.push([ax + ((bx - ax) * left) / l, az + ((bz - az) * left) / l]);
    left -= l;
  }
  P.push(line.at(-1));
  const n = P.length, C = 40, cells = new Map(), ck = (i, j) => i * 100003 + j;
  P.forEach(([x, z], i) => { const k = ck(Math.floor(x / C), Math.floor(z / C)); (cells.get(k) ?? cells.set(k, []).get(k)).push(i); });
  /** Nearest sample of the road and the distance to it */
  const near = (x, z) => {
    let best = null; const i = Math.floor(x / C), j = Math.floor(z / C);
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const m of cells.get(ck(i + p, j + q)) ?? []) { const d = Math.hypot(P[m][0] - x, P[m][1] - z); if (!best || d < best[1]) best = [m, d]; }
    return best;
  };
  const dir = (i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const ground = new Float64Array(n), need = new Float64Array(n), wet = new Uint8Array(n), street = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const [tx, tz] = dir(i);
    let [top, low] = [-Infinity, Infinity];
    for (let d = -half(i); d <= half(i); d += half(i) / 3) {
      const x = P[i][0] - tz * d, z = P[i][1] + tx * d, g = relief.at(x, z);
      top = Math.max(top, g); low = Math.min(low, g);
      if (isWater(x, z)) { wet[i] = 1; top = Math.max(top, g + 4 + SLAB); }
    }
    ground[i] = low; need[i] = top + 0.12;
  }
  const level = P.map(([x], i) => i < START || x < POZNAN_ORIGIN.x + 330);
  let crossed = 0;
  for (const w of ways) {
    if (w.kind === LINE.stream) continue;
    let last = -100;
    for (let i = 0; i + 3 < w.pts.length; i += 2) {
      const [ax, az, bx, bz] = w.pts.slice(i, i + 4), k = Math.ceil(Math.hypot(bx - ax, bz - az) / 4) || 1;
      for (let q = 0; q <= k; q++) {
        const t = q / k, x = ax + (bx - ax) * t, z = az + (bz - az) * t, m = near(x, z);
        if (!m || m[1] > half(m[0]) + w.width / 2 || level[m[0]] || isKept(x, z)) continue;
        if (m[0] < 10 || (m[0] < 25 && w.kind < LINE.service)) continue; // the street it leaves, footpaths by the ramp
        const h = Math.max(relief.at(x, z), w.y ? w.y[i / 2] + (w.y[i / 2 + 1] - w.y[i / 2]) * t : -Infinity);
        need[m[0]] = Math.max(need[m[0]], h + clearance(w.kind) - (m[0] < 25 ? 1.4 : 0)); street[m[0]] = 1;
        if (w.kind >= LINE.service && Math.abs(m[0] - last) > 6) { crossed++; last = m[0]; }
      }
    }
  }
  for (let i = 0; i < n; i++) if (level[i]) need[i] = 0;
  // Limited slopes, then a running maximum and mean of the same width: smooth, and never below what is needed
  let h = Float64Array.from(need);
  for (let i = 1; i < n; i++) h[i] = Math.max(h[i], h[i - 1] - slope(i) * STEP);
  for (let i = n - 2; i >= 0; i--) h[i] = Math.max(h[i], h[i + 1] - slope(i) * STEP);
  const win = (f) => Float64Array.from({ length: n }, (_, i) => f(h.slice(Math.max(0, i - span(i)), Math.min(n, i + span(i) + 1))));
  h = win((q) => Math.max(...q)); h = win((q) => q.reduce((a, b) => a + b, 0) / q.length); h = win((q) => q.reduce((a, b) => a + b, 0) / q.length);
  // Both ends meet level ground
  for (const [from, by] of [[0, 1], [n - 1, -1]]) for (let i = from; i >= 0 && i < n && level[i]; i += by) h[i] = 0;
  let short = 0; // how much of the clearance is lost at worst
  for (let i = 0; i < n; i++) short = Math.max(short, need[i] - h[i]);
  const pillars = [];
  for (let i = 4; i < n; i += 4) { const m = [0, 1, -1, 2].map((k) => i + k).find((k) => k < n && !street[k]); if (m !== undefined && h[m] - ground[m] > 3.4) pillars.push(m * STEP, +ground[m].toFixed(1)); }
  let steep = 0, high = 0;
  for (let i = 1; i < n; i++) { steep = Math.max(steep, Math.abs(h[i] - h[i - 1]) / STEP); high = Math.max(high, h[i] - ground[i]); }
  const rows = [];
  for (let i = 0; i < n; i += 2) rows.push([P[i][0].toFixed(1), P[i][1].toFixed(1), h[i].toFixed(2), ground[i].toFixed(1)].map(Number).join(', '));
  if ((n - 1) % 2) rows.push([...P[n - 1].map((v) => +v.toFixed(1)), 0, 0].join(', '));
  const wrap = (a, k) => a.reduce((s, v, i) => s + (i % k ? ' ' : '\n  ') + v + ',', '') + '\n';
  fs.writeFileSync(out, `/**
 * The S67: x, z, height of the road, height of the ground below it (m; heights from the yard of the hall).
 * Generated by scripts/city/build-tiles.mjs, do not edit. Data © OpenStreetMap contributors, terrain: GUGiK.
 */
export const S67_ROUTE: readonly number[] = [${wrap(rows, 4)}];

/** Pillars: way from the start of the road, height of the ground there */
export const S67_PILLARS: readonly number[] = [${wrap(pillars, 16)}];
`);
  console.log('S67', { km: ((n - 1) * STEP) / 1000, crossedStreets: crossed, clearanceLost: +short.toFixed(2), maxSlope: +steep.toFixed(3), highest: +high.toFixed(1), startAt: [...h.slice(0, 30)].filter((_, i) => i % 2 === 0).map((v) => +v.toFixed(1)).join(' '), pillars: pillars.length / 2 });
  /** Height of the road above (x, z), or NaN. `pad`: metres beyond its edge */
  const above = (x, z, pad = 0) => { const m = near(x, z); return m && m[1] < HALF + pad ? h[m[0]] : NaN; };
  return { above, points: P };
}
