/**
 * OpenStreetMap -> binary city tiles in public/city (format: src/city/tileFormat.ts).
 *
 *   node scripts/city/osm-extract.mjs dolnoslaskie.osm.pbf wroclaw.v8
 *   node scripts/city/build-tiles.mjs wroclaw.v8 nmt-folder public/city [--slice]     (nmt: see heights.mjs)
 *
 * Covers Wrocław within its administrative limits, the surroundings of the hall and a corridor along the
 * way there, and Siechnice with Radwanice, Święta Katarzyna and the roads to them. `--slice` writes only the
 * corridor and the centre. Existing tiles come out byte for byte from the same input, but without the colours of
 * the aerial photo: build into another folder, copy, and run `aerial.mjs apply` (samples: see there). Needs Node 22.18+ (imports .ts directly).
 * With `--region poznan` or `--region trasa` it builds that region instead, see regions.mjs.
 * Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import * as hall from '../../src/city/bounds.ts';
import { AREA, B_GABLE, B_HIDDEN, B_PYRAMID, B_RAISED, B_SHELL, BUILDING, BUMP, encodeTile, HEIGHT_N, HEIGHT_STEP, L_BRIDGE, L_CROSSING, L_KERB, L_MARKED, L_ONEWAY, L_SIGNALS, LINE, PAVE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { raiseBridges } from './decks.mjs';
import { buildGrid, loadTerrain } from './heights.mjs';
import { loadRegion } from './regions.mjs';
import { buildGraph, route } from './route.mjs';

const [, , input, nmtDir, outDir, ...opts] = process.argv;
const SLICE = opts.includes('--slice');
/** null = Wrocław */
const region = opts.includes('--region') ? await loadRegion(opts[opts.indexOf('--region') + 1], outDir) : null;
const { isOnSite, SITE_RECTS } = region ?? hall;
const T = TILE_SIZE;
const WROCLAW = 451516; // boundary relation
const RYNEK = region?.centre ?? lonLatToHall(17.0322, 51.1097);
const GATE = [43, 100];
/** The town and villages east of the hall: boundary relations, and the centres its roads lead to */
const EAST = [3049638, 4197583, 6374586, 6374575]; // Siechnice, Radwanice, Święta Katarzyna, Iwiny
const EAST_CENTRES = [[-834, -5363], [-1837, -3068], [369, -3525]]; // the first three of them
/** Where the terrain grid and the reach of cars (CITY_BOUNDS) end */
const EAST_LIMIT = { i: 2, j: -17 };

console.time('read');
let { ways, rels, trees, calming = [] } = v8.deserialize(fs.readFileSync(input));
const byId = new Map(ways.map((w) => [w.id, w]));
console.timeEnd('read');

// --- geometry ---------------------------------------------------------------
const project = (ll) => { const out = new Array(ll.length); for (let i = 0; i < ll.length; i += 2) { const p = lonLatToHall(ll[i], ll[i + 1]); out[i] = p[0]; out[i + 1] = p[1]; } return out; };
const area2 = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a; };
const areaOf = (r) => Math.abs(area2(r)) / 2;
const bbox = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; };
const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const segDist2 = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0; return (px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2; };

/** Douglas-Peucker on an open line */
function simplify(p, tol) {
  const n = p.length / 2, keep = new Uint8Array(n), stack = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop();
    let m = -1, best = tol * tol;
    for (let i = a + 1; i < b; i++) { const d = segDist2(p[i * 2], p[i * 2 + 1], p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1]); if (d > best) { best = d; m = i; } }
    if (m > 0) { keep[m] = 1; stack.push([a, m], [m, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}
/** The same for a ring without its closing point: cut at the point farthest from the first one */
function simplifyRing(r, tol) {
  const n = r.length / 2;
  if (n < 4) return r;
  let f = 0, best = -1;
  for (let i = 1; i < n; i++) { const d = (r[i * 2] - r[0]) ** 2 + (r[i * 2 + 1] - r[1]) ** 2; if (d > best) { best = d; f = i; } }
  const a = simplify(r.slice(0, f * 2 + 2), tol), b = simplify([...r.slice(f * 2), r[0], r[1]], tol);
  const out = [...a, ...b.slice(2, -2)];
  // The start point itself may lie on a straight wall
  if (out.length > 8 && segDist2(out[0], out[1], out.at(-2), out.at(-1), out[2], out[3]) < tol * tol) out.splice(0, 2);
  return out;
}
const openRing = (r) => (r.length > 4 && Math.abs(r[0] - r.at(-2)) < 1e-6 && Math.abs(r[1] - r.at(-1)) < 1e-6 ? r.slice(0, -2) : r);

/** Sutherland-Hodgman against a rectangle */
function clipRing(r, [x0, z0, x1, z1]) {
  for (const [ax, lim, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const a = (r[j + ax] - lim) * sign, b = (r[i + ax] - lim) * sign;
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push(r[j] + (r[i] - r[j]) * t, r[j + 1] + (r[i + 1] - r[j + 1]) * t); }
      if (b >= 0) out.push(r[i], r[i + 1]);
    }
    r = out;
    if (r.length < 6) return null;
  }
  return r;
}
/** Parameter interval of segment a-b inside a rectangle, or null */
function clipSeg(ax, az, bx, bz, [x0, z0, x1, z1]) {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, x0, x1], [az, bz - az, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return null; continue; }
    const a = (lo - p) / d, b = (hi - p) / d;
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 < t1 ? [t0, t1] : null;
}
/** Points every 150 m at most: a tile stores whole segments, and its coordinates reach only 650 m */
function densify(p, step = 150) {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const n = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / step);
    for (let k = 1; k <= n; k++) out.push(p[i - 2] + ((p[i] - p[i - 2]) * k) / n, p[i - 1] + ((p[i + 1] - p[i - 1]) * k) / n);
  }
  return out;
}
/** Remove the parts of a line that lie on the hall's own map or the circuit */
function cutSite(p) {
  const out = [];
  let cur = null;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
    let free = [[0, 1]];
    for (const r of SITE_RECTS) {
      const c = clipSeg(ax, az, bx, bz, r);
      if (c) free = free.flatMap(([a, b]) => [[a, Math.min(b, c[0])], [Math.max(a, c[1]), b]].filter(([u, v]) => v - u > 1e-6));
    }
    for (const [a, b] of free) {
      if (!cur || a > 0) { if (cur) out.push(cur); cur = [ax + (bx - ax) * a, az + (bz - az) * a]; }
      cur.push(ax + (bx - ax) * b, az + (bz - az) * b);
      if (b < 1) { out.push(cur); cur = null; }
    }
    if (!free.length && cur) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}

