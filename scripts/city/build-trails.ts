/**
 * Off-road trails: src/offroad/trails.json, laid over the finished tiles between the places listed below. Run again
 * after a change of the tiles of these areas; old links and records know a trail by its id:
 *   npx esbuild scripts/city/build-trails.ts --bundle --platform=node --format=esm --define:import.meta.env='{}' --outfile=/tmp/build-trails.mjs && node /tmp/build-trails.mjs
 *
 * The way is the cheapest one over a grid of 4 m: round houses, deep water and steep slopes, straight across streets,
 * winding where the ground does not care. Mud lies in its hollows, earth waves on its level straights.
 * With ids of trails after the command only those are laid again.
 */
import fs from 'node:fs';
import { decodeDitches } from '../../src/city/ditches.ts';
import { decodeRoad, RoadIndex } from '../../src/city/mountainRoad.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { decodeTile, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { buildTile, R_BUILDING, R_DECK, R_FORD, R_GRASS, R_STREAM, R_SURFACE, R_WATER, terrainAt } from '../../src/city/tileMesh.ts';

interface Plan { id: string; name: string; place: string; dir: string; laps: number; via: number[][] }
const PLANS: Plan[] = [
  { id: 'hala', name: 'Pętla za halą', place: 'Pola za halą', dir: '', laps: 2, via: [[600, -80], [680, -800], [960, -880], [1240, -680], [1360, -200], [1120, 150], [860, 130]] },
  { id: 'przelaj', name: 'Wielki przełaj', place: 'Pola za halą', dir: '', laps: 1, via: [[-320, -200], [-400, -1080], [-280, -1760], [340, -1700], [760, -1640], [1160, -1780], [1360, -1080], [760, -1120]] },
  { id: 'brody', name: 'Brody', place: 'Dolina rzeki za miastem', dir: '', laps: 2, via: [[240, 5440], [680, 5200], [1000, 5160], [1160, 5440], [940, 5590], [880, 5760], [680, 5920], [440, 5860], [200, 5600]] },
  { id: 'zwirownia', name: 'Żwirownia', place: 'Przy drodze na Góry Sowie', dir: 'trasa-sowie/', laps: 3, via: [[11640, 11480], [11540, 11200], [11580, 11030], [11760, 11050], [11900, 11150], [12000, 11280], [11780, 11420], [11740, 11490]] },
  { id: 'zjazd', name: 'Leśny zjazd', place: 'Góry Sowie', dir: 'sowie/', laps: 1, via: [[43204, 36272], [42600, 35600], [42540, 34800], [41700, 34750], [41000, 34700], [40600, 34640]] },
  { id: 'wspinaczka', name: 'Wspinaczka', place: 'Góry Sowie', dir: 'sowie/', laps: 1, via: [[37820, 38712], [37616, 39208], [38236, 40288], [38560, 40240]] },
];

