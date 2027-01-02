/**
 * OpenStreetMap -> police stations with their car parks (src/police/stations.json, read by src/police/stations.ts).
 * After the tiles, lamps, furniture, stations and scrapyards; reads them, changes none.
 *
 *   curl -A osm-game-build -o police.json https://overpass-api.de/api/interpreter --data-urlencode \
 *     'data=[out:json][timeout:25][bbox:50.68,16.40,52.45,17.25];nwr["amenity"="police"];out geom;'
 *   node scripts/city/build-police.mjs police.json [poznan]
 *
 * Each is on the ground floor of the real building, its front in line with a wall of it and its gate open to a street.
 * The game cuts the plot out of the ground floor (src/police/cutPlots.ts). One row each: [id, name, x, z, rotY, y].
 * `y`: height of its floor above the yard of the hall. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { areaAt } from '../../src/city/bounds.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, root, tileOf, useRegions } from './street-tiles.mjs';
import { isPoznan, POZNAN } from './which-city.mjs';

useRegions('poznan/', 'gokart/', 'poznan-miasto/', 'trasa/');
/** Closer than this one is enough */
const SAME = 1500;
/** Half of the plot (PLOT in src/police/stations.ts), the way out of its gate, and the house on it (HOUSE) */
const [HX, HZ, GATE_X] = [14, 8.5, 3.5];
const HOUSE = [-14, -7, -1, 5];
/** Sheds on the plot lower and smaller than this give way (m, m²) */
const SHED = [5.5, 100];
/** How far the way from the gate to a street may be (m) */
const WAY = 90;

const lists = new Map();
const open = (x, z) => {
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

const at = (x, z, rot, lx, lz) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];
const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const PLOT = steps(-HX, HX, 14).flatMap((a) => steps(-HZ, HZ, 9).map((b) => [a, b]));
/** In front of the door and the windows */
const FRONT = steps(HOUSE[0] + 1, HOUSE[2], 4).flatMap((a) => steps(HZ + 1, HZ + 9, 3).map((b) => [a, b]));
const ROOMS = steps(HOUSE[0] + 0.3, HOUSE[2] - 0.3, 6).flatMap((a) => steps(HOUSE[1] + 0.3, HOUSE[3] - 0.3, 6).map((b) => [a, b]));

const area = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };
/** Buildings within `reach` of a point, outlines in world coordinates */
function housesAt(x, z, reach) {
  const out = new Map();
  for (let a = -reach; a <= reach; a += 20) for (let b = -reach; b <= reach; b += 20) {
    const t = tileOf(x + a, z + b);
    if (t) for (const h of t.at(x + a - t.ox, z + b - t.oz).houses) {
      const ring = h.rings[0].map((v, i) => v + (i % 2 ? t.oz : t.ox));
      // The same one may be in two tiles
      out.set(`${Math.round(ring[0])} ${Math.round(ring[1])} ${ring.length}`, { ring, area: area(ring), high: h.y1 - h.y0 });
    }
  }
  return [...out.values()];
}
/** The real one: the building under the mark, or the largest on the grounds */
function buildingOf(e, x, z) {
  const near = housesAt(x, z, 80);
  const grounds = e.geometry?.flatMap((g) => lonLatToHall(g.lon, g.lat));
  const middle = (r) => [0, 1].map((k) => r.filter((_, i) => i % 2 === k).reduce((s, v) => s + v, 0) / (r.length / 2));
  return near.filter(({ ring }) => inRing(x, z, ring) || (grounds && inRing(...middle(ring), grounds))).sort((a, b) => b.area - a.area)[0];
}

/** Metres from the gate to a street along ground a car can cross, or null */
function wayOut(x, z, rot, free) {
  const start = at(x, z, rot, GATE_X, HZ + 2);
  const seen = new Set(['0 0']);
  let edge = [[0, 0]];
  for (let n = 0; n < WAY && edge.length; n++) {
    const next = [];
    for (const [i, j] of edge) {
      const [px, pz] = [start[0] + i, start[1] + j];
      if (linesAt(px, pz, 0).some((l) => l.s.kind >= LINE.service && !l.s.deck && l.d < l.s.w / 2)) return n;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${i + a} ${j + b}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if ([[0, 0], [1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]].every(([p, q]) => free(px + a + p, pz + b + q))) next.push([i + a, j + b]);
      }
    }
    edge = next;
  }
  return null;
}

