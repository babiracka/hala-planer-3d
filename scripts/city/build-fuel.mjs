/**
 * OpenStreetMap -> petrol stations (src/fuel/stations.json, read by src/fuel/stations.ts). After the tiles, lamps and
 * furniture; reads them, changes none.
 *
 *   node scripts/city/build-fuel.mjs > fuel.txt        (the question to Overpass: 10 km squares with tiles one can drive on)
 *   curl -o fuel.osm.json https://overpass-api.de/api/interpreter --data-urlencode data@fuel.txt
 *   node scripts/city/build-fuel.mjs fuel.osm.json [poznan]
 *
 * Under a roof that is on the map already only pumps and the price sign go up; elsewhere a small station with a roof of
 * its own, on the nearest clear ground. One row each: [id, x, z, rotY, islands, roof, sign], see `Station`.
 * Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { areaAt, WORLD_AREAS } from '../../src/city/bounds.ts';
import { HALL_LAT, HALL_LON, lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { decodeRoad, RoadIndex } from '../../src/city/mountainRoad.ts';
import { LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, roofsNear, root, useRegions } from './street-tiles.mjs';
import { isPoznan, POZNAN } from './which-city.mjs';

useRegions('sowie/', 'poznan/', 'gokart/', 'poznan-miasto/', 'trasa/', 'trasa-sowie/', 'krzywa/', 'trasa-krzywa/');
/** The mountain roads are not in the tiles */
const strips = (() => { const b = fs.readFileSync(path.join(root, 'public/city/sowie/road.bin')); return new RoadIndex(decodeRoad(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); })();
const lists = new Map();
/** On a tile one can drive on: those missing from their region's list are only a view */
const open = (x, z) => {
  const dir = areaAt(x, z)?.dir;
  if (dir === undefined) return false;
  if (!lists.has(dir)) lists.set(dir, JSON.parse(fs.readFileSync(path.join(root, 'public/city', dir, 'index.json'), 'utf8')).rows);
  return !!lists.get(dir)[Math.floor(x / TILE_SIZE)]?.includes(Math.floor(z / TILE_SIZE));
};
if (!process.argv[2]) {
  const squares = new Map();
  for (const a of WORLD_AREAS) for (const [i, js] of Object.entries(JSON.parse(fs.readFileSync(path.join(root, 'public/city', a.dir, 'index.json'), 'utf8')).rows)) for (const j of js) {
    const k = `${Math.floor(i / 20)},${Math.floor(j / 20)}`, [x, z] = [i * TILE_SIZE, j * TILE_SIZE], b = squares.get(k) ?? [Infinity, Infinity, -Infinity, -Infinity];
    squares.set(k, [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x + TILE_SIZE), Math.max(b[3], z + TILE_SIZE)]);
  }
  /** lonLatToHall the other way round, by small corrections: -X is north, -Z is east */
  const lonLat = (x, z) => {
    let [lon, lat] = [HALL_LON, HALL_LAT];
    for (let n = 0; n < 12; n++) { const [px, pz] = lonLatToHall(lon, lat); lat += (px - x) / 111250; lon += (pz - z) / 69000; }
    return [lon, lat];
  };
  const boxes = [...squares.values()].map(([x0, z0, x1, z1]) => {
    const at = [[x0, z0], [x0, z1], [x1, z0], [x1, z1]].map((p) => lonLat(...p)), lon = at.map((p) => p[0]), lat = at.map((p) => p[1]);
    return [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)].map((v) => v.toFixed(4)).join(',');
  });
  process.stdout.write(`[out:json][timeout:90];(${boxes.map((b) => `nwr["amenity"="fuel"](${b});`).join('')});out center tags;`);
  process.exit();
}

/** Between two islands: a car on each side; see ISLAND and BAY in src/fuel/stations.ts */
const APART = 7;
const BAY = 2.1;
const MAX_MOVE = 45;