const CELL = 4;
const STEP = 5;
/** Half of the trail, and what has to be free beside it (m) */
const HALF = 3;
/** Points before the start line and behind the finish */
const RUN = 5;
const ROOM = 1.5;
const PUBLIC = process.env.PUBLIC_DIR ?? 'public/';
const buffer = (file: string): ArrayBuffer => { const b = fs.readFileSync(PUBLIC + file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const ditches = decodeDitches(buffer('ditches-city.bin'));
const posts = new Map<string, Float64Array[]>();
for (const f of ['lamps-city.bin', 'signs-city.bin', 'furniture-city.bin']) for (const [k, l] of decodeLamps(buffer(f))) posts.set(k, [...(posts.get(k) ?? []), l]);

interface Tile { raster: Uint8Array; heights: Float32Array; ditch: Set<number> }
/** Ground of one plan, its tiles built as they are asked for */
function ground(dir: string) {
  const tiles = new Map<string, Tile | null>();
  const strip = dir === 'sowie/' ? new RoadIndex(decodeRoad(buffer('city/sowie/road.bin'))) : null;
  const tileAt = (x: number, z: number) => {
    const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
    const key = `${ix}_${iz}`;
    if (!tiles.has(key)) {
      const file = `city/${dir}${key}.bin`;
      if (!fs.existsSync(PUBLIC + file)) tiles.set(key, null);
      else {
        const t = buildTile(decodeTile(buffer(file)), ditches.get(key), ix, iz);
        const ditch = new Set<number>();
        const d = t.ditches;
        for (let i = 0; i < d.length; i += 10) {
          const n = Math.ceil(Math.hypot(d[i + 2] - d[i], d[i + 3] - d[i + 1]));
          for (let k = 0; k <= n; k++) for (const o of [-1, 0, 1]) ditch.add(Math.floor(d[i + 1] + ((d[i + 3] - d[i + 1]) * k) / (n || 1) + 250 + o) * 500 + Math.floor(d[i] + ((d[i + 2] - d[i]) * k) / (n || 1) + 250 + o));
        }
        tiles.set(key, { raster: t.raster, heights: t.heights, ditch });
      }
    }
    return [tiles.get(key) ?? null, x - ix * TILE_SIZE, z - iz * TILE_SIZE] as const;
  };
  const codeAt = (x: number, z: number): number => {
    const [t, u, v] = tileAt(x, z);
    if (!t) return -1;
    if (strip) { const { i } = strip.locate(x, z); if (i >= 0) return 2; }
    return t.raster[Math.floor(v) * TILE_SIZE + Math.floor(u)];
  };
  const heightAt = (x: number, z: number): number => { const [t, u, v] = tileAt(x, z); return t ? terrainAt(t.heights, u - TILE_SIZE / 2, v - TILE_SIZE / 2) : 0; };
  const ditchAt = (x: number, z: number): boolean => { const [t, u, v] = tileAt(x, z); return !!t && t.ditch.has(Math.floor(v) * 500 + Math.floor(u)); };
  return { codeAt, heightAt, ditchAt };
}
type Ground = ReturnType<typeof ground>;

const WILD = new Set([R_GRASS, 11, 12, 13, 4, 8]);
const noise = (x: number, z: number): number => {
  const at = (i: number, j: number) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const [u, v] = [x / 70, z / 70];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [a, b] = [s(u - i), s(v - j)];
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
};

function costs(g: Ground) {
  const known = new Map<number, number>();
  return (i: number, j: number): number => {
    const key = i * 65536 + j;
    let c = known.get(key);
    if (c !== undefined) return c;
    const [x, z] = [i * CELL, j * CELL];
    c = 1 + 5 * noise(x, z) ** 2;
    for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [3.5, 3.5], [-3.5, 3.5], [3.5, -3.5], [-3.5, -3.5]]) {
      const r = g.codeAt(x + dx, z + dz);
      const s = r & R_SURFACE;
      if (r < 0 || r & (R_BUILDING | R_DECK) || s === R_WATER) { c = Infinity; break; }
      if (!WILD.has(s)) c += s === R_STREAM || s === R_FORD ? 1.5 : 6;
      if (g.ditchAt(x + dx, z + dz)) c += 2;
    }
    // Sheds are small: a closer look for them
    for (let dx = -7; dx <= 7 && c < Infinity; dx += 2) for (let dz = -7; dz <= 7; dz += 2) { const r = g.codeAt(x + dx, z + dz); if (r < 0 || r & (R_BUILDING | R_DECK)) { c = Infinity; break; } }
    for (const l of posts.get(`${Math.floor(x / TILE_SIZE)}_${Math.floor(z / TILE_SIZE)}`) ?? []) for (let k = 0; k < l.length; k += LAMP_N) if (Math.hypot(l[k] - x, l[k + 1] - z) < 6) c = Infinity;
    known.set(key, c);
    return c;
  };
}

