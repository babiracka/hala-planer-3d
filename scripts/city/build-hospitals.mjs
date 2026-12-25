/**
 * OpenStreetMap -> emergency wards that take run-over scooter riders (src/kukirin/hospitals.json, read by
 * src/kukirin/hospitals.ts). After the tiles, lamps, furniture, stations and scrapyards; reads them, changes none.
 *
 *   curl -A osm-game-build -o wards.json https://overpass-api.de/api/interpreter --data-urlencode \
 *     'data=[out:json][timeout:25][bbox:50.98,16.78,51.30,17.20];nwr["name"="SOR"]["amenity"="clinic"];out center tags;'
 *   node scripts/city/build-hospitals.mjs wards.json
 *
 * One row each: [id, name, x, z, rotY]. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { lonLatToHall } from '../../src/city/geo.ts';
import { root } from './street-tiles.mjs';
import { open, place } from './yard-spot.mjs';

/** All of them are called just "SOR" on the map: by the street instead */
const STREETS = { 3723694864: 'Fieldorfa', 3926799352: 'Borowska', 7442893687: 'Weigla', 9198203654: 'Kamieńskiego' };

const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const taken = [
  ...[...read('src/economy/scrapyards.json'), ...read('src/fuel/stations.json')].map((s) => [s[1], s[2]]),
  ...read('src/police/stations.json').map((s) => [s[2], s[3]]),
];
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
const out = [];
for (const e of JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements.sort((a, b) => a.id - b.id)) {
  const street = STREETS[e.id];
  if (!street) continue;
  const { lon, lat } = e.center ?? e;
  const [x, z] = lonLatToHall(lon, lat);
  const spot = open(x, z) ? place(x, z, taken) : null;
  if (!spot) { console.log('LEFT OUT', street, Math.round(x), Math.round(z)); continue; }
  out.push([`osm-${e.id}`, `SOR ${street}`, round(spot.x, 1), round(spot.z, 1), round(spot.rot, 3)]);
  console.log(street, Math.round(Math.hypot(spot.x - x, spot.z - z)), 'm away');
}
fs.writeFileSync(path.join(root, 'src/kukirin/hospitals.json'), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