/** Closed rings of a multipolygon relation, [{ outer, holes }] in hall metres */
let brokenRings = 0;
function assemble(rel) {
  const join = (role) => {
    const segs = rel.members.filter((m) => (role === 'inner') === (m[1] === 'inner')).map((m) => byId.get(m[0])).filter(Boolean).map((w) => Array.from(w.ll));
    const rings = [];
    while (segs.length) {
      let cur = segs.pop();
      const closed = () => cur[0] === cur.at(-2) && cur[1] === cur.at(-1);
      while (!closed()) {
        const x = cur.at(-2), y = cur.at(-1);
        const i = segs.findIndex((s) => (s[0] === x && s[1] === y) || (s.at(-2) === x && s.at(-1) === y));
        if (i < 0) break;
        let s = segs.splice(i, 1)[0];
        if (s[0] !== x || s[1] !== y) { const q = []; for (let k = s.length - 2; k >= 0; k -= 2) q.push(s[k], s[k + 1]); s = q; }
        cur = cur.concat(s.slice(2));
      }
      if (closed() && cur.length >= 8) rings.push(openRing(project(cur))); else brokenRings++;
    }
    return rings;
  };
  const outer = join('outer').map((r) => ({ outer: r, holes: [] }));
  for (const h of join('inner')) { const o = outer.find((q) => inRing(h[0], h[1], q.outer) || inRing(h[2], h[3], q.outer)); if (o) o.holes.push(h); }
  return outer;
}

const cell = (x, z, s) => `${Math.floor(x / s)},${Math.floor(z / s)}`;

// --- classification ---------------------------------------------------------
function areaKind(t) {
  if (t['area:highway'] || t.building) return -1;
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.waterway === 'dock' || t.landuse === 'basin' || t.landuse === 'reservoir') return t.covered === 'yes' || t.intermittent === 'yes' ? -1 : AREA.water;
  if (t.man_made === 'bridge') return -1; // drawn from its roads
  if (t.amenity === 'parking') return !t.parking || t.parking === 'surface' ? AREA.parking : -1;
  if ((t.highway === 'pedestrian' || t.highway === 'footway' || t.highway === 'service' || t.place === 'square') && (t.area === 'yes' || t.type === 'multipolygon' || t.place)) return t.highway === 'service' ? AREA.parking : AREA.plaza;
  const l = t.landuse, n = t.natural, e = t.leisure;
  if (e === 'pitch' || e === 'track') return AREA.pitch;
  if (e === 'playground' || n === 'sand' || n === 'beach' || l === 'quarry') return AREA.sand;
  if (l === 'forest' || n === 'wood') return AREA.wood;
  if (n === 'scrub' || n === 'heath' || n === 'shrubbery') return AREA.scrub;
  if (l === 'grass' || l === 'meadow' || l === 'village_green' || n === 'grassland' || l === 'greenfield' || l === 'flowerbed') return AREA.grass;
  if (e === 'park' || e === 'garden' || e === 'golf_course' || l === 'cemetery' || l === 'allotments' || l === 'recreation_ground' || t.amenity === 'grave_yard') return AREA.park;
  if (n === 'wetland') return AREA.wetland;
  if (l === 'farmland' || l === 'orchard' || l === 'farmyard' || l === 'plant_nursery') return AREA.farmland;
  if (['industrial', 'commercial', 'retail', 'education', 'construction', 'garages', 'railway', 'brownfield', 'depot', 'port', 'military'].includes(l) || t.amenity === 'hospital' || t.amenity === 'university') return AREA.built;
  if (l === 'residential') return AREA.residential;
  return -1;
}

const ROADS = { motorway: LINE.motorway, trunk: LINE.trunk, primary: LINE.primary, secondary: LINE.secondary, tertiary: LINE.tertiary, residential: LINE.residential, unclassified: LINE.residential, road: LINE.residential, busway: LINE.residential, living_street: LINE.living, service: LINE.service, track: LINE.track, cycleway: LINE.cycleway, footway: LINE.footway, pedestrian: LINE.living, steps: LINE.footway, path: LINE.path, bridleway: LINE.path };
const WIDTH = { [LINE.motorway]: 11, [LINE.trunk]: 8, [LINE.primary]: 7.5, [LINE.secondary]: 7, [LINE.tertiary]: 6.6, [LINE.residential]: 5.6, [LINE.living]: 5, [LINE.service]: 3.6, [LINE.track]: 2.8, [LINE.cycleway]: 2.2, [LINE.footway]: 2, [LINE.path]: 1.4 };
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
function paveOf(t, kind) {
  const s = (t.surface ?? '').split(':')[0];
  if (['sett', 'cobblestone', 'unhewn_cobblestone'].includes(s)) return PAVE.setts;
  if (['paving_stones', 'bricks', 'grass_paver'].includes(s) || (s === 'paved' && kind === LINE.footway)) return PAVE.pavers;
  if (['concrete', 'metal', 'wood'].includes(s)) return PAVE.concrete;
  if (['dirt', 'ground', 'gravel', 'fine_gravel', 'compacted', 'unpaved', 'sand', 'earth', 'pebblestone', 'mud', 'grass'].includes(s)) return PAVE.gravel;
  if (s) return PAVE.asphalt;
  return kind === LINE.track || kind === LINE.path ? PAVE.gravel : kind === LINE.footway ? PAVE.pavers : PAVE.asphalt;
}
function lineOf(t) {
  if (t.railway && !t.highway) {
    if (t.tunnel === 'yes') return null;
    if (t.railway === 'rail' || t.railway === 'light_rail') return { kind: LINE.rail, pave: PAVE.gravel, flags: 0, width: 3.4 };
    if (t.railway === 'tram') return { kind: LINE.tram, pave: PAVE.asphalt, flags: 0, width: 2.4 };
    return null;
  }
  if (t.waterway && !t.highway) {
    if (t.tunnel || !['river', 'canal', 'stream'].includes(t.waterway)) return null;
    return { kind: LINE.stream, pave: 0, flags: 0, width: Math.min(8, num(t.width) || (t.waterway === 'stream' ? 1.6 : 4)) };
  }
  const link = /_link$/.test(t.highway ?? ''), kind = ROADS[(t.highway ?? '').replace('_link', '')];
  // Tunnels under other streets: src/city/underpass.ts
  if (kind === undefined || t.area === 'yes' || (t.tunnel === 'yes' && num(t.layer) < 0) || num(t.level) > 0 || t.indoor === 'yes') return null;
  const one = t.oneway === 'yes' || t.junction === 'roundabout', lanes = num(t.lanes);
  let width = link ? 4.6 : WIDTH[kind];
  if (kind >= LINE.residential) {
    if (lanes) width = Math.max(link ? 4.2 : 4.6, lanes * (kind >= LINE.trunk ? 3.7 : 3.2) + (kind === LINE.motorway ? 3 : 0.4));
    else if (one && !link) width = Math.min(width, 6);
  }
  const tagged = num(t.width);
  if (tagged > 0.8 && tagged < 25) width = tagged;
  const two = !one && kind >= LINE.tertiary;
  const zebra = t.footway === 'crossing' && t.crossing !== 'unmarked' && t.crossing !== 'no' && t['crossing:markings'] !== 'no';
  return { kind, pave: paveOf(t, kind), width: Math.min(24, width), flags: (one ? L_ONEWAY : 0) | (two || (one && lanes > 1 && kind >= LINE.tertiary) ? L_MARKED : 0) | (t.bridge && t.bridge !== 'no' ? L_BRIDGE : 0) | (zebra ? L_CROSSING : 0) | (zebra && t.crossing === 'traffic_signals' ? L_SIGNALS : 0) };
}

