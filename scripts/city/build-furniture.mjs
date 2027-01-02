/**
 * Benches and litter bins -> public/furniture-city.bin (format of the lamps: src/city/lampFormat.ts; kinds:
 * src/city/furniture.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   node scripts/city/build-furniture.mjs wroclaw.v8 (or: poznan.v8 poznan)        (after build-lamps.mjs and build-signals.mjs; needs Node 22.18+)
 *   node scripts/city/check-lamps.mjs furniture-city.bin
 *
 * Those mapped in OpenStreetMap stand where they are, moved to the edge of the path they are on. A few are added where
 * the map has none: along paths in parks, at stops, and a bin to a bench that has none near. Each is checked against
 * the finished tiles, the lamps, the traffic lights and the stops. Data © OpenStreetMap contributors, ODbL.
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, encodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { blockedAt, groundAt, inRing, linesAt, root, tileOf } from './street-tiles.mjs';
import { cityFile, isPoznan, POZNAN } from './which-city.mjs';

const KIND = { bench: 0, backless: 1, concrete: 2, bin: 3, stoneBin: 4 }; // as in src/city/furniture.ts
const { ways, furniture } = v8.deserialize(fs.readFileSync(process.argv[2]));
const pub = (f) => { const b = fs.readFileSync(path.join(root, 'public', f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

// --- what stands there already ---------------------------------------------------
const C = 50, ck = (x, z) => Math.floor(x / C) * 65536 + Math.floor(z / C);
class Cells {
  map = new Map();
  add(x, z, r, more) { const k = ck(x, z), o = { x, z, r, ...more }; (this.map.get(k) ?? this.map.set(k, []).get(k)).push(o); return o; }
  some(x, z, reach, fn) { for (let a = Math.floor((x - reach) / C); a <= Math.floor((x + reach) / C); a++) for (let b = Math.floor((z - reach) / C); b <= Math.floor((z + reach) / C); b++) for (const o of this.map.get(a * 65536 + b) ?? []) if (Math.hypot(o.x - x, o.z - z) < reach && fn(o)) return true; return false; }
}
const fixed = new Cells(), placed = new Cells(), all = [];
for (const l of decodeLamps(pub(cityFile('lamps-city.bin'))).values()) for (let i = 0; i < l.length; i += LAMP_N) fixed.add(l[i], l[i + 1], 0.55);
for (const [x, z] of JSON.parse(fs.readFileSync(path.join(root, 'public', cityFile('signals-city.json')), 'utf8')).heads) fixed.add(x, z, 0.6);
const stops = JSON.parse(fs.readFileSync(path.join(root, 'src/travel/stops.json'), 'utf8')).flatMap(([, , , p]) => Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3))).filter(([x]) => isPoznan(x) === POZNAN);
for (const [x, z, roof] of stops) fixed.add(x, z, roof ? 4.6 : 0.9); // the shelter may stand on either side of the sign

const why = {}, isBench = (k) => k < KIND.bin;
const benchNear = (x, z, r) => placed.some(x, z, r, (o) => isBench(o.kind)), binNear = (x, z, r) => placed.some(x, z, r, (o) => !isBench(o.kind));
/** Free width of a path to be left on either side of its axis */
const clear = (s) => (s.kind >= LINE.track ? s.w / 2 + 0.6 : s.kind === LINE.cycleway ? s.w / 2 + 0.4 : Math.min(s.w / 2 - 0.1, 1.6));

