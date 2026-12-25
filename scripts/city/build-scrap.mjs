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
import { lonLatToHall } from '../../src/city/geo.ts';
import { root } from './street-tiles.mjs';
import { open, place } from './yard-spot.mjs';

/** Two mapped closer than this are one yard */
const SAME = 150;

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