function place(house, markX, markZ) {
  const { ring } = house;
  const box = [0, 1].map((k) => { const v = ring.filter((_, i) => i % 2 === k); return [Math.min(...v), Math.max(...v)]; });
  const [mx, mz] = box.map(([a, b]) => (a + b) / 2);
  const reach = Math.max(...box.map(([a, b]) => b - a)) / 2 + 30;
  const sheds = housesAt(mx, mz, reach + 20).filter((h) => h.high < SHED[0] && h.area < SHED[1]);
  const posted = posts.filter(([x, z]) => Math.hypot(x - mx, z - mz) < reach + 30);
  const walls = new Map();
  const memo = new Map();
  const why = (x, z) => {
    const k = `${Math.round(x * 2)} ${Math.round(z * 2)}`;
    if (!memo.has(k)) { const w = blockedAt(x, z, groundAt(x, z), 4); memo.set(k, w === 'building' && sheds.some((h) => inRing(x, z, h.ring)) ? 'shed' : w); }
    return memo.get(k);
  };
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 6) continue;
    // +Z of the plot looks out of this wall
    const out = Math.atan2(bz - az, -(bx - ax));
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const probe = (r) => inRing((ax + bx) / 2 + Math.sin(r), (az + bz) / 2 + Math.cos(r), ring);
    const rot = probe(out) ? out + Math.PI : out;
    walls.set(i, { ax, az, ux, uz, len, rot });
  }
  let best = null;
  for (const { ax, az, ux, uz, len, rot } of walls.values()) for (let t = -14; t <= len + 14; t += 1) for (const deep of [0, 1, 2, 3.5]) {
    // The front wall of the house (z = 5) a little before the real one, or the plot deeper in the building
    const [wx, wz] = [ax + ux * t, az + uz * t];
    const [x, z] = at(wx, wz, rot, 0, 0.15 - HOUSE[3] - deep);
    if (!open(x, z)) continue;
    const inside = ROOMS.filter(([a, b]) => inRing(...at(x, z, rot, a, b), ring)).length / ROOMS.length;
    if (inside < 0.5) continue;
    let [lo, hi, gone] = [Infinity, -Infinity, 0];
    const clear = PLOT.every(([a, b]) => {
      const [px, pz] = at(x, z, rot, a, b);
      const h = groundAt(px, pz);
      [lo, hi] = [Math.min(lo, h), Math.max(hi, h)];
      if (inRing(px, pz, ring)) return true;
      const w = why(px, pz);
      if (!w || w === 'tree') return true;
      // Under the next wing of the block, or across a lane of the yard: only where nothing else is free
      gone += w === 'shed' ? 1 : 3;
      return w === 'shed' || w === 'building' || (w === 'street' && linesAt(px, pz, 0.3).every((l) => l.s.kind <= LINE.living && !l.s.deck));
    });
    if (!clear) continue;
    const local = ([px, pz]) => [(px - x) * Math.cos(rot) - (pz - z) * Math.sin(rot), (px - x) * Math.sin(rot) + (pz - z) * Math.cos(rot)];
    if (posted.some((p) => { const [a, b] = local(p); return (Math.abs(a) < HX + 0.5 && Math.abs(b) < HZ + 0.5) || (Math.abs(a - GATE_X) < 2.5 && b > 0 && b < HZ + 6); })) continue;
    const hidden = FRONT.filter(([a, b]) => why(...at(x, z, rot, a, b)) === 'building').length;
    const score = inside * 100 - gone - hidden * 4 - (hi - lo) * 12 - deep * 3 - Math.hypot(x - markX, z - markZ) * 0.5;
    if (best && score <= best.score) continue;
    const way = wayOut(x, z, rot, (px, pz) => { const w = why(px, pz); return !w || w === 'street' || w === 'crossing' || w === 'cycle path' || w === 'tree'; });
    if (way === null || (best && score - way * 0.3 <= best.score)) continue;
    best = { x, z, rot, y: hi, score: score - way * 0.3, inside, way, gone, step: hi - lo };
  }
  return best;
}

/** Mapped without the name of their town */
const TOWNS = { 4317504594: 'Siechnice', 10313739996: 'Przeźmierowo', 1483341952: 'Poznań' };
const wanted = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements
  .filter((e) => /^(Komisariat|Komenda|Posterunek)/.test(e.tags.name ?? '') && !/Straż|Wojewódzk|Wodny|Kolejowy|Rewir/.test(e.tags.name))
  .sort((a, b) => (/^Komis/.test(b.tags.name) - /^Komis/.test(a.tags.name)) || a.id - b.id);
/** `poznan`: only adds those of Poznań, all others stay as they are */
const ADD = POZNAN;
const out = ADD ? JSON.parse(fs.readFileSync(path.join(root, 'src/police/stations.json'), 'utf8')) : [];
let [outside, twice] = [0, 0];
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
for (const e of wanted) {
  const { lon, lat } = e.bounds ? { lon: (e.bounds.minlon + e.bounds.maxlon) / 2, lat: (e.bounds.minlat + e.bounds.maxlat) / 2 } : e;
  const [x, z] = lonLatToHall(lon, lat);
  if (!open(x, z) || (ADD && !isPoznan(x))) { outside++; continue; }
  if (out.some((s) => Math.hypot(s[2] - x, s[3] - z) < SAME)) { twice++; continue; }
  const house = buildingOf(e, x, z);
  const spot = house && place(house, x, z);
  const name = e.tags.name.replace(/ Policji/, '').replace(/ - /, '-').replace(/Wrocław[- ]/, '').trim() + (TOWNS[e.id] ? ` ${TOWNS[e.id]}` : '');
  if (spot) { out.push([`osm-${e.id}`, name, round(spot.x, 1), round(spot.z, 1), round(spot.rot, 3), round(spot.y, 2)]); console.log(name, `${Math.round(spot.inside * 100)}% of the house inside, ${spot.way} m to a street, ${spot.gone} in the way, ground ${spot.step.toFixed(2)} m uneven`); }
  else console.log('LEFT OUT', name, house ? 'no room' : 'no building', Math.round(x), Math.round(z));
}
fs.writeFileSync(path.join(root, 'src/police/stations.json'), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log({ mapped: wanted.length, outside, twice, stations: out.length });
