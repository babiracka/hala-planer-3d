/**
 * A clear plot of about 11 x 8 m near a point, its front to the nearest street. For scrapyards (build-scrap.mjs) and
 * emergency wards (build-hospitals.mjs). Reads the tiles, lamps and furniture, changes none.
 */
import fs from 'node:fs';
import path from 'node:path';
import { areaAt } from '../../src/city/bounds.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { AREA, LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, root, tileOf, useRegions } from './street-tiles.mjs';

useRegions('poznan/', 'gokart/', 'poznan-miasto/', 'trasa/');
const MAX_MOVE = 90;

const lists = new Map();
/** On a tile one can drive on */
export const open = (x, z) => {
  const dir = areaAt(x, z)?.dir;
  if (dir === undefined) return false;
  if (!lists.has(dir)) lists.set(dir, JSON.parse(fs.readFileSync(path.join(root, 'public/city', dir, 'index.json'), 'utf8')).rows);
  return !!lists.get(dir)[Math.floor(x / TILE_SIZE)]?.includes(Math.floor(z / TILE_SIZE));
};

const posts = [];
for (const f of ['lamps-city.bin', 'furniture-city.bin', 'lamps-poznan.bin', 'furniture-poznan.bin']) {
  const b = fs.readFileSync(path.join(root, 'public', f));
  for (const [, l] of decodeLamps(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))) for (let k = 0; k < l.length; k += LAMP_N) posts.push([l[k], l[k + 1]]);
}

/** Parked cars stand there (src/city/parking.ts) */
const onParking = (x, z) => {
  const t = tileOf(x, z);
  return !!t && t.areas.some((a) => a.kind === AREA.parking && inRing(x - t.ox, z - t.oz, a.rings[0]));
};
const at = (x, z, rot, lx, lz) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];
/** The plot, see SOLIDS in src/economy/scrapyards.ts, with room to walk round it */
const PLOT = [-5.5, -3.7, -1.8, 0, 1.8, 3.7, 5.5].flatMap((a) => [-4, -2, 0, 2, 4].map((b) => [a, b]));

/** `taken`: middles of other plots to stay away from */
export function place(ax, az, taken = []) {
  const near = posts.filter(([x, z]) => Math.hypot(x - ax, z - az) < MAX_MOVE + 8);
  const spots = [];
  for (let dx = -MAX_MOVE; dx <= MAX_MOVE; dx += 3) for (let dz = -MAX_MOVE; dz <= MAX_MOVE; dz += 3) if (Math.hypot(dx, dz) <= MAX_MOVE) spots.push([dx, dz]);
  spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const [dx, dz] of spots) {
    const [x, z] = [ax + dx, az + dz];
    if (!open(x, z) || taken.some(([p, q]) => Math.hypot(p - x, q - z) < 25)) continue;
    const y = groundAt(x, z);
    if (blockedAt(x, z, y, 5)) continue;
    const street = linesAt(x, z, 22).filter((l) => l.s.kind >= LINE.service && !l.s.deck).sort((a, b) => a.d - b.d)[0];
    if (!street) continue;
    // Across the street's direction, on whichever side it lies
    const side = Math.atan2(street.uz, -street.ux);
    const closer = (r) => linesAt(...at(x, z, r, 0, 2), 26).filter((l) => l.s === street.s)[0]?.d ?? Infinity;
    const rot = closer(side) < closer(side + Math.PI) ? side : side + Math.PI;
    const clear = ([a, b]) => {
      const [px, pz] = at(x, z, rot, a, b);
      return open(px, pz) && !blockedAt(px, pz, y, 5) && !onParking(px, pz) && Math.abs(groundAt(px, pz) - y) < 0.5 && !near.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 1.2);
    };
    if (PLOT.every(clear)) return { x, z, rot };
  }
  return null;
}