function obstacle(x, z, yaw, kind) {
  // A bench reaches 0.9 m to either side, across the way it faces
  for (const e of isBench(kind) ? [0, 0.85, -0.85] : [0]) {
    const [px, pz] = [x + Math.cos(yaw) * e, z - Math.sin(yaw) * e];
    const no = blockedAt(px, pz, groundAt(px, pz), 1);
    if (no) return no;
    for (const l of linesAt(px, pz, 1)) {
      if (l.s.deck) return 'bridge';
      if (l.s.kind >= LINE.path && l.d < clear(l.s) - 0.02) return 'path';
    }
    if (fixed.some(px, pz, 5, (o) => Math.hypot(o.x - px, o.z - pz) < o.r)) return 'post or stop';
  }
  if (placed.some(x, z, 2.5, (o) => Math.hypot(o.x - x, o.z - z) < (isBench(kind) && isBench(o.kind) ? 1.95 : isBench(kind) || isBench(o.kind) ? 1.25 : 1))) return 'another';
  return '';
}
function put(x, z, yaw, kind) {
  const no = obstacle(x, z, yaw, kind);
  if (no) return no;
  all.push(placed.add(x, z, 0, { yaw, kind, y: groundAt(x, z) }));
  return '';
}
/** At the edge of the nearest path, facing it, unless `face` is known; tries a few steps along it. '' = done */
function settle(x, z, kind, face, steps = [0, 0.8, -0.8, 1.6, -1.6, 3, -3]) {
  const l = linesAt(x, z, 14).filter((q) => q.s.kind >= LINE.path && !q.s.deck).sort((a, b) => a.d - a.s.w / 2 - b.d + b.s.w / 2)[0];
  if (!l) return put(x, z, face ?? 0, kind);
  const t = tileOf(x, z), side = (x - t.ox - l.s.ax) * -l.uz + (z - t.oz - l.s.az) * l.ux >= 0 ? 1 : -1;
  let first = '';
  for (const o of [0, 0.5, 1]) for (const s of steps) for (const w of o || l.d > l.s.w / 2 ? [side] : [side, -side]) {
    const [nx, nz] = [-l.uz * w, l.ux * w], out = w === side ? Math.max(0, clear(l.s) - l.d) + o : l.d + clear(l.s);
    const no = put(x + nx * out + l.ux * s, z + nz * out + l.uz * s, face ?? Math.atan2(-nx, -nz), kind);
    if (!no) return '';
    first ||= no;
  }
  return first;
}
const count = { benches: 0, bins: 0, parkBenches: 0, stopBenches: 0, stopBins: 0, benchBins: 0 };
const tally = (what, no) => { if (no) { const k = `${what}: ${no}`; why[k] = (why[k] ?? 0) + 1; } else count[what]++; };

// --- mapped ones -------------------------------------------------------------------
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** direction=* is the way one looks when sitting there */
function facing(lon, lat, d) {
  const deg = POINTS.includes(d) ? POINTS.indexOf(d) * 22.5 : d?.trim() ? Number(d) : NaN;
  if (!Number.isFinite(deg)) return undefined;
  const [x, z] = lonLatToHall(lon, lat), a = (deg * Math.PI) / 180, [p, q] = lonLatToHall(lon + (Math.sin(a) * 1e-4) / Math.cos((lat * Math.PI) / 180), lat + Math.cos(a) * 1e-4);
  return Math.atan2(p - x, q - z);
}
const pick = (x, z) => Math.abs(Math.round(x * 7) * 31 + Math.round(z * 7) * 17) % 10; // the same every time
const RYNEK = POZNAN ? lonLatToHall(16.934, 52.4082) : lonLatToHall(17.0322, 51.1097), inOld = (x, z) => Math.hypot(x - RYNEK[0], z - RYNEK[1]) < 480;
const HARD = /concrete|stone|granite/;
const benchKind = (x, z, t = {}) => (HARD.test(t.material ?? '') ? KIND.concrete : t.backrest === 'no' ? KIND.backless : t.backrest || pick(x, z) < 7 ? KIND.bench : KIND.backless);
const binKind = (x, z, t = {}) => (HARD.test(t.material ?? '') || (!t.material && inOld(x, z)) ? KIND.stoneBin : KIND.bin);
const mapped = furniture.map(([lon, lat, tags]) => ({ lon, lat, tags }));
for (const w of ways) if (w.tags.amenity === 'bench') { const n = w.ll.length / 2; let [lon, lat] = [0, 0]; for (let i = 0; i < w.ll.length; i += 2) { lon += w.ll[i] / n; lat += w.ll[i + 1] / n; } mapped.push({ lon, lat, tags: w.tags }); }
for (const what of ['bench', 'waste_basket']) for (const { lon, lat, tags } of mapped) {
  if (tags.amenity !== what || tags.indoor === 'yes' || (Number(tags.level) || 0) !== 0) continue;
  const [x, z] = lonLatToHall(lon, lat);
  if (!tileOf(x, z)) continue;
  if (what === 'bench') tally('benches', settle(x, z, benchKind(x, z, tags), facing(lon, lat, tags.direction)));
  else tally('bins', settle(x, z, binKind(x, z, tags)));
}

