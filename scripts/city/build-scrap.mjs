/**
 * OpenStreetMap -> scrapyards that buy catalytic converters (src/economy/scrapyards.json, read by
 * src/economy/scrapyards.ts). After the tiles, lamps and furniture; reads them, changes none.
 *
 *   curl -o a.json https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:40][bbox:50.68,16.40,52.45,17.25];
 *     (nwr["industrial"="scrap_yard"];nwr["recycling:scrap_metal"="yes"]["recycling_type"="centre"];);out center tags;'
 *   curl -o b.json https://overpass-api.de/api/interpreter --data-urlencode 'data=[out:json][timeout:40][bbox:50.98,16.78,51.30,17.20];
 *     nwr["name"~"złom|skup metali",i];out center tags;'
 *   node scripts/city/build-scrap.mjs a.json b.json
 *
 * Each goes up on the nearest clear ground, its front to the nearest street. One row each: [id, x, z, rotY].
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { areaAt } from '../../src/city/bounds.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { AREA, LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, root, tileOf, useRegions } from './street-tiles.mjs';

useRegions('poznan/', 'trasa/');
const MAX_MOVE = 90;
/** Two mapped closer than this are one yard */
const SAME = 150;

const lists = new Map();
/** On a tile one can drive on */
const open = (x, z) => {
  const dir = areaAt(x, z)?.dir;
  if (dir === undefined) return false;
  if (!lists.has(dir)) lists.set(dir, JSON.parse(fs.readFileSync(path.join(root, 'public/city', dir, 'index.json'), 'utf8')).rows);
  return !!lists.get(dir)[Math.floor(x / TILE_SIZE)]?.includes(Math.floor(z / TILE_SIZE));
};

const posts = [];
for (const f of ['lamps-city.bin', 'furniture-city.bin']) {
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

function place(ax, az) {
  const near = posts.filter(([x, z]) => Math.hypot(x - ax, z - az) < MAX_MOVE + 8);
  const spots = [];
  for (let dx = -MAX_MOVE; dx <= MAX_MOVE; dx += 3) for (let dz = -MAX_MOVE; dz <= MAX_MOVE; dz += 3) if (Math.hypot(dx, dz) <= MAX_MOVE) spots.push([dx, dz]);
  spots.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const [dx, dz] of spots) {
    const [x, z] = [ax + dx, az + dz];
    if (!open(x, z)) continue;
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

const elements = new Map();
for (const f of process.argv.slice(2)) for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).elements) {
  // By name also monuments and an ash heap turn up
  if (e.tags.amenity === 'recycling' || e.tags.landuse === 'industrial' || e.tags.industrial === 'scrap_yard') elements.set(`${e.type}${e.id}`, e);
}
const out = [];
let [outside, twice] = [0, 0];
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
for (const e of [...elements.values()].sort((a, b) => (a.type === 'node') - (b.type === 'node') || a.id - b.id)) {
  const [x, z] = lonLatToHall((e.center ?? e).lon, (e.center ?? e).lat);
  if (!open(x, z)) { outside++; continue; }
  if (out.some((s) => Math.hypot(s[1] - x, s[2] - z) < SAME)) { twice++; continue; }
  const spot = place(x, z);
  if (spot) out.push([`osm-${e.id}`, round(spot.x, 1), round(spot.z, 1), round(spot.rot, 3)]);
  else console.log('LEFT OUT', e.id, Math.round(x), Math.round(z));
}
fs.writeFileSync(path.join(root, 'src/economy/scrapyards.json'), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log({ mapped: elements.size, outside, twice, yards: out.length });
