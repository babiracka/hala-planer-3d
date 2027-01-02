/**
 * Street lamps -> public/lamps-city.bin (format: src/city/lampFormat.ts, read by src/city/lampPosts.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   node scripts/city/build-lamps.mjs wroclaw.v8        (after build-tiles.mjs and build-stops.mjs; needs Node 22.18+)
 *   node scripts/city/build-lamps.mjs poznan.v8 poznan        (those of Poznań -> public/lamps-poznan.bin; the map: regions.mjs)
 *
 * Lamps mapped in OpenStreetMap stand where they are; the other lit streets (lit=yes, or without the tag where there
 * are houses) get one every 34 m or so. Each is checked against the finished tiles: never on a street, a track, a
 * zebra, in a building or in water. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, encodeLamps, LAMP, LAMP_N, LAMP_SIZE } from '../../src/city/lampFormat.ts';
import { LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { POZNAN_REGIONS } from './street-segments.mjs';
import { blockedAt, deckAt, groundAt, housesNear, linesAt, root, tileOf, useRegions } from './street-tiles.mjs';

const { ways, points = [] } = v8.deserialize(fs.readFileSync(process.argv[2]));
const POZNAN = process.argv[3] === 'poznan';
if (POZNAN) useRegions(...POZNAN_REGIONS);
// Round the Rynek, Ostrów Tumski; in Poznań they have the same names
const OLD = POZNAN ? [[...lonLatToHall(16.934, 52.4082), 330], [...lonLatToHall(16.9485, 52.4115), 300]] : [[...lonLatToHall(17.0322, 51.1097), 480], [...lonLatToHall(17.0465, 51.1145), 330]];
const inOld = (x, z) => OLD.some(([a, b, r]) => Math.hypot(x - a, z - b) < r);

// --- the lamps so far --------------------------------------------------------
const lamps = [], cells = new Map(), C = 50, ck = (x, z) => Math.floor(x / C) * 65536 + Math.floor(z / C);
function around(x, z, fn) { for (const a of [-C, 0, C]) for (const b of [-C, 0, C]) for (const l of cells.get(ck(x + a, z + b)) ?? []) if (fn(l)) return true; return false; }
function add(x, z, y, yaw, kind) { const l = { x, z, y, yaw, kind }, k = ck(x, z); lamps.push(l); (cells.get(k) ?? cells.set(k, []).get(k)).push(l); }
// Stops of the fast travel (build-stops.mjs): a sign, or a shelter that may stand on either side of it
const STOPS = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8')), stops = new Map();
for (const [, , , p] of STOPS) for (let i = 0; i < p.length; i += 3) { const k = ck(p[i], p[i + 1]); (stops.get(k) ?? stops.set(k, []).get(k)).push([p[i], p[i + 1], p[i + 2] ? 4.6 : 1]); }
function byStop(x, z) { for (const a of [-C, 0, C]) for (const b of [-C, 0, C]) for (const [sx, sz, r] of stops.get(ck(x + a, z + b)) ?? []) if (Math.hypot(sx - x, sz - z) < r) return true; return false; }
const why = {};
/** Puts a lamp there if nothing is in the way. `road`: the street it lights, from linesAt */
function place(x, z, road, yaw, kind) {
  const ground = groundAt(x, z);
  let y = ground, bridge = false;
  if (road?.s.deck) {
    const deck = deckAt(x, z, road.y);
    if (deck !== null) y = deck;
    else if (road.y - ground > 1) { y = road.y - 0.5; bridge = true; } // on the outside of the parapet
  }
  const no = blockedAt(x, z, y, LAMP_SIZE[kind].height, bridge) || (byStop(x, z) && 'stop');
  if (no) { why[no] = (why[no] ?? 0) + 1; return false; }
  add(x, z, y, yaw, kind);
  return true;
}
const kindOf = (x, z, road) => (inOld(x, z) ? LAMP.old : road && road.s.kind >= LINE.secondary ? LAMP.tall : LAMP.street);