const MOVES = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2]];
function findWay(g: Ground, cost: (i: number, j: number) => number, from: number[], to: number[]): number[][] {
  const snap = ([x, z]: number[]) => {
    let best = [0, 0, Infinity];
    for (let a = -10; a <= 10; a++) for (let b = -10; b <= 10; b++) {
      const [i, j] = [Math.round(x / CELL) + a, Math.round(z / CELL) + b];
      const c = cost(i, j) + Math.hypot(a, b) * 0.3;
      if (c < best[2]) best = [i, j, c];
    }
    if (best[2] === Infinity) throw new Error(`nowhere to stand at ${x}, ${z}`);
    return best;
  };
  const [a, b] = [snap(from), snap(to)];
  const id = (i: number, j: number) => i * 65536 + j;
  const dist = new Map<number, number>([[id(a[0], a[1]), 0]]);
  const prev = new Map<number, number>();
  const heap: Array<[number, number, number]> = [[0, a[0], a[1]]];
  const less = (p: number, q: number) => heap[p][0] < heap[q][0];
  const swap = (p: number, q: number) => { [heap[p], heap[q]] = [heap[q], heap[p]]; };
  while (heap.length) {
    const [, i, j] = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ;) { let m = k * 2 + 1; if (m >= heap.length) break; if (m + 1 < heap.length && less(m + 1, m)) m++; if (!less(m, k)) break; swap(m, k); k = m; }
    }
    if (i === b[0] && j === b[1]) break;
    const d = dist.get(id(i, j))!;
    const h = g.heightAt(i * CELL, j * CELL);
    for (const [di, dj] of MOVES) {
      const c = cost(i + di, j + dj);
      if (c === Infinity) continue;
      const len = Math.hypot(di, dj) * CELL;
      const [x, z] = [(i + di) * CELL, (j + dj) * CELL];
      const along = Math.abs(g.heightAt(x, z) - h) / len;
      const across = Math.abs(g.heightAt(x - (dj * CELL) / 2, z + (di * CELL) / 2) - g.heightAt(x + (dj * CELL) / 2, z - (di * CELL) / 2)) / len;
      if (along > 0.24) continue;
      const n = d + len * (c + 90 * Math.max(0, along - 0.1) + 40 * Math.max(0, across - 0.08));
      const k = id(i + di, j + dj);
      if (n >= (dist.get(k) ?? Infinity)) continue;
      dist.set(k, n);
      prev.set(k, id(i, j));
      heap.push([n + Math.hypot(i + di - b[0], j + dj - b[1]) * CELL, i + di, j + dj]);
      for (let q = heap.length - 1; q > 0;) { const p = (q - 1) >> 1; if (!less(q, p)) break; swap(q, p); q = p; }
    }
  }
  const out: number[][] = [];
  for (let k: number | undefined = id(b[0], b[1]); k !== undefined; k = prev.get(k)) {
    const i = Math.round(k / 65536);
    out.push([i * CELL, (k - i * 65536) * CELL]);
  }
  if (out.length < 2) throw new Error(`no way from ${from} to ${to}`);
  return out.reverse();
}

/** Points every `step` metres */
function resample(p: number[][], step: number, loop: boolean): number[][] {
  const line = loop ? [...p, p[0]] : p;
  const length = line.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - line[i][0], q[1] - line[i][1]), 0);
  const n = Math.round(length / step);
  const out: number[][] = [];
  let [k, done] = [1, 0];
  for (let i = 0; i < (loop ? n : n + 1); i++) {
    const at = (length * i) / n;
    let l = Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
    while (done + l < at - 1e-6 && k < line.length - 1) { done += l; k++; l = Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]); }
    const t = l ? Math.min(1, (at - done) / l) : 0;
    out.push([line[k - 1][0] + (line[k][0] - line[k - 1][0]) * t, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * t]);
  }
  return out;
}

/** `fits`: may a point move there, seen from the one before it */
function smooth(p: number[][], rounds: number, loop: boolean, fits: (to: number[], from: number[]) => boolean): number[][] {
  const n = p.length;
  for (let r = 0; r < rounds; r++) p = p.map((q, i) => {
    if (!loop && (i === 0 || i === n - 1)) return q;
    const [a, b] = [p[(i + n - 1) % n], p[(i + 1) % n]];
    const to = [(a[0] + 2 * q[0] + b[0]) / 4, (a[1] + 2 * q[1] + b[1]) / 4];
    return fits(to, a) && fits(to, b) ? to : q;
  });
  return p;
}

