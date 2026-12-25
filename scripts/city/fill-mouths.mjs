/**
 * Fills the terrain where a side street meets a mountain road, in the finished tiles.
 *
 *   node scripts/city/fill-mouths.mjs [--dry]     (after build-region.mjs; needs Node 22.18+)
 *
 * The terrain is dug out under the strip of the mountain road, so that it does not stick out of it. Its grid is coarser
 * than the strip is exact: some of the hollow lies beside the strip and makes a trench across the side street. A second
 * run changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeRoad, RoadIndex } from '../../src/city/mountainRoad.ts';
import { appendPhoto, decodeTile, encodeTile, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { root } from './street-tiles.mjs';

const dir = path.join(root, 'public/city/sowie');
/** Where the axis of the side street comes to the strip */
const MOUTHS = [[44516, 39007], [38857.5, 42572], [47771, 36647]];
/** How far around that, and how far below the strip the terrain stays (m) */
const REACH = 9, BELOW = 0.06;
const read = (f) => { const b = fs.readFileSync(path.join(dir, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const encode = (t) => { const b = encodeTile(t); return t.areas.some((a) => a.photo !== undefined) || t.buildings.some((q) => q.photo !== undefined) ? appendPhoto(b, t.areas.map((a) => a.photo ?? 0), t.buildings.map((q) => q.photo ?? 0)) : b; };
const strip = new RoadIndex(decodeRoad(read('road.bin')));
const near = new Set(MOUTHS.flatMap(([x, z]) => [-REACH, REACH].flatMap((a) => [-REACH, REACH].map((b) => `${Math.floor((x + a) / T)}_${Math.floor((z + b) / T)}`))));
let changed = 0;
for (const k of near) {
  if (!fs.existsSync(path.join(dir, `${k}.bin`))) continue;
  const data = read(`${k}.bin`), t = decodeTile(data), [ix, iz] = k.split('_').map(Number), n = Math.round(Math.sqrt(t.heights.length)), step = T / (n - 1);
  // Written as whole steps, cut off rather than rounded (see tile-files.mjs)
  const up = (list, ...keys) => { for (const q of list) for (const key of keys) q[key] += 1e-6; };
  up(t.lines, 'width'); up(t.decks, 'width'); up(t.buildings, 'drop'); up(t.passages, 'half'); up(t.bumps, 'dir', 'half', 'length');
  if (!Buffer.from(encode(t)).equals(Buffer.from(data))) throw new Error(`${k}: does not come out as it went in`);
  let raised = 0;
  for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) {
    const [x, z] = [ix * T + p * step, iz * T + q * step];
    if (!MOUTHS.some(([a, b]) => Math.hypot(a - x, b - z) < REACH)) continue;
    const y = strip.heightAt(x, z) - BELOW - (t.base ?? 0), at = p * n + q;
    if (y - t.heights[at] > 0.02) { t.heights[at] = y; raised++; }
  }
  if (!raised) continue;
  changed++;
  console.log(k, 'points raised:', raised);
  if (!process.argv.includes('--dry')) fs.writeFileSync(path.join(dir, `${k}.bin`), Buffer.from(encode(t)));
}
if (changed && !process.argv.includes('--dry')) {
  // A new version, so that browsers fetch the tiles again
  const f = path.join(dir, 'index.json'), index = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...index, v: `${index.v.split('-')[0]}-${Date.now().toString(36)}` }));
}