// --- added ones ----------------------------------------------------------------------
// Parks: a bench along the paths where there is none far and wide
const parks = [];
for (const w of ways) if (w.closed && w.tags.leisure === 'park') {
  const r = [];
  for (let i = 0; i < w.ll.length; i += 2) r.push(...lonLatToHall(w.ll[i], w.ll[i + 1]));
  const xs = r.filter((_, i) => !(i & 1)), zs = r.filter((_, i) => i & 1);
  parks.push({ r, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
}
const inPark = (x, z) => parks.some((p) => x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1 && inRing(x, z, p.r));
for (const w of ways) {
  if (!['footway', 'path', 'pedestrian'].includes(w.tags.highway) || w.tags.footway || w.tags.area === 'yes') continue;
  for (let i = 2; i < w.ll.length; i += 2) {
    const [ax, az] = lonLatToHall(w.ll[i - 2], w.ll[i - 1]), [bx, bz] = lonLatToHall(w.ll[i], w.ll[i + 1]), len = Math.hypot(bx - ax, bz - az);
    for (let s = 6; s < len; s += 12) {
      const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
      if (!inPark(x, z) || !tileOf(x, z) || benchNear(x, z, 75)) continue;
      tally('parkBenches', settle(x, z, benchKind(x, z)));
    }
  }
}
// Stops: a bin, and a bench where there is only a sign (a shelter has its own)
for (const [x, z, roof] of stops) {
  if (!tileOf(x, z)) continue;
  const steps = roof ? [5.2, -5.2, 6.2, -6.2] : [1.6, -1.6, 2.6, -2.6];
  if (!binNear(x, z, 20)) tally('stopBins', settle(x, z, binKind(x, z), undefined, steps));
  if (!roof && !benchNear(x, z, 25)) tally('stopBenches', settle(x, z, KIND.backless, undefined, [3.6, -3.6, 5, -5]));
}
// A bin next to a bench
for (const b of all.filter((o) => isBench(o.kind))) {
  if (binNear(b.x, b.z, 45)) continue;
  let no = '';
  for (const e of [1.35, -1.35, 1.8, -1.8]) { no = put(b.x + Math.cos(b.yaw) * e, b.z - Math.sin(b.yaw) * e, b.yaw, binKind(b.x, b.z)); if (!no) break; }
  tally('benchBins', no);
}

// --- write ----------------------------------------------------------------------------
const tiles = new Map(), kinds = [0, 0, 0, 0, 0];
for (const l of all) { const k = `${Math.floor(l.x / T)}_${Math.floor(l.z / T)}`; (tiles.get(k) ?? tiles.set(k, []).get(k)).push(l.x, l.z, l.y, l.yaw, l.kind); kinds[l.kind]++; }
const data = encodeLamps(tiles);
fs.writeFileSync(path.join(root, 'public', cityFile('furniture-city.bin')), data);
console.log({ mapped: mapped.length, count, kinds, all: all.length, nearRynek: all.filter((o) => inOld(o.x, o.z)).length, tiles: tiles.size, kB: Math.round(data.length / 1000), refused: why });
