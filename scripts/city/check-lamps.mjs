/**
 * Does any lamp of public/lamps-city.bin stand where it must not? Independent of build-lamps.mjs: looks at the
 * tiles as the game paints them (raster and walls of tileMesh.ts) and at the lanes of the traffic.
 *
 *   node scripts/city/check-lamps.mjs [furniture-city.bin]        (benches and bins have the same format)
 *   node scripts/city/check-lamps.mjs lamps-poznan.bin
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { decodeTile, HEIGHT_N, HEIGHT_STEP, L_CROSSING, LINE, shapeLines, TILE_SIZE as T } from '../../src/city/tileFormat.ts';

const root = path.join(import.meta.dirname, '../..');
const buf = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const dist = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9))); return [Math.hypot(x - ax - k * dx, z - az - k * dz), k]; };
const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };

const POZNAN = process.argv[2]?.includes('poznan'), dirs = POZNAN ? ['poznan-miasto/', 'poznan/', 'gokart/', 'trasa/'] : [''];
const tileFile = (key) => `city/${dirs.find((d) => fs.existsSync(path.join(root, 'public/city', d, `${key}.bin`)))}${key}.bin`;
const bad = { street: 0, track: 0, zebra: 0, building: 0, lane: 0, stop: 0 }, where = [];
let n = 0;
const note = (what, x, z) => { bad[what]++; if (where.length < 8) where.push([what, +x.toFixed(1), +z.toFixed(1)]); };

// Lanes of the traffic, every stretch in 50 m cells
const lanes = new Map(), ck = (x, z) => Math.floor(x / 50) * 65536 + Math.floor(z / 50);
{
  const d = new DataView(buf(POZNAN ? 'traffic-poznan.bin' : 'traffic-city.bin'));
  let o = 4;
  for (let r = d.getUint32(0, true); r > 0; r--) {
    const m = d.getUint32(o, true); let [x, z] = [d.getInt32(o + 4, true), d.getInt32(o + 8, true)], p = null; o += 12;
    for (let i = 0; i < m; i++, o += 8) {
      x += d.getInt16(o, true); z += d.getInt16(o + 2, true);
      const q = [x / 100, z / 100, d.getInt16(o + 4, true) / 100];
      if (p) for (let a = Math.floor((Math.min(p[0], q[0]) - 2) / 50); a <= (Math.max(p[0], q[0]) + 2) / 50; a++) for (let b = Math.floor((Math.min(p[1], q[1]) - 2) / 50); b <= (Math.max(p[1], q[1]) + 2) / 50; b++) { const k = a * 65536 + b; (lanes.get(k) ?? lanes.set(k, []).get(k)).push([p, q]); }
      p = q;
    }
  }
}
const signs = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8')).flatMap(([, , , p]) => Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3)));
for (const [key, l] of decodeLamps(buf(process.argv[2] ?? 'lamps-city.bin'))) {
  const [i, j] = key.split('_').map(Number), tile = shapeLines(decodeTile(buf(tileFile(key)))), ox = (i + 0.5) * T, oz = (j + 0.5) * T;
  for (let k = 0; k < l.length; k += LAMP_N) {
    n++;
    const [wx, wz, y] = [l[k], l[k + 1], l[k + 2]], [x, z] = [wx - ox, wz - oz];
    // A lamp on a bridge has the streets below it far under its foot
    const at = (a, b) => tile.heights[Math.min(HEIGHT_N - 1, a) * HEIGHT_N + Math.min(HEIGHT_N - 1, b)], [u, v] = [(x + T / 2) / HEIGHT_STEP, (z + T / 2) / HEIGHT_STEP], [a, b] = [Math.floor(u), Math.floor(v)];
    const ground = (at(a, b) * (1 - u + a) + at(a + 1, b) * (u - a)) * (1 - v + b) + (at(a, b + 1) * (1 - u + a) + at(a + 1, b + 1) * (u - a)) * (v - b);
    if (Math.abs(y - ground) < 1.4) for (const s of tile.lines) for (let q = 0; q + 3 < s.pts.length; q += 2) {
      const [d] = dist(x, z, s.pts[q], s.pts[q + 1], s.pts[q + 2], s.pts[q + 3]);
      if (s.kind >= LINE.service && d < (s.widths ? Math.min(s.widths[q / 2], s.widths[q / 2 + 1]) : s.width) / 2) note('street', wx, wz);
      if ((s.kind === LINE.tram || s.kind === LINE.rail) && d < 1.6) note('track', wx, wz);
      if (s.flags & L_CROSSING && d < 2) note('zebra', wx, wz);
    }
    for (const s of tile.decks) for (let q = 0; q + 3 < s.pts.length; q += 2) {
      const [d, f] = dist(x, z, s.pts[q], s.pts[q + 1], s.pts[q + 2], s.pts[q + 3]);
      if (Math.abs(s.y[q / 2] + (s.y[q / 2 + 1] - s.y[q / 2]) * f - y) < 1.4 && s.kind >= LINE.service && d < (s.widths ? Math.min(s.widths[q / 2], s.widths[q / 2 + 1]) : s.width) / 2) note('street', wx, wz);
    }
    if (signs.some(([a, b, roof]) => Math.hypot(a - wx, b - wz) < (roof ? 4.5 : 0.9))) note('stop', wx, wz);
    for (const b of tile.buildings) if (inRing(x, z, b.rings[0]) && !b.rings.slice(1).some((r) => inRing(x, z, r))) note('building', wx, wz);
    for (const [p, q] of lanes.get(ck(wx, wz)) ?? []) { const [d, f] = dist(wx, wz, p[0], p[1], q[0], q[1]); if (d < 1.05 && Math.abs(p[2] + (q[2] - p[2]) * f - y) < 2.5) { note('lane', wx, wz); break; } }
  }
}
console.log({ lamps: n, bad, where });
if (Object.values(bad).some(Boolean)) process.exitCode = 1;