const B_KIND = { house: 'house', detached: 'house', semidetached_house: 'house', terrace: 'house', farm: 'house', bungalow: 'house', villa: 'house', garage: 'garage', garages: 'garage', shed: 'garage', outbuilding: 'garage', allotment_house: 'garage', greenhouse: 'garage', carport: 'garage', hut: 'garage', kiosk: 'garage', service: 'garage', cabin: 'garage', industrial: 'industrial', warehouse: 'industrial', hangar: 'industrial', retail: 'industrial', supermarket: 'industrial', manufacture: 'industrial', barn: 'industrial', transportation: 'industrial', office: 'office', commercial: 'office', church: 'church', cathedral: 'church', chapel: 'church', school: 'public', university: 'public', hospital: 'public', kindergarten: 'public', public: 'public', civic: 'public', government: 'public', college: 'public', townhall: 'public', train_station: 'public', dormitory: 'block', hotel: 'block' };
const B_HEIGHT = { house: 6.5, garage: 2.7, industrial: 7, office: 13, church: 16, public: 10, block: 14, tenement: 15 };

function heightTag(t) {
  const h = num(t.height), l = num(t['building:levels']);
  if (h >= 2 && h < 260) return h;
  return l > 0 && l < 60 ? l * 3.1 + 0.8 : 0;
}