/** Lamps, benches and bins, in 10 m cells */
const posts = new Map();
const cell = (x, z) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
for (const f of ['lamps-city.bin', 'furniture-city.bin', 'lamps-poznan.bin', 'furniture-poznan.bin']) {
  const b = fs.readFileSync(path.join(root, 'public', f));
  for (const [, l] of decodeLamps(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))) for (let k = 0; k < l.length; k += LAMP_N) {
    const c = cell(l[k], l[k + 1]);
    posts.set(c, [...(posts.get(c) ?? []), [l[k], l[k + 1]]]);
  }
}
const postNear = (x, z, r) => [-10, 0, 10].some((a) => [-10, 0, 10].some((b) => (posts.get(cell(x + a, z + b)) ?? []).some(([px, pz]) => Math.hypot(px - x, pz - z) < r)));

const span = (from, to, step) => { const n = Math.max(1, Math.ceil((to - from) / step)); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n); };
const grid = (x0, x1, z0, z1, step) => span(x0, x1, step).flatMap((x) => span(z0, z1, step).map((z) => [x, z]));
const at = (x, z, rot, [lx, lz]) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];

const ISLAND = grid(-0.8, 0.8, -3, 3, 0.8);
const LANES = [...grid(-BAY - 1.1, -BAY + 1.1, -5, 5, 1.1), ...grid(BAY - 1.1, BAY + 1.1, -5, 5, 1.1)];
const ROOF = grid(-4, 4, -4.2, 4.2, 1);
const SIGN = grid(-1, 1, -0.4, 0.4, 0.5);

/** Nothing at all may be where something solid goes up */
const clear = (x, z, y, under) => open(x, z) && strips.locate(x, z).i < 0 && !blockedAt(x, z, y, 5, false, under) && !postNear(x, z, 0.5) && Math.abs(groundAt(x, z) - y) < 0.4;
/** Where cars stand, the station's own drive may run, but no public street */
const drivable = (x, z, y, under) => {
  if (strips.locate(x, z).i >= 0) return false;
  const what = blockedAt(x, z, y, 5, false, under);
  if (what && what !== 'street') return false;
  return !postNear(x, z, 0.3) && Math.abs(groundAt(x, z) - y) < 0.6 && !linesAt(x, z, 0.3).some((l) => l.s.kind >= LINE.living || l.s.deck);
};
const island = (x, z, rot, y, under) =>
  ISLAND.every((p) => clear(...at(x, z, rot, p), y, under)) && LANES.every((p) => drivable(...at(x, z, rot, p), y, under));

const heading = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);
/** Of the longest wall of an outline */
const axisOf = (r) => { let best = 0, rot = 0; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, d = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); if (d > best) { best = d; rot = heading(r[i], r[i + 1], r[j], r[j + 1]); } } return rot; };

/** The price sign: clear of every roof and of the ways to the pumps, nearest to them */
function signFor(x, z, rot, y, roofs, islands) {
  let best = null;
  for (const [lx, lz] of grid(-18, 18, -24, 24, 1)) {
    const d = Math.hypot(lx, lz);
    if ((Math.abs(lx) < 5 && Math.abs(lz) < 6) || (best && d >= best.d)) continue;
    if (islands.some((i) => Math.abs(lx - i) > 0.1 && Math.abs(lx - i) < BAY + 2.6)) continue;
    if (!SIGN.every(([a, b]) => { const [px, pz] = at(x, z, rot, [lx + a, lz + b]); return clear(px, pz, y, false) && !roofs.some((r) => inRing(px, pz, r)) && !linesAt(px, pz, 0.6).some((l) => l.s.kind >= LINE.cycleway); })) continue;
    best = { d, sign: [lx, lz] };
  }
  return best?.sign ?? null;
}