// --- mapped ones --------------------------------------------------------------
let mapped = 0, moved = 0;
for (const [lon, lat, tags] of points) {
  if (tags.highway !== 'street_lamp' || tags.disused === 'yes') continue;
  const [x, z] = lonLatToHall(lon, lat);
  if (!tileOf(x, z)) continue;
  const road = linesAt(x, z, 12).filter((l) => l.s.kind >= LINE.living).sort((a, b) => a.d - a.s.w / 2 - b.d + b.s.w / 2)[0];
  const kind = road ? kindOf(x, z, road) : LAMP.old; // in parks and squares: the low ones
  if (around(x, z, (l) => Math.hypot(l.x - x, l.z - z) < 3)) continue; // several on one post
  if (!road) { if (place(x, z, null, 0, kind)) mapped++; continue; }
  // Which side of the axis, and from there towards the street
  const t = tileOf(x, z), side = (x - t.ox - road.s.ax) * -road.uz + (z - t.oz - road.s.az) * road.ux >= 0 ? 1 : -1;
  const [nx, nz] = [-road.uz * side, road.ux * side], yaw = Math.atan2(-nx, -nz), out = Math.max(0, road.s.w / 2 + 0.7 - road.d);
  let done = false;
  for (const s of [0, 1.5, -1.5, 3, -3, 5, -5]) for (const o of [0, 0.8]) if (!done && place(x + nx * (out + o) + road.ux * s, z + nz * (out + o) + road.uz * s, road, yaw, kind)) { done = true; mapped++; if (out + o > 0 || s) moved++; }
}