// --- collect ----------------------------------------------------------------
console.time('features');
const areas = [], lines = [], decks = [], roadWays = [], buildings = [], parts = [];
const NAMED = { white: 'f2f2ee', grey: '8c8c8c', gray: '8c8c8c', black: '333333', red: 'a5402f', brown: '7a5238', yellow: 'd9c37a', orange: 'c9783f', green: '6f9478', blue: '6480a8', beige: 'd9ccb0', silver: 'b8bcc0', maroon: '703030' };
/** Colour tag -> RGB565 */
function rgb565(c) {
  if (!c) return 0;
  let h = NAMED[c.toLowerCase()] ?? c.replace('#', '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = [...h].map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return 0;
  const v = parseInt(h, 16);
  return Math.max(1, ((v >> 19) << 11) | (((v >> 10) & 63) << 5) | ((v >> 3) & 31));
}
let skippedTiny = 0;
function addBuilding(t, outer, holes, id, part = false) {
  if (t.building === 'no' || t.location === 'underground' || num(t.layer) < 0) return;
  const size = areaOf(outer);
  if (size < 6) { skippedTiny++; return; }
  outer = simplifyRing(outer, 0.15);
  if (areaOf(outer) < 6 || outer.length < 6) { skippedTiny++; return; }
  const c = bbox(outer), cx = (c[0] + c[2]) / 2, cz = (c[1] + c[3]) / 2;
  if (isOnSite(cx, cz)) return;
  if (part && !heightTag(t)) return;
  (part ? parts : buildings).push({ id, part, t, outer, holes: holes.map((h) => simplifyRing(h, 0.15)).filter((h) => areaOf(h) > 6), size, cx, cz, box: c, h: heightTag(t) });
}
const addArea = (t, outer, holes) => {
  const kind = areaKind(t);
  if (kind < 0) return;
  const a = areaOf(outer);
  if (a < 25) return;
  const tol = kind === AREA.water || kind === AREA.bridge || kind === AREA.plaza ? 0.25 : 0.5;
  areas.push({ kind, a, outer: simplifyRing(outer, tol), holes: holes.map((h) => simplifyRing(h, tol)).filter((h) => areaOf(h) > 12) });
};
// Speed bumps: tagged on a point of a street, on a short piece of one, or on the raised footway that crosses it
const CALM = { bump: BUMP.bump, hump: BUMP.hump, table: BUMP.table, cushion: BUMP.cushion, rumble_strip: BUMP.rumble, mini_bumps: BUMP.rumble };
const BUMP_LENGTH = { [BUMP.bump]: 0.9, [BUMP.hump]: 3, [BUMP.table]: 5, [BUMP.cushion]: 2.2, [BUMP.rumble]: 1.6 };
const calmAt = new Map(calming.filter((c) => CALM[c[2]] !== undefined).map((c) => [`${c[0]},${c[1]}`, CALM[c[2]]]));
for (const w of ways) if (w.tags.traffic_calming === 'table' && ['footway', 'cycleway', 'path'].includes(w.tags.highway)) for (let i = 0; i < w.ll.length; i += 2) { const k = `${w.ll[i]},${w.ll[i + 1]}`; if (!calmAt.has(k)) calmAt.set(k, BUMP.table); }
const bumps = [];
function addBumps(t, l, ll, pts) {
  if (l.kind < LINE.service || l.flags & L_BRIDGE) return;
  const add = (x, z, dx, dz, kind, length, name) => {
    if (isOnSite(x, z)) return;
    const b = { x, z, dir: (Math.atan2(dz, dx) + Math.PI * 2) % Math.PI, half: l.width / 2, length, kind, name };
    const twin = bumps.findIndex((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 25); // a point where two streets meet, or mapped twice
    if (twin < 0) bumps.push(b); else if (bumps[twin].half < b.half) bumps[twin] = b;
  };
  const last = pts.length - 2, whole = CALM[t.traffic_calming];
  if (whole !== undefined) {
    const length = lengthOf(pts);
    if (length < 25) add((pts[0] + pts[last]) / 2, (pts[1] + pts[last + 1]) / 2, pts[last] - pts[0], pts[last + 1] - pts[1], whole, Math.max(BUMP_LENGTH[whole], length), t.name);
    return;
  }
  for (let i = 0; i <= last; i += 2) {
    const kind = calmAt.get(`${ll[i]},${ll[i + 1]}`), [a, b] = [Math.max(0, i - 2), Math.min(last, i + 2)];
    if (kind !== undefined) add(pts[i], pts[i + 1], pts[b] - pts[a], pts[b + 1] - pts[a + 1], kind, BUMP_LENGTH[kind], t.name);
  }
}
for (const w of ways) {
  const t = region?.tagsOf?.(w) ?? w.tags;
  if (w.closed && (t.building || t['building:part'] || t.landuse || t.natural || t.leisure || t.amenity || t.waterway || t.man_made || t.highway || t.place)) {
    const ring = openRing(project(w.ll));
    if (t.building) { addBuilding(t, ring, [], w.id); if (t['building:part'] && t['building:part'] !== 'no') addBuilding({ ...t, building: t['building:part'] }, ring, [], w.id, true); continue; }
    if (t['building:part'] && t['building:part'] !== 'no') { addBuilding({ ...t, building: t['building:part'] }, ring, [], w.id, true); continue; }
    if (!(t.highway && t.area !== 'yes')) addArea(t, ring, []);
  }
  if (t.highway || t.railway || t.waterway) {
    const l = lineOf(t);
    if (!l) continue;
    if (t.bridge && t.bridge !== 'no' && l.kind !== LINE.stream) l.flags |= L_BRIDGE;
    const pts = project(w.ll);
    roadWays.push({ ...l, id: w.id, pts: l.flags & L_BRIDGE ? densify(pts, 15) : pts, layer: num(t.layer) || (l.flags & L_BRIDGE ? 1 : 0), passage: t.tunnel === 'building_passage' || t.covered === 'yes', name: t.name, sidewalk: t.sidewalk ?? t['sidewalk:both'], walk: t.highway === 'pedestrian' });
    addBumps(t, l, w.ll, pts);
  }
}
for (const r of rels) {
  if (r.tags.type !== 'multipolygon') continue;
  if (!r.tags.building && areaKind(r.tags) < 0) continue;
  for (const { outer, holes } of assemble(r)) if (r.tags.building) addBuilding(r.tags, outer, holes, -r.id); else addArea(r.tags, outer, holes);
}
const limits = region ? region.boundary : WROCLAW;
const admin = !limits ? [] : assemble(rels.find((r) => r.id === limits)).map((q) => q.outer);
const graph = region ? null : buildGraph(ways);
const way = graph && route(graph, GATE, RYNEK);
if (way) console.log(`corridor: ${way.names.join(' > ')}`);
const eastRings = region ? [] : EAST.flatMap((id) => assemble(rels.find((r) => r.id === id)).map((q) => q.outer));
const eastWays = region ? [] : [...EAST_CENTRES.map((c) => [GATE, c]), [EAST_CENTRES[1], EAST_CENTRES[0]], [EAST_CENTRES[1], EAST_CENTRES[2]]].map(([a, b]) => route(graph, a, b));
for (const w of eastWays) console.log(`east: ${w.names.join(' > ')}`);
const grunwaldzki = ways.filter((w) => w.tags.name === 'most Grunwaldzki' && w.tags.highway === 'secondary').map((w) => project(w.ll))[0];
const treePts = project(trees); // single trees and rows of them
for (const w of ways) {
  if (w.tags.natural !== 'tree_row') continue;
  const p = project(w.ll);
  for (let i = 0; i + 3 < p.length; i += 2) { const n = Math.max(1, Math.round(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / 9)); for (let k = 0; k < n; k++) treePts.push(p[i] + ((p[i + 2] - p[i]) * (k + 0.5)) / n, p[i + 1] + ((p[i + 3] - p[i + 1]) * (k + 0.5)) / n); }
}
// Kerbs: streets with a pavement or a cycle path along most of their length
{
  const C = 25, near = new Map(), each = (p, step, fn) => { for (let i = 2; i < p.length; i += 2) { const [dx, dz] = [p[i] - p[i - 2], p[i + 1] - p[i - 1]], len = Math.hypot(dx, dz), n = Math.ceil(len / step); for (let k = 0; k < n; k++) fn(p[i - 2] + (dx * (k + 0.5)) / n, p[i - 1] + (dz * (k + 0.5)) / n, dx / len, dz / len); } };
  for (const w of roadWays) if ((w.kind === LINE.footway || w.kind === LINE.cycleway) && !(w.flags & L_CROSSING)) each(w.pts, 4, (x, z, dx, dz) => { const k = cell(x, z, C); (near.get(k) ?? near.set(k, []).get(k)).push([x, z, dx, dz]); });
  for (const w of roadWays) {
    if (w.kind < LINE.living || w.kind > LINE.primary || w.pave === PAVE.gravel || w.walk) continue;
    let [all, beside] = [0, 0];
    const reach = (w.width / 2 + 6) ** 2;
    if (!['both', 'left', 'right', 'yes', 'separate'].includes(w.sidewalk)) each(w.pts, 10, (x, z, dx, dz) => {
      all++;
      for (const i of [-C, 0, C]) for (const j of [-C, 0, C]) for (const f of near.get(cell(x + i, z + j, C)) ?? []) if ((f[0] - x) ** 2 + (f[1] - z) ** 2 < reach && Math.abs(f[2] * dx + f[3] * dz) > 0.9) { beside++; return; }
    });
    if (beside >= all * 0.4) w.flags |= L_KERB;
  }
}
// The raw map takes most of the memory and is done with
ways = rels = trees = calming = null;
byId.clear();
console.timeEnd('features');

// --- terrain, bridges ---------------------------------------------------------
console.time('terrain');
const terrain = loadTerrain(nmtDir, region);
region?.prepare?.(roadWays, terrain);
const W = 5, wet = new Map(); // 5 m cells under water, by 500 m block
for (const a of areas) {
  if (a.kind !== AREA.water || areaOf(a.outer) < 400) continue;
  const q = bbox(a.outer), rings = [a.outer, ...a.holes];
  for (let j = Math.floor(q[1] / W); j <= q[3] / W; j++) {
    const z = (j + 0.5) * W, cuts = [];
    for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1] > z !== r[k + 1] > z) cuts.push(((r[k] - r[i]) * (z - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i]);
    cuts.sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let i = Math.ceil(cuts[k] / W - 0.5); i <= cuts[k + 1] / W - 0.5; i++) {
      const key = Math.floor(i / 100) * 4096 + Math.floor(j / 100);
      let g = wet.get(key); if (!g) wet.set(key, (g = new Uint8Array(10000)));
      g[(((i % 100) + 100) % 100) * 100 + (((j % 100) + 100) % 100)] = 1;
    }
  }
}
const isWater = (x, z) => { const i = Math.floor(x / W), j = Math.floor(z / W), g = wet.get(Math.floor(i / 100) * 4096 + Math.floor(j / 100)); return !!g && g[(((i % 100) + 100) % 100) * 100 + (((j % 100) + 100) % 100)] === 1; };
// Streets keep the ground they really run on, also next to a steep river bank
const paved = new Set();
for (const w of roadWays) if (w.kind >= LINE.service && !(w.flags & L_BRIDGE)) for (let i = 0; i + 3 < w.pts.length; i += 2) {
  const [ax, az, bx, bz] = w.pts.slice(i, i + 4), n = Math.ceil(Math.hypot(bx - ax, bz - az) / 5);
  for (let k = 0; k <= n; k++) paved.add(Math.round((ax + ((bx - ax) * k) / (n || 1)) / 20) * 65536 + Math.round((az + ((bz - az) * k) / (n || 1)) / 20));
}
const relief = buildGrid(terrain, isWater, (x, z) => paved.has(Math.round(x / 20) * 65536 + Math.round(z / 20)), region);
console.timeEnd('terrain');
console.time('decks');
// Streets on dikes and river banks, where the 20 m terrain falls short of the real one, get their own height too
for (const w of roadWays) {
  if (region?.setHeights?.(w, densify) || w.kind < LINE.service || w.flags & L_BRIDGE) continue;
  const p = densify(w.pts, 10);
  for (let i = 0; i < p.length; i += 2) if (terrain.fine(p[i], p[i + 1]) - relief.at(p[i], p[i + 1]) > 0.5) { w.pts = p; w.bank = true; break; }
}
const raise = raiseBridges(roadWays, relief.at, terrain.fine, (x, z) => (isWater(x, z) ? relief.at(x, z) : null));
for (const w of roadWays) {
  const { pts, y, bank, fixed, ...l } = w;
  if (!y) { for (const p of cutSite(densify(simplify(pts, 0.12)))) lines.push({ ...l, pts: p }); continue; }
  // Every 10 m, never under the terrain; stretches level with it are ordinary lines
  const q = [pts[0], pts[1]], h = [y[0]];
  for (let i = 1; i < y.length; i++) {
    const [ax, az, bx, bz] = pts.slice(i * 2 - 2, i * 2 + 2), n = Math.ceil(Math.hypot(bx - ax, bz - az) / 10) || 1;
    for (let k = 1; k <= n; k++) { q.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n); h.push(y[i - 1] + ((y[i] - y[i - 1]) * k) / n); }
  }
  const over = h.map((v, i) => { const g = relief.at(q[i * 2], q[i * 2 + 1]); h[i] = Math.max(v, g + 0.02); return v - g; });
  const up = (i) => (l.flags & L_BRIDGE || over[i - 1] > 0.03 || over[i] > 0.03) && !isOnSite((q[i * 2] + q[i * 2 - 2]) / 2, (q[i * 2 + 1] + q[i * 2 - 1]) / 2);
  for (let i = 1; i < h.length;) {
    const deck = up(i), from = i - 1;
    while (i < h.length && up(i) === deck) i++;
    const p = q.slice(from * 2, i * 2);
    if (deck) decks.push({ ...l, pts: p, y: h.slice(from, i) });
    else for (const c of cutSite(densify(simplify(p, 0.12)))) lines.push({ ...l, flags: l.flags & ~L_BRIDGE, pts: c });
  }
}
// Tram rails and strips that run on a wider deck take over its height
{
  const C = 40, near = new Map(), ck = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  for (const d of decks) if (d.kind >= LINE.service) for (let i = 1; i < d.y.length; i++) { const k = ck((d.pts[i * 2] + d.pts[i * 2 - 2]) / 2, (d.pts[i * 2 + 1] + d.pts[i * 2 - 1]) / 2); (near.get(k) ?? near.set(k, []).get(k)).push([d, i]); }
  for (const d of decks) if (d.kind === LINE.tram) for (let i = 0; i < d.y.length; i++) {
    const x = d.pts[i * 2], z = d.pts[i * 2 + 1];
    let best = null;
    for (const s of [-1, 0, 1]) for (const t of [-1, 0, 1]) for (const [o, m] of near.get(ck(x + s * C, z + t * C)) ?? []) {
      const [ax, az, bx, bz] = o.pts.slice(m * 2 - 2, m * 2 + 2), l = (bx - ax) ** 2 + (bz - az) ** 2, u = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)) : 0;
      const dist = Math.hypot(x - ax - u * (bx - ax), z - az - u * (bz - az)), v = o.y[m - 1] + (o.y[m] - o.y[m - 1]) * u;
      if (dist < o.width / 2 + 1.5 && Math.abs(v - d.y[i]) < 2.5 && (!best || dist < best[0])) best = [dist, v];
    }
    if (best) d.y[i] = best[1];
  }
}
console.timeEnd('decks');
console.log(raise);