/** Indexes of the points a line can do with (Douglas–Peucker) */
function keep(p: number[][], off: number): number[] {
  const out = new Set([0, p.length - 1]);
  const split = (a: number, b: number) => {
    let [far, at] = [off, -1];
    const [dx, dz] = [p[b][0] - p[a][0], p[b][1] - p[a][1]];
    const l2 = dx * dx + dz * dz;
    for (let i = a + 1; i < b; i++) {
      const t = l2 ? Math.max(0, Math.min(1, ((p[i][0] - p[a][0]) * dx + (p[i][1] - p[a][1]) * dz) / l2)) : 0;
      const d = Math.hypot(p[i][0] - p[a][0] - t * dx, p[i][1] - p[a][1] - t * dz);
      if (d > far) [far, at] = [d, i];
    }
    if (at >= 0) { out.add(at); split(a, at); split(at, b); }
  };
  split(0, p.length - 1);
  return [...out].sort((a, b) => a - b);
}

/** Gates stand where cutting a corner would pay: at most 32, never closer than 45 m */
function gatesOf(p: number[][], loop: boolean): number[] {
  const line = loop ? [...p, p[0]] : p;
  for (let off = 8; ; off *= 1.15) {
    const all = keep(line, off);
    const last = line.length - 1;
    const out = [0];
    for (const i of all.slice(1, -1)) {
      // And some on the long straights between them
      const a = out[out.length - 1];
      const parts = Math.ceil(((i - a) * STEP) / 320);
      for (let k = 1; k < parts; k++) out.push(Math.round(a + ((i - a) * k) / parts));
      if (out.every((q) => Math.hypot(line[q][0] - line[i][0], line[q][1] - line[i][1]) > 45 || i - q > 30) && Math.hypot(line[i][0] - line[out[out.length - 1]][0], line[i][1] - line[out[out.length - 1]][1]) > 45 && (last - i) * STEP > 60) out.push(i);
    }
    if (!loop) out.push(last);
    if (out.length <= 32) return out;
  }
}