function underRoof(ring, roofs) {
  const xs = ring.filter((_, i) => i % 2 === 0), zs = ring.filter((_, i) => i % 2);
  const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const reach = Math.hypot(Math.max(...xs) - cx, Math.max(...zs) - cz);
  let best = null;
  for (const turn of [0, Math.PI / 2]) {
    const rot = axisOf(ring) + turn;
    const covered = (x, z) => [[-0.4, -2.5], [0.4, -2.5], [-0.4, 2.5], [0.4, 2.5]].every((p) => inRing(...at(x, z, rot, p), ring));
    for (const [lx, lz] of grid(-reach, reach, -reach, reach, 1)) {
      const [x, z] = at(cx, cz, rot, [lx, lz]);
      const off = Math.hypot(lx, lz);
      if (!covered(x, z)) continue;
      const y = groundAt(x, z);
      if (!island(x, z, rot, y, true)) continue;
      const more = [APART, -APART].filter((d) => { const [ix, iz] = at(x, z, rot, [d, 0]); return covered(ix, iz) && island(ix, iz, rot, y, true); });
      const score = more.length * 6 - off;
      if (best && score <= best.score) continue;
      const islands = [0, ...more].sort((a, b) => a - b);
      const sign = signFor(x, z, rot, y, roofs, islands);
      if (sign) best = { x, z, rot, islands, roof: 0, sign, score };
    }
  }
  return best;
}

function onOpenGround(ax, az, roofs) {
  const street = linesAt(ax, az, 24).filter((l) => l.s.kind >= LINE.service).sort((a, b) => a.d - b.d)[0];
  const first = street ? Math.atan2(street.ux, street.uz) : 0;
  const spots = grid(-MAX_MOVE, MAX_MOVE, -MAX_MOVE, MAX_MOVE, 2).filter(([a, b]) => Math.hypot(a, b) <= MAX_MOVE).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const [dx, dz] of spots) for (const rot of [first, first + Math.PI / 2]) {
    const [x, z] = [ax + dx, az + dz];
    if (!open(x, z)) continue;
    const y = groundAt(x, z);
    // Cheap things first; a way for cars has to pass close by
    if (blockedAt(x, z, y, 5) || !linesAt(x, z, 2.9).length && !linesAt(x, z, 14).some((l) => l.s.kind >= LINE.service && !l.s.deck)) continue;
    if (!island(x, z, rot, y, false) || !ROOF.every((p) => drivable(...at(x, z, rot, p), y, false))) continue;
    const sign = signFor(x, z, rot, y, roofs, [0]);
    if (sign) return { x, z, rot, islands: [0], roof: 1, sign };
  }
  return null;
}

/** `poznan`: only adds those of Poznań, all others stay as they are */
const ADD = POZNAN;
const out = ADD ? JSON.parse(fs.readFileSync(path.join(root, 'src/fuel/stations.json'), 'utf8')) : [], left = [];
let outside = 0, twice = 0, under = 0;
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;
// Outlines before points: where both are mapped the outline knows the middle better
const elements = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).elements.sort((a, b) => (a.type === 'node') - (b.type === 'node') || a.id - b.id);
for (const e of elements) {
  const [x, z] = lonLatToHall((e.center ?? e).lon, (e.center ?? e).lat);
  if (!open(x, z) || (ADD && !isPoznan(x))) { outside++; continue; }
  if (/^(private|no)$/.test(e.tags.access ?? '')) { left.push([e.id, 'private']); continue; }
  if (out.some((s) => Math.hypot(s[1] - x, s[2] - z) < 60)) { twice++; continue; }
  const roofs = roofsNear(x, z);
  const off = (r) => Math.hypot(r.reduce((c, v, i) => c + (i % 2 ? 0 : v), 0) / (r.length / 2) - x, r.reduce((c, v, i) => c + (i % 2 ? v : 0), 0) / (r.length / 2) - z);
  const spot = roofs.filter((r) => off(r) < 45).sort((a, b) => off(a) - off(b)).reduce((found, r) => found ?? underRoof(r, roofs), null) ?? onOpenGround(x, z, roofs);
  if (!spot) { left.push([e.id, `no clear place, ${roofs.length} roofs`, Math.round(x), Math.round(z)]); continue; }
  if (!spot.roof) under++;
  out.push([`osm-${e.id}`, round(spot.x, 1), round(spot.z, 1), round(spot.rot, 3), spot.islands, spot.roof, spot.sign.map((v) => round(v, 1))]);
}
out.sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
fs.writeFileSync(path.join(root, 'src/fuel/stations.json'), `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
for (const l of left) console.log('LEFT OUT', ...l);
console.log({ mapped: elements.length, outside, twice, stations: out.length, underMappedRoof: under, ownRoof: out.length - under, leftOut: left.length });