// --- building heights and looks ---------------------------------------------
const known = new Map();
for (const b of buildings) if (b.h && b.size > 60) { const k = cell(b.cx, b.cz, 80); (known.get(k) ?? known.set(k, []).get(k)).push(b); }
// Buildings mapped in parts (Ratusz, the cathedral, Hala Stulecia, Sky Tower...): the parts are drawn, the
// outline only collides. Parts that cover little of their building are left out
const grid = new Map();
for (const b of buildings) for (let i = Math.floor(b.box[0] / 60); i <= b.box[2] / 60; i++) for (let j = Math.floor(b.box[1] / 60); j <= b.box[3] / 60; j++) { const k = `${i},${j}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(b); }
for (const q of parts) {
  let x = q.cx, z = q.cz;
  if (!inRing(x, z, q.outer)) { x = (q.outer[0] + q.outer[2] + q.outer[4]) / 3; z = (q.outer[1] + q.outer[3] + q.outer[5]) / 3; }
  const o = (grid.get(cell(x, z, 60)) ?? []).filter((b) => inRing(x, z, b.outer)).sort((a, b) => a.size - b.size)[0];
  if (o) (o.parts ??= []).push(q);
}
let withParts = 0;
for (const o of [...buildings]) {
  if (!o.parts || o.parts.reduce((s, q) => s + q.size, 0) < o.size * 0.55) continue;
  withParts++;
  o.outline = true;
  o.parts.forEach((q) => { q.whole = o; });
  if (!o.h) o.h = Math.max(...o.parts.map((q) => q.h));
  buildings.push(...o.parts);
}
let guessed = 0;
for (const b of buildings) {
  let k = B_KIND[b.t.building];
  if (!k) k = b.size < 45 ? 'garage' : b.size < 260 ? 'house' : 'block';
  if (!b.h) {
    guessed++;
    let h = B_HEIGHT[k];
    if (k === 'block' || k === 'house' || (k === 'office' && b.size > 60)) {
      const near = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of known.get(cell(b.cx + i * 80, b.cz + j * 80, 80)) ?? []) near.push(o.h);
      near.sort((x, y) => x - y);
      if (near.length > 1) h = near[near.length >> 1];
      else if (b.t.building === 'yes' && k === 'block') h = 8;
      if (k === 'house') h = Math.min(h, b.size < 90 ? 6.5 : 18);
    }
    b.h = h;
  }
  // Pre-war city blocks: 3-6 storeys, small footprint, around the old centre
  const old = Math.hypot(b.cx - RYNEK[0], b.cz - RYNEK[1]) < 3300;
  if ((k === 'block' || k === 'house') && old && b.h > 9 && b.h < 24 && b.size < 1200) k = 'tenement';
  b.kind = BUILDING[k];
  const shape = b.t['roof:shape'];
  b.flags = 0;
  if (b.outer.length === 8 && !b.holes.length && shape !== 'flat' && (k === 'house' || (k === 'tenement' && b.size < 420) || (shape && b.size < 2500))) b.flags |= B_GABLE;
  const minH = num(b.t.min_height) || num(b.t['building:min_level']) * 3.1;
  b.minHeight = minH > 0 && minH < b.h ? minH : 0;
  if (b.t.building === 'roof' || b.t.building === 'carport' || b.minHeight >= 2.5) {
    b.flags = B_RAISED;
    if (!heightTag(b.t)) b.h = b.size > 2000 ? 7 : 4.6;
    if (!b.minHeight) b.minHeight = Math.max(2.2, b.h - 0.6);
  }
  b.variant = Math.abs(b.id * 2654435761) % 251;
  b.wall = rgb565(b.t['building:colour']);
  b.roof = rgb565(b.t['roof:colour']);
  // Pointed roofs; the tagged height includes them
  b.roofHeight = 0;
  if (!(b.flags & B_RAISED) && ['pyramidal', 'dome', 'onion', 'cone', 'spire'].includes(shape) && !b.holes.length) {
    b.roofHeight = Math.min(60, num(b.t['roof:height']) || Math.sqrt(b.size) * 0.5);
    if (b.h - b.roofHeight > 2) b.h -= b.roofHeight;
    b.flags = B_PYRAMID;
  }
  if (b.flags & B_GABLE) { b.roofHeight = Math.min(12, num(b.t['roof:height']) || Math.min(5.5, gableSpan(b.outer) * 0.32)); if (b.h - b.roofHeight > 2.2) b.h -= b.roofHeight; }
  if (b.outline) b.flags |= B_HIDDEN;
  if (b.part) { b.flags = (b.flags & ~B_RAISED) | B_SHELL; if (b.kind === BUILDING.garage || b.t.building === 'yes') b.kind = b.size > 900 && b.h > 30 ? BUILDING.office : BUILDING.plain; }
}
function gableSpan(r) { return Math.min(Math.hypot(r[2] - r[0], r[3] - r[1]), Math.hypot(r[4] - r[2], r[5] - r[3])); }

// Most Grunwaldzki: two granite portals and the suspension bands, on the axis of the mapped roadway
{
  const level = Math.max(...roadWays.filter((w) => w.name === 'most Grunwaldzki' && w.y).flatMap((w) => w.y));
  const span = grunwaldzki;
  if (span) {
    const [ax, az, bx, bz] = [span[0], span[1], span.at(-2), span.at(-1)], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    const box = (along, across, len, wid, h, minHeight, wall) => {
      const cx = ax + ux * along - uz * across, cz = az + uz * along + ux * across, r = [];
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) r.push(cx + ux * s * len / 2 - uz * t * wid / 2, cz + uz * s * len / 2 + ux * t * wid / 2);
      buildings.push({ id: 1, t: {}, outer: r, holes: [], cx, cz, box: bbox(r), size: len * wid, h, minHeight, roofHeight: 0, wall, roof: wall, deck: level, kind: BUILDING.plain, variant: 0, flags: minHeight ? B_RAISED : 0 });
    };
    const granite = rgb565('#a08f7c'), steel = rgb565('#5b6f78'), side = 11.2;
    for (const end of [2, L - 2]) { for (const s of [-1, 1]) box(end, s * side, 5, 4.4, 20.5, 0, granite); box(end, 0, 4.4, side * 2 - 4.4, 20.5, 13.5, granite); }
    const N = 40;
    for (let i = 0; i < N; i++) { const u = (i + 0.5) / N, y = 3.2 + 14 * (2 * u - 1) ** 2; for (const s of [-1, 1]) { box(4.5 + (L - 9) * u, s * (side - 1), (L - 9) / N + 0.05, 0.5, y + 1.3, y, steel); if (i % 3 === 1) box(4.5 + (L - 9) * u, s * (side - 1), 0.18, 0.18, y, 0.3, steel); } }
  }
}

// --- which tiles ------------------------------------------------------------
/** Villages north and east of the city, on the way to where Tor Poznań used to stand: beyond the boundary, but in the game */
const BEYOND = [[50,250], [-400,700], [-1100,600], [-1800,350], [-2500,200], [-3200,100], [-3900,100], [-4600,0], [-5300,-150], [-6050,-200], [-6750,-400], [-7450,-300], [-8150,-250], [-8850,-350], [-9550,-300], [-10250,-400], [-10900,-750], [-11500,-1100], [-12200,-1150], [-12900,-1050], [-13550,-700], [-14150,-300], [-14750,100], [-15300,500], [-15900,900], [-16500,1350], [-17050,1750], [-17650,2150], [-18200,2550], [-18800,2950], [-19400,3350], [-20000,3700], [-20700,3800], [-21450,3800]];
const wanted = new Set(), key = (i, j) => `${i}_${j}`;
const addAround = (x, z, r) => { for (let i = Math.floor((x - r) / T); i <= Math.floor((x + r) / T); i++) for (let j = Math.floor((z - r) / T); j <= Math.floor((z + r) / T); j++) wanted.add(key(i, j)); };
if (region) region.addTiles(addAround);
else {
  for (const [x, z] of way.pts) addAround(x, z, 560);
  addAround(10, -70, 1000);
  for (const [x, z] of BEYOND) addAround(x, z, 700);
}
if (SLICE) addAround(RYNEK[0], RYNEK[1] - 900, 1500);
else for (const ring of admin) addRing(ring);
function addRing(ring) {
  for (let i = 0; i < ring.length; i += 2) wanted.add(key(Math.floor(ring[i] / T), Math.floor(ring[i + 1] / T)));
  const q = bbox(ring);
  for (let i = Math.floor(q[0] / T); i <= q[2] / T; i++) for (let j = Math.floor(q[1] / T); j <= q[3] / T; j++)
    for (let k = 0; k < 9; k++) if (inRing((i + 0.1 + 0.4 * (k % 3)) * T, (j + 0.1 + 0.4 * Math.floor(k / 3)) * T, ring)) { wanted.add(key(i, j)); break; }
}
region?.settle?.(wanted);
// One more ring that can be seen but not entered, so that the world does not end in a void
const core = new Set(wanted);
const addEdge = (of) => { for (const k of of) { const [i, j] = k.split('_').map(Number); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) wanted.add(key(i + p, j + q)); } };
if (region?.addScenery) region.addScenery(wanted, key); else addEdge(core);
for (const k of region?.opened?.() ?? []) core.add(k); // for overview.json: roads that begin in older tiles
// The east comes after all that: trees are scattered tile by tile, and those of the other tiles stay where they are
const east = new Set();
if (!SLICE && !region) {
  const before = new Set(wanted);
  wanted.clear();
  for (const ring of eastRings) addRing(ring);
  for (const w of eastWays) for (const [x, z] of w.pts) addAround(x, z, 560);
  for (const k of wanted) { const [i, j] = k.split('_').map(Number); if (i <= EAST_LIMIT.i && j >= EAST_LIMIT.j && !core.has(k)) east.add(k); }
  // No holes and no notches between it and the city
  const inside = (i, j) => core.has(key(i, j)) || east.has(key(i, j));
  for (let more = true; more;) {
    more = false;
    for (let i = -14; i <= EAST_LIMIT.i; i++) for (let j = EAST_LIMIT.j; j <= 0; j++) if (!inside(i, j) && [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([p, q]) => inside(i + p, j + q)).length > 2) { east.add(key(i, j)); more = true; }
  }
  wanted.clear();
  for (const k of [...before, ...east]) wanted.add(k);
  addEdge(east);
  for (const k of east) core.add(k);
}
const tiles = new Map([...wanted].map((k) => [k, { areas: [], lines: [], decks: [], buildings: [], trees: [], bumps: [] }]));
const bin = (q, pad, fn) => { for (let i = Math.floor((q[0] - pad) / T); i <= Math.floor((q[2] + pad) / T); i++) for (let j = Math.floor((q[1] - pad) / T); j <= Math.floor((q[3] + pad) / T); j++) { const t = tiles.get(key(i, j)); if (t) fn(t, i, j); } };

// --- trees: mapped ones, rows, and a scatter in the woods ------------------
let seed = 20261222;
const rand = () => { const a = (seed = (seed + 0x6d2b79f5) >>> 0); let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const MAX_WOOD = 420;

// --- write ------------------------------------------------------------------
console.time('bin');
areas.sort((a, b) => a.kind - b.kind || b.a - a.a);
for (const a of areas) bin(bbox(a.outer), 0, (t) => t.areas.push(a));
lines.sort((a, b) => a.kind - b.kind);
for (const l of lines) for (let i = 0, w = l.width / 2 + 1; i + 3 < l.pts.length; i += 2) bin(bbox(l.pts.slice(i, i + 4)), w, (t) => { const last = t.lines.at(-1); if (last?.l === l && last.to === i) last.to = i + 2; else t.lines.push({ l, from: i, to: i + 2 }); });
for (const l of decks) for (let i = 0, w = l.width / 2 + 2; i + 3 < l.pts.length; i += 2) bin(bbox(l.pts.slice(i, i + 4)), w, (t) => { const last = t.decks.at(-1); if (last?.l === l && last.to === i) last.to = i + 2; else t.decks.push({ l, from: i, to: i + 2 }); });
for (const b of buildings) {
  if (b.deck !== undefined) { b.ground = b.deck; b.drop = b.minHeight ? 0 : 12; continue; }
  if (b.whole) b.ground = b.whole.ground;
  const g = []; for (let i = 0; i < b.outer.length; i += 2) g.push(relief.at(b.outer[i], b.outer[i + 1]));
  // Next to a river the coarse terrain dips to the water: the building stays on its real ground
  b.ground ??= Math.max(relief.at(b.cx, b.cz), isOnSite(b.cx, b.cz) ? 0 : Math.min(terrain.fine(b.cx, b.cz), Math.max(...g) + 3)); b.drop = Math.max(0, b.ground - Math.min(...g)) + 0.3;
}
for (const b of buildings) bin(b.box, 0, (t, i, j) => t.buildings.push([b, Math.floor(b.cx / T) === i && Math.floor(b.cz / T) === j]));
for (const b of buildings) { const i = Math.floor(b.cx / T), j = Math.floor(b.cz / T), t = tiles.get(key(i, j)); if (t && !t.buildings.some((q) => q[0] === b)) t.buildings.push([b, true]); }
for (let i = 0; i < treePts.length; i += 2) { const t = tiles.get(key(Math.floor(treePts[i] / T), Math.floor(treePts[i + 1] / T))); if (t && !isOnSite(treePts[i], treePts[i + 1])) t.trees.push(treePts[i], treePts[i + 1]); }
for (const b of bumps) { const r = Math.hypot(b.half, b.length / 2); bin([b.x - r, b.z - r, b.x + r, b.z + r], 0, (t) => t.bumps.push(b)); }
console.timeEnd('bin');

console.time('write');
fs.mkdirSync(outDir, { recursive: true });
// Only its own files: other regions live in folders here
for (const f of fs.readdirSync(outDir, { withFileTypes: true })) if (f.isFile()) fs.rmSync(path.join(outDir, f.name));
const stats = { tiles: 0, bytes: 0, max: 0, maxKey: '', buildings: 0, trees: 0, passages: 0 };
const index = [];
for (const [k, t] of tiles) {
  const [i, j] = k.split('_').map(Number), ox = (i + 0.5) * T, oz = (j + 0.5) * T;
  const rect = [i * T, j * T, (i + 1) * T, (j + 1) * T];
  const local = (r) => { const out = new Array(r.length); for (let q = 0; q < r.length; q += 2) { out[q] = r[q] - ox; out[q + 1] = r[q + 1] - oz; } return out; };
  // Ground: the tile less the hall's map, as rectangles
  let cells = [rect];
  for (const s of SITE_RECTS) cells = cells.flatMap(([a, b, c, d]) => {
    const [p, q, r, u] = [Math.max(a, s[0]), Math.max(b, s[1]), Math.min(c, s[2]), Math.min(d, s[3])];
    if (p >= r || q >= u) return [[a, b, c, d]];
    return [[a, b, p, d], [r, b, c, d], [p, b, r, q], [p, u, r, d]].filter(([x0, z0, x1, z1]) => x1 - x0 > 0.01 && z1 - z0 > 0.01);
  });
  const outAreas = [];
  for (const a of t.areas) for (const c of cells) {
    const outer = clipRing(a.outer, c);
    if (outer && areaOf(outer) > 4) outAreas.push({ kind: a.kind, rings: [outer, ...a.holes.map((h) => clipRing(h, c)).filter((h) => h && areaOf(h) > 4)].slice(0, 255).map(local) });
  }
  const outLines = t.lines.map(({ l, from, to }) => ({ kind: l.kind, pave: l.pave, flags: l.flags, width: l.width, pts: local(clampLine(l.pts.slice(from, to + 2), rect)) }));
  // Archways: any drivable or tagged way that crosses a building
  const passages = [];
  const solid = t.buildings.filter(([b]) => !(b.flags & (B_RAISED | B_SHELL))).map(([b]) => b);
  for (const { l, from, to } of t.lines) {
    if (l.kind < LINE.path || (l.kind < LINE.service && !l.passage)) continue;
    for (let q = from; q < to; q += 2) {
      const s = l.pts.slice(q, q + 4), sb = bbox(s);
      if (solid.some((b) => sb[0] < b.box[2] && sb[2] > b.box[0] && sb[1] < b.box[3] && sb[3] > b.box[1] && crosses(s, b.outer)))
        passages.push({ half: Math.max(1.6, Math.min(6, l.width / 2 + 0.7)), pts: local(s) });
    }
  }
  // A scatter of trees in the woods, off the roads
  if (region?.ownTrees) seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
  let left = MAX_WOOD;
  for (const a of outAreas) {
    if (a.kind !== AREA.wood || left <= 0) continue;
    const q = bbox(a.rings[0]), n = Math.min(left, Math.round(areaOf(a.rings[0]) / 110));
    for (let c = 0, tries = 0; c < n && tries < n * 6; tries++) {
      const x = q[0] + rand() * (q[2] - q[0]), z = q[1] + rand() * (q[3] - q[1]);
      if (!inRing(x, z, a.rings[0]) || a.rings.slice(1).some((h) => inRing(x, z, h))) continue;
      t.trees.push(x + ox, z + oz); c++; left--;
    }
  }
  const trees = [];
  const seen = new Set();
  for (let q = 0; q < t.trees.length; q += 2) {
    const x = t.trees[q], z = t.trees[q + 1], g = cell(x, z, 3.5);
    if (seen.has(g) || t.lines.some(({ l, from, to }) => { if (l.kind < LINE.cycleway) return false; for (let s = from; s < to; s += 2) if (segDist2(x, z, l.pts[s], l.pts[s + 1], l.pts[s + 2], l.pts[s + 3]) < (l.width / 2 + 0.8) ** 2) return true; return false; })) continue;
    if (t.buildings.some(([b]) => x > b.box[0] - 1 && x < b.box[2] + 1 && z > b.box[1] - 1 && z < b.box[3] + 1 && inRing(x, z, b.outer))) continue;
    seen.add(g); trees.push(x - ox, z - oz);
  }
  const heights = new Float32Array(HEIGHT_N * HEIGHT_N);
  for (let p = 0; p < HEIGHT_N; p++) for (let q = 0; q < HEIGHT_N; q++) heights[p * HEIGHT_N + q] = relief.node(rect[0] + p * HEIGHT_STEP, rect[1] + q * HEIGHT_STEP);
  const outDecks = t.decks.map(({ l, from, to }) => ({ kind: l.kind, pave: l.pave, flags: l.flags, width: l.width, pts: local(l.pts.slice(from, to + 2)), y: l.y.slice(from / 2, to / 2 + 1) }));
  const tile = {
    heights, decks: outDecks,
    cells: cells.map((c) => [c[0] - ox, c[1] - oz, c[2] - ox, c[3] - oz]), areas: outAreas, lines: outLines, passages, trees, bumps: t.bumps.map((b) => ({ ...b, x: b.x - ox, z: b.z - oz })),
    buildings: t.buildings.map(([b, own]) => ({ kind: b.kind, ground: b.ground, drop: b.drop, flags: own ? b.flags : b.flags | B_HIDDEN, variant: b.variant, height: b.h, minHeight: b.minHeight, roofHeight: b.roofHeight, wall: b.wall, roof: b.roof, rings: [b.outer, ...b.holes].slice(0, 255).map(local) })),
  };
  const data = encodeTile(tile);
  fs.writeFileSync(path.join(outDir, `${k}.bin`), data);
  index.push([i, j]);
  stats.tiles++; stats.bytes += data.length; stats.trees += trees.length / 2; stats.passages += passages.length;
  stats.buildings += t.buildings.filter((q) => q[1]).length;
  if (data.length > stats.max) { stats.max = data.length; stats.maxKey = k; }
}
/** Cut far-away ends off a line (points have to fit into int16) */
function clampLine(p, r) {
  const pad = 60, box = [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad];
  const n = p.length;
  const end = (ax, az, bx, bz) => { const c = clipSeg(ax, az, bx, bz, box); return c ? [ax + (bx - ax) * c[1], az + (bz - az) * c[1]] : [bx, bz]; };
  const a = end(p[2], p[3], p[0], p[1]), b = end(p[n - 4], p[n - 3], p[n - 2], p[n - 1]);
  return n === 4 ? [...a, ...b] : [...a, ...p.slice(2, -2), ...b];
}
function crosses([ax, az, bx, bz], ring) {
  if (inRing((ax + bx) / 2, (az + bz) / 2, ring)) return true;
  const side = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [cx, cz, dx, dz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
    if (side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0) return true;
  }
  return false;
}
// Tile list as rows: { x index: "z indices" }, plus a stamp that renews cached tiles after a rebuild
const rows = {}, edge = {};
for (const [i, j] of index.sort((a, b) => a[0] - b[0] || a[1] - b[1])) ((core.has(key(i, j)) ? rows : edge)[i] ??= []).push(j);
// Main roads, railways and large waters for the zoomed-out map: whole metres, 12 m tolerance
{
  const round = (p) => p.map((v) => Math.round(v)), inWorld = (p) => core.has(key(Math.floor(p[0] / T), Math.floor(p[1] / T)));
  const inEast = (p) => { for (let i = 0; i < p.length; i += 2) if (east.has(key(Math.floor(p[i] / T), Math.floor(p[i + 1] / T)))) return true; return false; };
  const pick = (test) => roadWays.filter((w) => test(w) && (inWorld(w.pts) || inEast(w.pts))).map((w) => round(simplify(w.pts, 12)));
  // The GPS drives along these lines. In the east it needs the smaller roads too, and those that lead there from the hall
  const onWay = new Set(eastWays.flatMap((w) => [...w.ways]));
  const small = roadWays.filter((w) => w.kind === LINE.tertiary && (inEast(w.pts) || onWay.has(w.id)) && !w.pts.every((_, i, p) => i % 2 || isOnSite(p[i], p[i + 1])));
  const main = [...roadWays.filter((w) => w.kind >= LINE.secondary && (inWorld(w.pts) || inEast(w.pts))), ...small];
  // It turns only where two lines share a point: junctions with the smaller roads survive the simplifying
  const users = new Map(), at = (p, i) => `${Math.round(p[i])},${Math.round(p[i + 1])}`;
  for (const w of main) for (const k of new Set(w.pts.flatMap((_, i) => (i % 2 ? [] : [at(w.pts, i)])))) (users.get(k) ?? users.set(k, []).get(k)).push(w);
  const outline = (w) => {
    const p = w.pts, out = [];
    for (let i = 2, from = 0; i < p.length; i += 2) {
      if (i < p.length - 2 && !users.get(at(p, i)).some((o) => o !== w && (o.kind === LINE.tertiary || w.kind === LINE.tertiary))) continue;
      out.push(...simplify(p.slice(from, i + 2), w.kind === LINE.tertiary ? 5 : 12).slice(from ? 2 : 0));
      from = i;
    }
    return round(out);
  };
  fs.writeFileSync(path.join(outDir, 'overview.json'), JSON.stringify({
    roads: main.map((w) => [Math.round(w.width), ...outline(w)]), rails: pick((w) => w.kind === LINE.rail && lengthOf(w.pts) > 150),
    water: areas.filter((a) => a.kind === AREA.water && a.a > 15000 && (inWorld(a.outer) || inEast(a.outer))).map((a) => round(simplifyRing(a.outer, 12))),
  }));
}
function lengthOf(p) { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; }
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ v: region ? region.finish(outDir) : Date.now().toString(36), rows, edge }));
console.timeEnd('write');
console.log({ ...stats, roadsKm: Math.round(lines.reduce((s, l) => s + (l.kind >= LINE.service ? l.pts.reduce((q, v, i) => (i > 1 && i % 2 === 0 ? q + Math.hypot(v - l.pts[i - 2], l.pts[i + 1] - l.pts[i - 1]) : q), 0) : 0), 0) / 1000), MB: +(stats.bytes / 1e6).toFixed(2), guessedHeights: guessed, allBuildings: buildings.length, skippedTiny, brokenRings, withParts });
{
  const inside = bumps.filter((b) => core.has(key(Math.floor(b.x / T), Math.floor(b.z / T)))), of = (k) => inside.filter((b) => b.kind === k);
  console.log('speed bumps', Object.fromEntries(Object.entries(BUMP).map(([name, k]) => [name, of(k).length])), 'streets with kerbs', roadWays.filter((w) => w.flags & L_KERB).length, 'crossings', roadWays.filter((w) => w.flags & L_CROSSING).length);
  if (opts.includes('--bumps')) for (const b of inside) console.log(Object.keys(BUMP)[b.kind], b.x.toFixed(1), b.z.toFixed(1), b.dir.toFixed(3), b.half, b.name ?? '-');
}
