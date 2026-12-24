/**
 * OpenStreetMap -> police stations with their car parks (src/police/stations.json, read by src/police/stations.ts).
 * After the tiles, lamps, furniture, stations and scrapyards; reads them, changes none.
 *
 *   curl -A osm-game-build -o police.json https://overpass-api.de/api/interpreter --data-urlencode \
 *     'data=[out:json][timeout:25][bbox:50.68,16.40,52.45,17.25];nwr["amenity"="police"];out center tags;'
 *   node scripts/city/build-police.mjs police.json
 *
 * Each goes up on the nearest clear and level plot whose gate opens to a street. One row each: [id, name, x, z, rotY, y].
 * `y`: height of its floor above the yard of the hall. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { areaAt } from '../../src/city/bounds.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { AREA, LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, root, tileOf, useRegions } from './street-tiles.mjs';

useRegions('poznan/', 'trasa/');
const MAX_MOVE = 450;
/** Closer than this one is enough */
const SAME = 1500;
/** Half of the plot (PLOT in src/police/stations.ts), and the way out of its gate */
const [HX, HZ, GATE_X] = [14, 8.5, 3.5];
/** The ground may differ this much under it (m) */
const LEVEL = 0.4;

const lists = new Map();
const open = (x, z) => {
  const dir = areaAt(x, z)?.dir;
  if (dir === undefined) return false;
  if (!lists.has(dir)) lists.set(dir, JSON.parse(fs.readFileSync(path.join(root, 'public/city', dir, 'index.json'), 'utf8')).rows);
  return !!lists.get(dir)[Math.floor(x / TILE_SIZE)]?.includes(Math.floor(z / TILE_SIZE));
};
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const posts = [];
for (const f of ['lamps-city.bin', 'furniture-city.bin']) {
  const b = fs.readFileSync(path.join(root, 'public', f));
  for (const [, l] of decodeLamps(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))) for (let k = 0; k < l.length; k += LAMP_N) posts.push([l[k], l[k + 1]]);
}
const taken = [...read('src/economy/scrapyards.json'), ...read('src/fuel/stations.json')].map((s) => [s[1], s[2]]);

const onParking = (x, z) => {
  const t = tileOf(x, z);
  return !!t && t.areas.some((a) => a.kind === AREA.parking && inRing(x - t.ox, z - t.oz, a.rings[0]));
};
const at = (x, z, rot, lx, lz) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];
const steps = (h, n) => Array.from({ length: n + 1 }, (_, i) => -h + (2 * h * i) / n);
// Corners first: they rule out most places
const PLOT = steps(HX + 1.5, 10).flatMap((a) => steps(HZ + 1.5, 6).map((b) => [a, b])).sort((p, q) => Math.hypot(...q) - Math.hypot(...p));

const SPOTS = [];
for (let dx = -MAX_MOVE; dx <= MAX_MOVE; dx += 5) for (let dz = -MAX_MOVE; dz <= MAX_MOVE; dz += 5) if (Math.hypot(dx, dz) <= MAX_MOVE) SPOTS.push([dx, dz]);
SPOTS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

function place(ax, az) {
  const near = posts.filter(([x, z]) => Math.hypot(x - ax, z - az) < MAX_MOVE + 20);
  for (const [dx, dz] of SPOTS) {
    const [x, z] = [ax + dx, az + dz];
    if (!open(x, z) || taken.some(([p, q]) => Math.hypot(p - x, q - z) < 45)) continue;
    const y = groundAt(x, z);
    if (blockedAt(x, z, y, 6) || onParking(x, z)) continue;
    const street = linesAt(x, z, HZ + 16).filter((l) => l.s.kind >= LINE.service && !l.s.deck).sort((a, b) => a.d - b.d)[0];
    if (!street) continue;
    const side = Math.atan2(street.uz, -street.ux);
    const far = (r) => linesAt(...at(x, z, r, 0, 3), 40).find((l) => l.s === street.s)?.d ?? Infinity;
    const rot = far(side) < far(side + Math.PI) ? side : side + Math.PI;
    let [lo, hi] = [Infinity, -Infinity];
    const clear = ([a, b]) => {
      const [px, pz] = at(x, z, rot, a, b);
      const h = groundAt(px, pz);
      [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
      return hi - lo <= LEVEL && open(px, pz) && !blockedAt(px, pz, h, 6) && !onParking(px, pz);
    };
    if (!PLOT.every(clear)) continue;
    const inside = ([px, pz]) => {
      const [c, s] = [Math.cos(rot), Math.sin(rot)];
      const [lx, lz] = [(px - x) * c - (pz - z) * s, (px - x) * s + (pz - z) * c];
      return (Math.abs(lx) < HX + 1.2 && Math.abs(lz) < HZ + 1.2) || (Math.abs(lx - GATE_X) < 3 && lz > 0 && lz < HZ + 14);
    };
    if (near.some(inside)) continue;
    // From the gate to the street: nothing solid on the way
    let reached = false;
    for (let b = HZ + 1; b < HZ + 18 && !reached; b += 1) {
      const why = [-1.8, 0, 1.8].map((a) => { const [px, pz] = at(x, z, rot, GATE_X + a, b); return blockedAt(px, pz, groundAt(px, pz), 4); });
      if (why.some((w) => w && w !== 'street' && w !== 'crossing' && w !== 'cycle path')) break;
      const [px, pz] = at(x, z, rot, GATE_X, b);
      reached = linesAt(px, pz, 0).some((l) => l.s.kind >= LINE.service && !l.s.deck && l.d < l.s.w / 2);
    }
    if (reached) return { x, z, rot, y: hi };
  }
  return null;
}

/** Mapped without the name of their town */
const TOWNS = { 4317504594: 'Siechnice', 10313739996: 'Przeźmierowo' };
const wanted = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements
  .filter((e) => /^(Komisariat|Komenda|Posterunek)/.test(e.tags.name ?? '') && !/Straż|Wojewódzk|Wodny|Kolejowy|Rewir/.test(e.tags.name))
  .sort((a, b) => (/^Komis/.test(b.tags.name) - /^Komis/.test(a.tags.name)) || a.id - b.id);
const out = [];
let [outside, twice] = [0, 0];
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
for (const e of wanted) {
  const [x, z] = lonLatToHall((e.center ?? e).lon, (e.center ?? e).lat);
  if (!open(x, z)) { outside++; continue; }
  if (out.some((s) => Math.hypot(s[2] - x, s[3] - z) < SAME)) { twice++; continue; }
  const spot = place(x, z);
  const name = e.tags.name.replace(/ Policji/, '').replace(/ - /, '-').replace(/Wrocław[- ]/, '').trim() + (TOWNS[e.id] ? ` ${TOWNS[e.id]}` : '');
  if (spot) { out.push([`osm-${e.id}`, name, round(spot.x, 1), round(spot.z, 1), round(spot.rot, 3), round(spot.y, 2)]); console.log(name, Math.round(Math.hypot(spot.x - x, spot.z - z)), 'm away'); }
  else console.log('LEFT OUT', name, Math.round(x), Math.round(z));
}
fs.writeFileSync(path.join(root, 'src/police/stations.json'), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log({ mapped: wanted.length, outside, twice, stations: out.length });
