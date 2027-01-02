/**
 * D-6 signs at zebras -> public/signs-city.bin (format of the lamps: src/city/lampFormat.ts).
 *
 *   node scripts/city/build-signs.mjs [poznan]          (after build-furniture.mjs; reads finished data only)
 *   node scripts/city/check-lamps.mjs signs-city.bin
 *
 * One for each direction one may come from, on the right-hand side before the zebra, facing the driver. Crossings are
 * those the tiles paint a zebra on. Each place is checked against the tiles and what stands along the street already.
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { decodeTile, L_CROSSING, L_ONEWAY, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, linesAt, root } from './street-tiles.mjs';
import { cityFile, FOLDERS, isPoznan, POZNAN } from './which-city.mjs';

const pub = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const C = 25, cells = new Map(), ck = (x, z) => Math.floor(x / C) * 65536 + Math.floor(z / C);
const add = (x, z, r) => { const k = ck(x, z); (cells.get(k) ?? cells.set(k, []).get(k)).push([x, z, r]); };
const taken = (x, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [p, q, r] of cells.get(ck(x + a * C, z + b * C)) ?? []) if (Math.hypot(p - x, q - z) < r) return true; return false; };
for (const [file, r] of [['lamps-city.bin', 0.6], ['furniture-city.bin', 1.3]]) for (const l of decodeLamps(pub(cityFile(file))).values()) for (let i = 0; i < l.length; i += LAMP_N) add(l[i], l[i + 1], r);
for (const [x, z] of JSON.parse(fs.readFileSync(path.join(root, 'public', cityFile('signals-city.json')), 'utf8')).heads) add(x, z, 0.8);
for (const [, , , p] of JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8'))) for (let i = 0; i < p.length; i += 3) add(p[i], p[i + 1], p[i + 2] ? 4.6 : 0.9);

const zebras = [], out = new Map(), why = {};
let n = 0;
for (const folder of FOLDERS) for (const f of fs.readdirSync(path.join(root, 'public/city', folder)).filter((f) => f.endsWith('.bin')).sort()) {
  const key = f.slice(0, -4), [i, j] = key.split('_').map(Number), [ox, oz] = [(i + 0.5) * T, (j + 0.5) * T], tile = decodeTile(pub(path.join('city', folder, f)));
  if (POZNAN && !isPoznan(ox)) continue;
  for (const w of tile.lines) {
    if (!(w.flags & L_CROSSING)) continue;
    for (let p = 0; p + 3 < w.pts.length; p += 2) {
      const [ax, az] = [w.pts[p] + ox, w.pts[p + 1] + oz], [fx, fz] = [w.pts[p + 2] + ox - ax, w.pts[p + 3] + oz - az];
      const len = Math.hypot(fx, fz);
      if (len < 0.5) continue;
      // Where this piece of the footway meets the axis of a street
      for (const { s, ux, uz } of linesAt(ax + fx / 2, az + fz / 2, len / 2 + 1)) {
        if (s.deck || s.kind < LINE.living) continue;
        const det = fx * uz - fz * ux;
        if (Math.abs(det) < 0.5 * len) continue;
        const [sx, sz, ex, ez] = [s.ax + ox, s.az + oz, s.bx + ox, s.bz + oz];
        const t = ((sx - ax) * uz - (sz - az) * ux) / det, along = ((sx - ax) * fz - (sz - az) * fx) / det;
        if (t < -0.02 || t > 1.02 || along < -0.05 || along > Math.hypot(ex - sx, ez - sz) + 0.05) continue;
        const [x, z] = [ax + fx * t, az + fz * t];
        if (x < ox - T / 2 || x >= ox + T / 2 || z < oz - T / 2 || z >= oz + T / 2 || zebras.some((q) => Math.hypot(q[0] - x, q[1] - z) < 1.5)) continue;
        zebras.push([x, z]);
        // `way`: the direction of the cars, whose right-hand side is (-z, x)
        for (const way of s.flags & L_ONEWAY ? [1] : [1, -1]) {
          const [dx, dz] = [ux * way, uz * way];
          let no = '';
          spot: for (const back of [2.8, 3.4, 4.2, 5, 6]) for (const o of [0.55, 0.9, 1.4, 2]) {
            const [px, pz] = [x - dx * back - dz * (s.w / 2 + o), z - dz * back + dx * (s.w / 2 + o)];
            no = taken(px, pz) ? 'another' : blockedAt(px, pz, groundAt(px, pz), 3);
            if (no) continue;
            add(px, pz, 0.8);
            const k = `${Math.floor(px / T)}_${Math.floor(pz / T)}`;
            (out.get(k) ?? out.set(k, []).get(k)).push(px, pz, groundAt(px, pz), Math.atan2(-dx, -dz), 0);
            n++;
            break spot;
          }
          if (no) why[no] = (why[no] ?? 0) + 1;
        }
      }
    }
  }
}
const data = encodeLamps(out);
fs.writeFileSync(path.join(root, 'public', cityFile('signs-city.bin')), data);
console.log({ zebras: zebras.length, signs: n, kB: Math.round(data.length / 1000), refused: why });
