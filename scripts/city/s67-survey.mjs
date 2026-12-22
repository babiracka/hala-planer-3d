/**
 * Lays the S67 out over Wrocław: finds the line that meets the fewest buildings between ul. Reja and the circuit.
 *
 *   node scripts/city/s67-survey.mjs wroclaw.v8        writes scripts/city/s67-line.json (used by build-tiles.mjs)
 *
 * From the end of Reja the road goes straight on westwards, bends to the north and from there always moves on
 * northwards (s67.ts looks samples up by X), turning gently (R >= 1000 m). A line costs its length plus the
 * buildings in its way. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import v8 from 'node:v8';
import { POZNAN_ORIGIN } from '../../src/city/bounds.ts';
import { lonLatToHall } from '../../src/city/geo.ts';

/** Boxes round all buildings, kept beside the input: [x0, z0, x1, z1, floors] */
const cache = `${process.argv[2]}.boxes.json`;
if (!fs.existsSync(cache)) {
  const boxes = [];
  for (const w of v8.deserialize(fs.readFileSync(process.argv[2])).ways) {
    if (!w.closed || !w.tags.building || w.tags.building === 'no') continue;
    let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < w.ll.length; i += 2) { const [x, z] = lonLatToHall(w.ll[i], w.ll[i + 1]); a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, z); d = Math.max(d, z); }
    boxes.push([a, b, c, d, Number(w.tags['building:levels']) || 0].map((v) => +v.toFixed(1)));
  }
  fs.writeFileSync(cache, JSON.stringify({ b: boxes }));
}
const boxes = JSON.parse(fs.readFileSync(cache, 'utf8')).b;

const HOME = [33.9, 268], HALF = 22;
const END_X = POZNAN_ORIGIN.x - 104 - 520, END_Z = POZNAN_ORIGIN.z + 950, STRAIGHT = 1100; // straight at the exit
const STEP = 100, CELL = 10, Z0 = -5000, NZ = 1500, S = 7, K = 2 * S + 1, X0 = -500, N = Math.ceil((X0 - END_X) / STEP);
const price = ([a, b, c, d, floors]) => { const size = (c - a) * (d - b); return size < 40 ? 25 : 120 + size * 0.25 * Math.min(4, floors || 2); };

const cost = new Float32Array(N * 2 * NZ);
for (const q of boxes) {
  const i0 = Math.max(0, Math.floor((X0 - q[2]) / 50)), i1 = Math.min(N * 2 - 1, Math.floor((X0 - q[0]) / 50));
  const j0 = Math.max(0, Math.floor((q[1] - HALF - Z0) / CELL)), j1 = Math.min(NZ - 1, Math.floor((q[3] + HALF - Z0) / CELL));
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) cost[i * NZ + j] += price(q) / (i1 - i0 + 1);
}
// First part: straight on, a quarter circle, straight north to X0
const local = boxes.filter((q) => q[2] > X0 - 50 && q[0] < 100 && q[3] > 250 && q[1] < 3200);
const start = (bend, r) => {
  const p = [HOME];
  for (let i = 0; i <= 40; i++) { const a = (i / 40) * (Math.PI / 2); p.push([HOME[0] - r + Math.cos(a) * r, bend + Math.sin(a) * r]); }
  p.push([X0, bend + r]);
  return p;
};
const along = (p, step) => { const out = []; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.max(1, Math.round(l / step)); for (let k = 0; k < n; k++) out.push([p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * k) / n, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * k) / n]); } return out; };
let best = new Float32Array(NZ * K).fill(Infinity);
const first = new Map();
for (let bend = 330; bend <= 2200; bend += 10) for (const r of [320, 380, 450, 520]) {
  const p = start(bend, r), hit = new Set(), pts = along(p, 15);
  for (const [x, z] of pts) for (const q of local) if (x > q[0] - HALF && x < q[2] + HALF && z > q[1] - HALF && z < q[3] + HALF) hit.add(q);
  const c = pts.length * 15 + [...hit].reduce((s, q) => s + price(q), 0), j = Math.round((bend + r - Z0) / CELL);
  if (c < best[j * K + S]) { best[j * K + S] = c; first.set(j, [bend, r, hit.size]); }
}
const from = new Int8Array((N + 1) * NZ * K);
for (let n = 0; n < N; n++) {
  const next = new Float32Array(NZ * K).fill(Infinity), last = n >= N - STRAIGHT / STEP;
  for (let j = 0; j < NZ; j++) for (let s = 0; s < K; s++) {
    const v = best[j * K + s];
    if (v === Infinity) continue;
    for (const t of last ? [s] : [s, s - 1, s + 1]) {
      const to = j + t - S;
      if (t < 0 || t >= K || to < 0 || to >= NZ || (last && t !== S)) continue;
      const mid = (j + to) >> 1;
      const c = v + STEP * Math.hypot(1, (t - S) / 10) + cost[n * 2 * NZ + ((j + mid) >> 1)] + cost[(n * 2 + 1) * NZ + ((mid + to) >> 1)] + (t !== s ? 3 : 0);
      if (c < next[to * K + t]) { next[to * K + t] = c; from[(n + 1) * NZ * K + to * K + t] = s - t; }
    }
  }
  best = next;
}
let j = Math.round((END_Z - Z0) / CELL), s = S;
const line = [], total = best[j * K + S];
for (let n = N; n >= 0; n--) { line.unshift([X0 - n * STEP, Z0 + j * CELL]); if (!n) break; const f = from[n * NZ * K + j * K + s]; j -= s - S; s += f; }
const [bend, r, near] = first.get(j);
// The 10 m grid leaves small kinks: average them out, but keep both ends
const z = line.map((p) => p[1]);
for (let k = 0; k < 6; k++) for (let i = 1, o = z.slice(); i < z.length - 1; i++) z[i] = (o[i - 1] + 2 * o[i] + o[i + 1]) / 4;
const flat = line.length - 1 - STRAIGHT / STEP + 2;
const knots = line.map((p, i) => [p[0], i >= flat || i < 1 ? p[1] : z[i]]);
const curve = [];
for (let i = 0; i + 1 < knots.length; i++) for (let k = 0; k < 5; k++) { // Catmull-Rom
  const [a, b, c, d] = [knots[Math.max(0, i - 1)][1], knots[i][1], knots[i + 1][1], knots[Math.min(knots.length - 1, i + 2)][1]], t = k / 5;
  curve.push([knots[i][0] - STEP * t, 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)]);
}
while (curve.at(-1)[0] <= END_X) curve.pop(); // the curve overshoots the end: do not double back to it
curve.push([END_X, END_Z]);
const all = [...start(bend, r).slice(0, -1), ...curve].filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1).map((p) => p.map((v) => +v.toFixed(1)));
fs.writeFileSync(new URL('./s67-line.json', import.meta.url), `[\n${all.map((p) => JSON.stringify(p)).join(',\n')}\n]\n`);
const len = all.reduce((q, p, i) => (i ? q + Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) : 0), 0);
console.log({ km: +(len / 1000).toFixed(2), bend, r, buildingsAtTheStart: near, price: Math.round(total - len), z: line.filter((_, i) => i % 20 === 0).map((p) => p[1]).join(' ') });