const round = (v: number) => Math.round(v * 10) / 10;
const OUT = 'src/offroad/trails.json';
const only = process.argv.slice(2);
const old: Array<{ id: string }> = only.length ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
const trails = PLANS.map(({ dir, via, laps, ...plan }) => {
  const kept = only.length && !only.includes(plan.id) && old.find((t) => t.id === plan.id);
  if (kept) return kept;
  const g = ground(dir);
  const cost = costs(g);
  const loop = laps > 1;
  const stops = loop ? [...via, via[0]] : via;
  const raw = stops.slice(1).flatMap((to, i) => findWay(g, cost, stops[i], to).slice(i || loop ? 1 : 0));
  const line = resample(smooth(resample(raw, STEP, loop), 14, loop, (q, a) =>
    cost(Math.round(q[0] / CELL), Math.round(q[1] / CELL)) < Infinity && Math.abs(g.heightAt(q[0], q[1]) - g.heightAt(a[0], a[1])) < 0.22 * Math.hypot(q[0] - a[0], q[1] - a[1]) + 0.1), STEP, loop);
  const n = line.length;
  const at = (i: number) => line[loop ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
  const h = line.map(([x, z]) => g.heightAt(x, z));
  const hAt = (i: number) => h[loop ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
  const wild = line.map(([x, z]) => WILD.has(g.codeAt(x, z) & R_SURFACE));
  const turn = line.map((_, i) => { const [a, b, c] = [at(i - 3), at(i), at(i + 3)]; const t = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]); return Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); });
  const quiet = (i: number, r: number) => { for (let k = i - r; k <= i + r; k++) if (k < 8 || k >= n - 8 || !wild[k]) return false; return true; };
  // Mud gathers in the hollows, about every 350 m
  const mud: number[][] = [];
  const low = line.map((_, i) => i).sort((a, b) => (hAt(a) - (hAt(a - 10) + hAt(a + 10)) / 2) - (hAt(b) - (hAt(b - 10) + hAt(b + 10)) / 2));
  for (const i of low) {
    if (mud.length >= (n * STEP) / 350) break;
    const half = 2 + (i % 3);
    // Never on a climb: nobody would get out of it
    if (quiet(i, half + 2) && Math.abs(hAt(i + 6) - hAt(i - 6)) < 12 * STEP * 0.07 && mud.every(([a, b]) => i < a - 30 || i > b + 30)) mud.push([i - half, i + half]);
  }
  // Waves of earth where one goes straight on the level, about every 450 m
  const waves: number[] = [];
  const level = line.map((_, i) => i).filter((i) => quiet(i, 8) && Math.abs(hAt(i + 4) - hAt(i - 4)) < 2.4).sort((a, b) => turn[a] - turn[b]);
  for (const i of level) {
    if (waves.length >= (n * STEP) / 450 || turn[i] > 0.25) break;
    if (waves.every((q) => Math.abs(q - i) > 30) && mud.every(([a, b]) => i < a - 14 || i > b + 14)) waves.push(i);
  }
  // --- report
  const bad = { off: 0, house: 0, deep: 0, post: 0 };
  let [street, ford, steep] = [0, 0, 0];
  line.forEach((_, i) => {
    const [p, q] = [at(i), at(i + 1)];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    steep = Math.max(steep, Math.abs(hAt(i + 2) - hAt(i - 2)) / (4 * STEP));
    for (let o = -HALF - ROOM; o <= HALF + ROOM; o += 1) for (let k = 0; k < STEP; k++) {
      const [x, z] = [p[0] + nx * o + ((q[0] - p[0]) * k) / STEP, p[1] + nz * o + ((q[1] - p[1]) * k) / STEP];
      const r = g.codeAt(x, z);
      if (r < 0) bad.off++; else if (r & (R_BUILDING | R_DECK)) { if (!bad.house++) console.log('  blocked at', x.toFixed(0), z.toFixed(0), r); } else if ((r & R_SURFACE) === R_WATER) bad.deep++;
    }
    const r = g.codeAt(p[0], p[1]) & R_SURFACE;
    if (r === R_STREAM || r === R_FORD) ford++; else if (!wild[i]) street++;
    for (const l2 of posts.get(`${Math.floor(p[0] / 500)}_${Math.floor(p[1] / 500)}`) ?? []) for (let k = 0; k < l2.length; k += LAMP_N) if (Math.hypot(l2[k] - p[0], l2[k + 1] - p[1]) < HALF + 0.5) bad.post++;
  });
  let climb = 0;
  for (let i = 4; i < n; i += 4) climb += Math.max(0, h[i] - h[i - 4]);
  const length = (loop ? n : n - 1) * STEP;
  // A trail from place to place has room before its start and behind its finish
  const run = loop ? 0 : RUN;
  const gates = gatesOf(loop ? line : line.slice(run, n - run), loop).map((i) => i + run);
  console.log(plan.id, `${length} m, climb ${climb.toFixed(0)} m, steepest ${(steep * 100).toFixed(0)}%, streets ${street * STEP} m, water ${ford * STEP} m, mud ${mud.length}, waves ${waves.length}, gates ${gates.length}`, JSON.stringify(bad));
  const closed = loop ? [...line, line[0]] : line;
  // Places along the way are metres, its points only those that matter
  return {
    ...plan, laps, length, run: run * STEP, climb: Math.round(climb),
    line: keep(closed, 0.25).flatMap((i) => [i * STEP, round(closed[i][0]), round(closed[i][1])]),
    gates: gates.flatMap((i) => line[i].map(round)),
    mud: mud.sort((a, b) => a[0] - b[0]).flatMap(([a, b]) => [a * STEP, b * STEP]),
    waves: waves.sort((a, b) => a - b).map((i) => i * STEP),
  };
});
fs.writeFileSync(OUT, `[\n${trails.map((t) => JSON.stringify(t)).join(',\n')}\n]\n`);
