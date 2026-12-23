/**
 * Height model + OpenStreetMap -> the mountains in the distance (src/city/farTerrain.ts).
 *
 *   node scripts/city/far-terrain.mjs region.v8 nmt-folder public/city/sowie/far.bin
 *
 * nmt-folder: squares of 5 x 5 km sampled every 50 m (the address in heights.mjs with SCALEFACTOR=0.02; of larger
 * ones the server leaves parts blank).
 * Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { COVER, decodeFar, encodeFar, farMesh } from '../../src/city/farTerrain.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { loadRegionTerrain } from './region-heights.mjs';

/** Region Góry Sowie: about 10 km around the stage */
const BOX = { x0: 28500, z0: 26500, x1: 48000, z1: 50500 }, STEP = 125;
const [, , input, dir, out] = process.argv;
const { ways, rels } = v8.deserialize(fs.readFileSync(input)), terrain = loadRegionTerrain(dir);
const nx = (BOX.x1 - BOX.x0) / STEP + 1, nz = (BOX.z1 - BOX.z0) / STEP + 1;
const heights = new Float32Array(nx * nz), cover = new Uint8Array(nx * nz);
let missing = 0;
for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
  // The mean around the node, leaning to the highest: ridges keep their outline
  let s = 0, top = -Infinity, k = 0;
  for (const p of [-40, 0, 40]) for (const q of [-40, 0, 40]) { const h = terrain.height(BOX.x0 + i * STEP + p, BOX.z0 + j * STEP + q); if (Number.isNaN(h)) continue; s += h; k++; top = Math.max(top, h); }
  if (!k) missing++;
  heights[i * nz + j] = k ? (s / k) * 0.6 + top * 0.4 : NaN;
}
if (missing) {
  const at = []; for (let i = 0; i < heights.length; i++) if (Number.isNaN(heights[i])) at.push([BOX.x0 + Math.floor(i / nz) * STEP, BOX.z0 + (i % nz) * STEP]);
  const span = (k) => `${Math.min(...at.map((p) => p[k]))}..${Math.max(...at.map((p) => p[k]))}`;
  // Across the border there is no Polish model: allowed only when asked for, continued from the nearest known node
  console.log(`${missing} of ${nx * nz} nodes without height data, x ${span(0)}, z ${span(1)}`);
  if (!process.argv.includes('--abroad')) process.exit(1);
  for (let left = missing; left;) { const add = []; for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { if (!Number.isNaN(heights[i * nz + j])) continue; let s = 0, k = 0; for (let p = Math.max(0, i - 1); p <= Math.min(nx - 1, i + 1); p++) for (let q = Math.max(0, j - 1); q <= Math.min(nz - 1, j + 1); q++) { const h = heights[p * nz + q]; if (!Number.isNaN(h)) { s += h; k++; } } if (k) add.push([i * nz + j, s / k]); } for (const [o, h] of add) heights[o] = h; left -= add.length; }
}

const kind = (t) => t.natural === 'water' || t.water ? COVER.water : t.landuse === 'forest' || t.natural === 'wood' ? COVER.forest : /^(residential|industrial|commercial|retail)$/.test(t.landuse) ? COVER.town : /^(meadow|grass)$/.test(t.landuse) || /^(grassland|scrub|heath)$/.test(t.natural) ? COVER.meadow : /^(farmland|orchard)$/.test(t.landuse) ? COVER.field : -1;
const byId = new Map(ways.map((w) => [w.id, w])), grid = (ll) => { const p = []; for (let i = 0; i < ll.length; i += 2) { const q = lonLatToHall(ll[i], ll[i + 1]); p.push((q[0] - BOX.x0) / STEP, (q[1] - BOX.z0) / STEP); } return p; };
/** Even-odd over all edges, so it does not matter in which order the pieces of a ring come */
function fill(lines, value) {
  const cross = new Map();
  for (const p of lines) for (let k = 0; k + 3 < p.length; k += 2) { const [ax, az, bx, bz] = [p[k], p[k + 1], p[k + 2], p[k + 3]]; for (let i = Math.max(0, Math.ceil(Math.min(ax, bx))); i < Math.max(ax, bx) && i < nx; i++) { const l = cross.get(i) ?? []; l.push(az + ((bz - az) * (i - ax)) / (bx - ax)); cross.set(i, l); } }
  for (const [i, c] of cross) { c.sort((a, b) => a - b); if (c.length % 2) continue; for (let k = 0; k < c.length; k += 2) for (let j = Math.max(0, Math.ceil(c[k])); j <= c[k + 1] && j < nz; j++) cover[i * nz + j] = value; }
}
// Woods last: they decide what a mountain looks like
const jobs = [];
for (const w of ways) if (w.closed && kind(w.tags) >= 0) jobs.push([kind(w.tags), () => [grid(w.ll)]]);
for (const r of rels) if (r.tags.type === 'multipolygon' && kind(r.tags) >= 0) jobs.push([kind(r.tags), () => r.members.map((m) => byId.get(m[0])).filter(Boolean).map((w) => grid(w.ll))]);
const ORDER = [COVER.field, COVER.meadow, COVER.town, COVER.forest, COVER.water];
for (const [k, lines] of jobs.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))) fill(lines(), k);

const data = encodeFar({ ...BOX, step: STEP, nx, nz, heights, cover });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, data);
const t = decodeFar(data.buffer), m = farMesh(t), share = Object.entries(COVER).map(([n, v]) => `${n} ${Math.round((t.cover.filter((c) => c === v).length / t.cover.length) * 100)} %`);
let top = 0; for (let i = 0; i < t.heights.length; i++) if (t.heights[i] > t.heights[top]) top = i;
console.log(`${out}: ${data.length} B, ${nx} x ${nz} nodes, ${m.index.length / 3} triangles; ${share.join(', ')}; small gaps filled: ${terrain.holes} cells`);
console.log(`top ${Math.round(t.heights[top] + 129.09)} m a.s.l. at (${t.x0 + Math.floor(top / nz) * STEP}, ${t.z0 + (top % nz) * STEP})`);