// --- streets that are lit ------------------------------------------------------
const CLASS = { motorway: LINE.motorway, trunk: LINE.trunk, primary: LINE.primary, secondary: LINE.secondary, tertiary: LINE.tertiary, residential: LINE.residential, unclassified: LINE.residential, road: LINE.residential, busway: LINE.residential, living_street: LINE.living, pedestrian: LINE.living, service: LINE.service };
const streets = [];
for (const w of ways) {
  const t = w.tags, cls = CLASS[(t.highway ?? '').replace('_link', '')];
  if (cls === undefined || t.area === 'yes' || t.tunnel === 'yes' || t.tunnel === 'building_passage' || t.indoor === 'yes' || t.lit === 'no' || t.lit === 'disused') continue;
  if (!t.lit && (cls === LINE.service || cls >= LINE.trunk)) continue;
  if (cls === LINE.service && ['parking_aisle', 'driveway', 'drive-through'].includes(t.service)) continue;
  const p = [];
  for (let i = 0; i < w.ll.length; i += 2) p.push(lonLatToHall(w.ll[i], w.ll[i + 1]));
  streets.push({ p, cls, lit: !!t.lit, one: t.oneway === 'yes' || t.junction === 'roundabout', name: `${t.name ?? ''}|${cls}|${t.oneway === 'yes'}` });
}
streets.sort((a, b) => b.cls - a.cls);
// Put together end to end, as long as the name stays the same and the way goes on more or less straight
const ends = new Map(), ek = (q) => `${q[0].toFixed(2)},${q[1].toFixed(2)}`;
for (const s of streets) for (const q of [s.p[0], s.p.at(-1)]) (ends.get(ek(q)) ?? ends.set(ek(q), []).get(ek(q))).push(s);
const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
function grow(chain) { // onwards from its end
  for (;;) {
    const last = chain.at(-1).p, e = last.at(-1), h = heading(last.at(-2), e);
    let best = null, off = 0.9;
    for (const s of ends.get(ek(e)) ?? []) {
      if (s.used || s.name !== chain[0].name) continue;
      for (const back of [false, true]) {
        const p = back ? [...s.p].reverse() : s.p;
        if (ek(p[0]) !== ek(e) || (back && s.one)) continue;
        const a = Math.abs(Math.atan2(Math.sin(heading(p[0], p[1]) - h), Math.cos(heading(p[0], p[1]) - h)));
        if (a < off) { off = a; best = { s, p }; }
      }
    }
    if (!best) return;
    best.s.used = true;
    chain.push({ ...best.s, p: best.p });
  }
}
const chains = [];
for (const s of streets) {
  if (s.used) continue;
  s.used = true;
  const chain = [s];
  grow(chain);
  if (!s.one) { // and the other way
    const rev = [{ ...s, p: [...s.p].reverse() }];
    grow(rev);
    chain.unshift(...rev.slice(1).reverse().map((q) => ({ ...q, p: [...q.p].reverse() })));
  }
  chains.push(chain);
}
const STEP = 2;
let filled = 0, dark = 0;
for (const chain of chains) {
  const since = { 1: 1e9, [-1]: 1e9 }; // metres since the last lamp on either side; right is +1
  let left = 0;
  for (const { p, lit, one, cls } of chain) for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], len = Math.hypot(p[i][0] - ax, p[i][1] - az);
    if (len < 0.01) continue;
    const [ux, uz] = [(p[i][0] - ax) / len, (p[i][1] - az) / len];
    let s = left;
    for (; s < len; s += STEP) {
      since[1] += STEP; since[-1] += STEP;
      const [x, z] = [ax + ux * s, az + uz * s];
      const old = inOld(x, z), every = old ? 26 : cls >= LINE.secondary ? 38 : 34;
      if (Math.max(since[1], since[-1]) < every) continue;
      if (!tileOf(x, z)) continue;
      const road = linesAt(x, z, 0).filter((l) => l.d < 1.2 && l.s.kind >= LINE.service && Math.abs(l.ux * ux + l.uz * uz) > 0.95).sort((a, b) => a.d - b.d)[0];
      if (!road) continue;
      const w = road.s.w, both = !one && w >= 9;
      for (const side of [1, -1]) {
        // One row on the right, wide streets have two, set off against each other
        if (since[side] < every || since[-side] < every * (both ? 0.45 : 1)) continue;
        if (!lit && housesNear(x, z) < 2) { dark++; continue; }
        const kind = kindOf(x, z, road), [nx, nz] = [-uz * side, ux * side];
        const near = around(x, z, (l) => {
          const [dx, dz] = [l.x - x, l.z - z], along = Math.abs(dx * ux + dz * uz), off = dx * nx + dz * nz;
          return Math.hypot(dx, dz) < every * 0.4 || (along < every * 0.72 && off > (both ? 0 : -w / 2 - 3) && off < w / 2 + 6);
        });
        if (near) continue;
        for (const o of road.s.deck && road.y - groundAt(x, z) > 1 ? [0.25, 0.8] : [0.8, 0.5, 1.3, 2, 2.8, 3.8]) {
          const [px, pz] = [x + nx * (w / 2 + o), z + nz * (w / 2 + o)];
          if (!place(px, pz, road, Math.atan2(-nx, -nz), kind)) continue;
          filled++; since[side] = 0;
          break;
        }
      }
    }
    left = s - len;
  }
}

// --- write, read back and check ---------------------------------------------------
const tiles = new Map();
for (const l of lamps) { const k = `${Math.floor(l.x / T)}_${Math.floor(l.z / T)}`; (tiles.get(k) ?? tiles.set(k, []).get(k)).push(l.x, l.z, l.y, l.yaw, l.kind); }
const data = encodeLamps(tiles), file = path.join(root, POZNAN ? 'public/lamps-poznan.bin' : 'public/lamps-city.bin');
fs.writeFileSync(file, data);
const kinds = [0, 0, 0];
let most = 0;
for (const l of decodeLamps(data.buffer).values()) { most = Math.max(most, l.length / LAMP_N); for (let i = 0; i < l.length; i += LAMP_N) kinds[l[i + 4]]++; }
console.log({ mapped, moved, filled, kinds, tiles: tiles.size, mostInOneTile: most, kB: Math.round(data.length / 1000), chains: chains.length, refused: why });
