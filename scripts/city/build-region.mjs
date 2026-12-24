/**
 * OpenStreetMap + height model -> tiles of a mountain region around its roads (format: src/city/tileFormat.ts), the
 * roads themselves (MOUNTAIN_ROADS in mountain-road.mjs) and the rally stages on them (src/race/stages.json). One run writes all:
 * the terrain is cut to fit the roads.
 *
 *   node --max-old-space-size=9000 scripts/city/build-region.mjs region.v8 nmt-folder public/city/sowie
 *
 * region.v8: osm-extract.mjs with the box 16.30,50.50,17.12,51.18; nmt-folder: 5 m squares (heights.mjs or
 * heights-mapterhorn.py). Tiles touched by a road have a 5 m terrain grid, the others the usual 20 m. Replaces only its own files
 * ({x}_{z}.bin, index.json, road.bin); far.bin comes from far-terrain.mjs. Needs Node 22.18+.
 * Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { lonLatToHall } from '../../src/city/geo.ts';
import { AREA, B_GABLE, B_HIDDEN, BUILDING, encodeTile, HEIGHT_STEP, L_MARKED, LINE, PAVE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { decodeRoad, encodeRoad, REACH, RoadIndex } from '../../src/city/mountainRoad.ts';
import { chain, layRoads, MOUNTAIN_ROADS } from './mountain-road.mjs';
import { loadRegionTerrain } from './region-heights.mjs';
import { buildGraph, route } from './route.mjs';

const [, , input, dir, outDir] = process.argv;
const FINE = 5;
/** One may walk and drive in tiles this close to the road (m); one more ring is only scenery */
const OPEN = 200;
/** Ordinary streets one drives along between the roads and to the way from Wrocław: through Pieszyce and Bielawa */
const PIESZYCE = [36440, 32390];
const LINKS = [[PIESZYCE, [37046, 34363]], [PIESZYCE, [38910, 34369]], [PIESZYCE, [39956, 30759]], [[39956, 30759], [42068, 31132]]];
const LINK_OPEN = 60;
/** From, over, to (points on one road), and the pass on the way. Each is driven both ways */
const STAGES = [
  ['walim-rosciszow', 'Walim – Rościszów', 'Przełęcz Walimska', [38842, 42577], [37090, 34420]],
  ['kamionki-jugowska', 'Kamionki – Jugowska', 'Przełęcz Jugowska', [39500, 34830], [43209, 36421]],
  ['jugowska-sokolec', 'Jugowska – Sokolec', 'Przełęcz Jugowska', [43209, 36421], [43600, 40190]],
  ['sokolec-walim', 'Sokolec – Walim', 'Przełęcz Sokola', [43300, 40280], [40308, 42749]],
  ['jugow-woliborz', 'Jugów – Wolibórz', 'Sitów', [47772, 36560], [50479, 32661]],
  ['bielawa-woliborz', 'Bielawa – Wolibórz', 'Przełęcz Woliborska', [42469, 30990], [49557, 32285]],
  ['woliborz-srebrna-gora', 'Wolibórz – Srebrna Góra', 'Przełęcz Srebrna', [51521, 31766], [51806, 26400]],
];

// --- geometry ---------------------------------------------------------------
const project = (ll) => { const out = []; for (let i = 0; i < ll.length; i += 2) out.push(...lonLatToHall(ll[i], ll[i + 1])); return out; };
const areaOf = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a) / 2; };
const bbox = (r) => { const q = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < r.length; i += 2) { q[0] = Math.min(q[0], r[i]); q[2] = Math.max(q[2], r[i]); q[1] = Math.min(q[1], r[i + 1]); q[3] = Math.max(q[3], r[i + 1]); } return q; };
const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const dist2 = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0; return (px - ax - t * dx) ** 2 + (pz - az - t * dz) ** 2; };
const openRing = (r) => (r.length > 4 && Math.abs(r[0] - r.at(-2)) < 1e-6 && Math.abs(r[1] - r.at(-1)) < 1e-6 ? r.slice(0, -2) : r);
function simplify(p, tol) { // Douglas-Peucker
  const n = p.length / 2, keep = new Uint8Array(n), stack = [[0, n - 1]];
  keep[0] = keep[n - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(); let m = -1, best = tol * tol;
    for (let i = a + 1; i < b; i++) { const d = dist2(p[i * 2], p[i * 2 + 1], p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1]); if (d > best) { best = d; m = i; } }
    if (m > 0) { keep[m] = 1; stack.push([a, m], [m, b]); }
  }
  return p.filter((_, i) => keep[i >> 1]);
}
function simplifyRing(r, tol) { // cut at the point farthest from the first one
  const n = r.length / 2; if (n < 4) return r;
  let f = 0, best = -1; for (let i = 1; i < n; i++) { const d = (r[i * 2] - r[0]) ** 2 + (r[i * 2 + 1] - r[1]) ** 2; if (d > best) { best = d; f = i; } }
  return [...simplify(r.slice(0, f * 2 + 2), tol), ...simplify([...r.slice(f * 2), r[0], r[1]], tol).slice(2, -2)];
}
function clipRing(r, [x0, z0, x1, z1]) { // Sutherland-Hodgman
  for (const [ax, lim, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const a = (r[j + ax] - lim) * sign, b = (r[i + ax] - lim) * sign;
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push(r[j] + (r[i] - r[j]) * t, r[j + 1] + (r[i + 1] - r[j + 1]) * t); }
      if (b >= 0) out.push(r[i], r[i + 1]);
    }
    r = out; if (r.length < 6) return null;
  }
  return r;
}
/** Points every `step` metres at most, so that a tile can take whole segments */
const densify = (p, step) => { const out = [p[0], p[1]]; for (let i = 2; i < p.length; i += 2) { const n = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / step); for (let k = 1; k <= n; k++) out.push(p[i - 2] + ((p[i] - p[i - 2]) * k) / n, p[i - 1] + ((p[i + 1] - p[i - 1]) * k) / n); } return out; };

// --- the road and the terrain cut to it ---------------------------------------
console.time('road');
const data = v8.deserialize(fs.readFileSync(input)), byId = new Map(data.ways.map((w) => [w.id, w]));
const { road: laid, grid, parts, ways: ownWays } = layRoads(data, loadRegionTerrain(dir), MOUNTAIN_ROADS, FINE);
const roadBytes = encodeRoad(laid), road = decodeRoad(roadBytes.buffer), index = new RoadIndex(road);
console.timeEnd('road');
const spots = []; for (let i = 0; i < road.n; i += 4) spots.push([road.xz[i * 2], road.xz[i * 2 + 1]]);
/** The points by 500 m squares: nobody asks about what is further than one of them */
const near = new Map(); for (const p of spots) { const k = `${Math.floor(p[0] / T)}_${Math.floor(p[1] / T)}`; (near.get(k) ?? near.set(k, []).get(k)).push(p); }
const around = (x0, z0, x1, z1) => { const out = []; for (let i = Math.floor(x0 / T) - 1; i <= Math.floor(x1 / T) + 1; i++) for (let j = Math.floor(z0 / T) - 1; j <= Math.floor(z1 / T) + 1; j++) out.push(...(near.get(`${i}_${j}`) ?? [])); return out; };
/** Distance from a rectangle, or a point, to the nearest axis; `from`: the points to look at */
const roadFrom = (x0, z0, x1 = x0, z1 = z0, from = around(x0, z0, x1, z1)) => { let d = Infinity; for (const [x, z] of from) d = Math.min(d, (Math.max(x0 - x, 0, x - x1)) ** 2 + (Math.max(z0 - z, 0, z - z1)) ** 2); return Math.sqrt(d); };

// --- which tiles --------------------------------------------------------------
const key = (i, j) => `${i}_${j}`, core = new Set(), wanted = new Set();
const box = bbox(spots.flat()).map((v) => Math.floor(v / T));
for (let i = box[0] - 1; i <= box[2] + 1; i++) for (let j = box[1] - 1; j <= box[3] + 1; j++) if (roadFrom(i * T, j * T, (i + 1) * T, (j + 1) * T) < OPEN) core.add(key(i, j));
const graph = buildGraph(data.ways);
for (const [a, b] of LINKS) {
  const { pts } = route(graph, a, b);
  for (let q = 1; q < pts.length; q++) { const n = Math.ceil(Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]) / 25) || 1; for (let m = 0; m <= n; m++) { const x = pts[q - 1][0] + ((pts[q][0] - pts[q - 1][0]) * m) / n, z = pts[q - 1][1] + ((pts[q][1] - pts[q - 1][1]) * m) / n; for (const p of [-LINK_OPEN, LINK_OPEN]) for (const r of [-LINK_OPEN, LINK_OPEN]) core.add(key(Math.floor((x + p) / T), Math.floor((z + r) / T))); } }
}
for (const k of core) { const [i, j] = k.split('_').map(Number); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) wanted.add(key(i + p, j + q)); }
const tiles = new Map([...wanted].map((k) => { const [i, j] = k.split('_').map(Number); return [k, { i, j, fine: roadFrom(i * T, j * T, (i + 1) * T, (j + 1) * T) < REACH + 4, areas: [], lines: [], buildings: [], trees: [] }]; }));
const bin = (q, pad, fn) => { for (let i = Math.floor((q[0] - pad) / T); i <= Math.floor((q[2] + pad) / T); i++) for (let j = Math.floor((q[1] - pad) / T); j <= Math.floor((q[3] + pad) / T); j++) { const t = tiles.get(key(i, j)); if (t) fn(t); } };

// --- what is there --------------------------------------------------------------
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
function areaKind(t) {
  const l = t.landuse, n = t.natural, e = t.leisure;
  if (t.building || t['area:highway']) return -1;
  if (n === 'water' || l === 'basin' || l === 'reservoir') return AREA.water;
  if (t.amenity === 'parking') return AREA.parking;
  if (e === 'pitch') return AREA.pitch;
  if (l === 'quarry' || n === 'sand' || e === 'playground') return AREA.sand;
  if (l === 'forest' || n === 'wood') return AREA.wood;
  if (n === 'scrub' || n === 'heath') return AREA.scrub;
  if (l === 'grass' || l === 'meadow' || l === 'village_green' || n === 'grassland') return AREA.grass;
  if (e === 'park' || e === 'garden' || l === 'cemetery' || l === 'allotments' || l === 'recreation_ground') return AREA.park;
  if (n === 'wetland') return AREA.wetland;
  if (l === 'farmland' || l === 'orchard' || l === 'farmyard') return AREA.farmland;
  if (['industrial', 'commercial', 'retail', 'construction', 'railway', 'brownfield'].includes(l)) return AREA.built;
  return l === 'residential' ? AREA.residential : -1;
}
const ROADS = { primary: [LINE.primary, 7.5], secondary: [LINE.secondary, 6.5], tertiary: [LINE.tertiary, 6], residential: [LINE.residential, 4.8], unclassified: [LINE.residential, 4.8], living_street: [LINE.living, 5], service: [LINE.service, 3.4], track: [LINE.track, 2.8], cycleway: [LINE.cycleway, 2.2], footway: [LINE.footway, 1.8], path: [LINE.path, 1.4], bridleway: [LINE.path, 1.6] };
function lineOf(t) {
  if (t.waterway === 'stream' || t.waterway === 'river') return t.tunnel ? null : { kind: LINE.stream, pave: 0, flags: 0, width: Math.min(8, num(t.width) || (t.waterway === 'stream' ? 1.6 : 4)) };
  const r = ROADS[t.highway], s = (t.surface ?? '').split(':')[0];
  if (!r || t.area === 'yes') return null;
  const pave = ['sett', 'cobblestone', 'unhewn_cobblestone'].includes(s) ? PAVE.setts : ['paving_stones', 'bricks'].includes(s) ? PAVE.pavers : s === 'concrete' ? PAVE.concrete
    : ['dirt', 'ground', 'gravel', 'fine_gravel', 'compacted', 'unpaved', 'sand', 'earth', 'mud', 'grass'].includes(s) || (!s && (r[0] === LINE.track || r[0] === LINE.path)) ? PAVE.gravel : PAVE.asphalt;
  const w = num(t.width);
  return { kind: r[0], pave, width: w > 0.8 && w < 12 ? w : r[1], flags: r[0] >= LINE.tertiary ? L_MARKED : 0 };
}
/** Closed rings of a multipolygon relation, [{ outer, holes }] */
function assemble(rel) {
  const join = (role) => {
    const segs = rel.members.filter((m) => (role === 'inner') === (m[1] === 'inner')).map((m) => byId.get(m[0])).filter(Boolean).map((w) => Array.from(w.ll)), rings = [];
    while (segs.length) {
      let cur = segs.pop();
      const closed = () => cur[0] === cur.at(-2) && cur[1] === cur.at(-1);
      while (!closed()) {
        const x = cur.at(-2), y = cur.at(-1), i = segs.findIndex((s) => (s[0] === x && s[1] === y) || (s.at(-2) === x && s.at(-1) === y));
        if (i < 0) break;
        let s = segs.splice(i, 1)[0];
        if (s[0] !== x || s[1] !== y) { const q = []; for (let k = s.length - 2; k >= 0; k -= 2) q.push(s[k], s[k + 1]); s = q; }
        cur = cur.concat(s.slice(2));
      }
      if (cur.length >= 8) rings.push(openRing(project(cur))); // open ones run out of the extract: closed by a straight line there
    }
    return rings;
  };
  const outer = join('outer').map((r) => ({ outer: r, holes: [] }));
  for (const h of join('inner')) outer.find((q) => inRing(h[0], h[1], q.outer))?.holes.push(h);
  return outer;
}
const HOUSE = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'farm', 'bungalow', 'residential', 'cabin']), SMALL = new Set(['garage', 'garages', 'shed', 'outbuilding', 'greenhouse', 'carport', 'hut', 'service', 'barn', 'farm_auxiliary']);
const areas = [], buildings = [];
const addArea = (t, outer, holes) => { const kind = areaKind(t); if (kind < 0 || areaOf(outer) < 40) return; areas.push({ kind, a: areaOf(outer), outer: simplifyRing(outer, 0.8), holes: holes.map((h) => simplifyRing(h, 0.8)).filter((h) => areaOf(h) > 30) }); };
let onRoad = 0;
function addBuilding(t, ring, id) {
  const outer = simplifyRing(ring, 0.2), size = areaOf(outer), q = bbox(outer);
  if (size < 8 || outer.length < 6) return;
  for (let i = 0, j = outer.length - 2; i < outer.length; j = i, i += 2) for (let k = 0; k < 4; k++) { const s = index.locate(outer[j] + ((outer[i] - outer[j]) * k) / 4, outer[j + 1] + ((outer[i + 1] - outer[j + 1]) * k) / 4); if (s.i >= 0 && Math.abs(s.d) < road.half[s.i] + 0.4) { onRoad++; return; } }
  const b = t.building, church = b === 'church' || b === 'chapel' || t.amenity === 'place_of_worship';
  const kind = church ? BUILDING.church : SMALL.has(b) || size < 45 ? BUILDING.garage : HOUSE.has(b) || size < 320 ? BUILDING.house : ['industrial', 'warehouse', 'commercial', 'retail'].includes(b) ? BUILDING.industrial : ['school', 'public', 'kindergarten', 'civic'].includes(b) ? BUILDING.public : BUILDING.block;
  let h = num(t.height) || (num(t['building:levels']) ? num(t['building:levels']) * 3.1 + 0.8 : church ? 13 : kind === BUILDING.garage ? 3.2 : kind === BUILDING.house ? (size < 90 ? 6.5 : 8.2) : kind === BUILDING.industrial ? 7 : 9), roofHeight = 0, flags = 0;
  if (outer.length === 8 && kind !== BUILDING.industrial && t['roof:shape'] !== 'flat') { flags = B_GABLE; roofHeight = Math.min(5.5, Math.min(Math.hypot(outer[2] - outer[0], outer[3] - outer[1]), Math.hypot(outer[4] - outer[2], outer[5] - outer[3])) * 0.38); if (h - roofHeight > 2.2) h -= roofHeight; }
  buildings.push({ kind, flags, h, roofHeight, outer, box: q, cx: (q[0] + q[2]) / 2, cz: (q[1] + q[3]) / 2, variant: Math.abs(id * 2654435761) % 251 });
}
for (const w of data.ways) {
  const t = w.tags;
  if (w.closed) { const ring = openRing(project(w.ll)); if (t.building && t.building !== 'no') { addBuilding(t, ring, w.id); continue; } if (!t.highway) addArea(t, ring, []); }
  const l = lineOf(t);
  if (!l) continue;
  // Where the cut road lies, its own line is left out
  const p = densify(simplify(project(w.ll), 0.15), ownWays.has(w.id) ? 6 : 40), own = ownWays.has(w.id);
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (own) { const under = [0.15, 0.5, 0.85].every((t) => { const s = index.locate(p[i] + (p[i + 2] - p[i]) * t, p[i + 1] + (p[i + 3] - p[i + 1]) * t); return s.i >= 0 && Math.abs(s.d) < 5; }); if (under) continue; }
    bin(bbox(p.slice(i, i + 4)), l.width / 2 + 1, (q) => { const last = q.lines.at(-1); if (last?.p === p && last.to === i) last.to = i + 2; else q.lines.push({ ...l, p, from: i, to: i + 2 }); });
  }
}
for (const r of data.rels) if (r.tags.type === 'multipolygon') { if (r.tags.building) for (const { outer } of assemble(r)) addBuilding(r.tags, outer, r.id); else if (areaKind(r.tags) >= 0) for (const { outer, holes } of assemble(r)) addArea(r.tags, outer, holes); }
areas.sort((a, b) => a.kind - b.kind || b.a - a.a);
for (const a of areas) bin(bbox(a.outer), 0, (t) => t.areas.push(a));
for (const b of buildings) bin(b.box, 0, (t) => t.buildings.push(b));
const single = project(data.trees);
for (let i = 0; i < single.length; i += 2) tiles.get(key(Math.floor(single[i] / T), Math.floor(single[i + 1] / T)))?.trees.push(single[i], single[i + 1]);

// --- write ----------------------------------------------------------------------
console.time('write');
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (/^-?\d+_-?\d+\.bin$/.test(f)) fs.rmSync(path.join(outDir, f));
fs.writeFileSync(path.join(outDir, 'road.bin'), roadBytes);
const rand = (() => { let a = 383; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
const stamp = createHash('sha1'), rows = {}, edge = {}, stats = { tiles: 0, fine: 0, bytes: 0, max: 0, trees: 0, mostTrees: 0, buildings: buildings.length, onRoad };
for (const [k, t] of [...tiles].sort(([, a], [, b]) => a.i - b.i || a.j - b.j)) {
  const ox = (t.i + 0.5) * T, oz = (t.j + 0.5) * T, rect = [t.i * T, t.j * T, (t.i + 1) * T, (t.j + 1) * T];
  const local = (r) => r.map((v, q) => v - (q & 1 ? oz : ox));
  // Terrain. Along the edge to a coarse neighbour the fine nodes lie on its straight lines
  const step = t.fine ? FINE : HEIGHT_STEP, n = T / step + 1, m = step / FINE, every = HEIGHT_STEP / FINE;
  const node = (p, q) => grid.node(t.i * (T / FINE) + p, t.j * (T / FINE) + q), abs = new Float64Array(n * n);
  const coarse = (di, dj) => !(tiles.get(key(t.i + di, t.j + dj))?.fine ?? false);
  for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) {
    let h = node(p * m, q * m);
    if (t.fine) {
      const alongZ = (p === 0 && coarse(-1, 0)) || (p === n - 1 && coarse(1, 0)), alongX = (q === 0 && coarse(0, -1)) || (q === n - 1 && coarse(0, 1));
      if (alongZ && q % every) { const f = (q % every) / every, a = q - (q % every); h = node(p, a) * (1 - f) + node(p, a + every) * f; }
      else if (alongX && p % every) { const f = (p % every) / every, a = p - (p % every); h = node(a, q) * (1 - f) + node(a + every, q) * f; }
    }
    if (Number.isNaN(h)) throw new Error(`no heights in ${k}`);
    abs[p * n + q] = h;
  }
  const base = Math.round(abs.reduce((s, v) => s + v, 0) / abs.length), heights = Float32Array.from(abs, (v) => v - base);
  const at = (x, z) => { const u = Math.max(0, Math.min(n - 1.001, (x - rect[0]) / step)), v = Math.max(0, Math.min(n - 1.001, (z - rect[1]) / step)), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, o = i * n + j; return fu > fv ? heights[o] + (heights[o + n] - heights[o]) * fu + (heights[o + n + 1] - heights[o + n]) * fv : heights[o] + (heights[o + 1] - heights[o]) * fv + (heights[o + n + 1] - heights[o + 1]) * fu; };
  const outAreas = [];
  for (const a of t.areas) { const outer = clipRing(a.outer, rect); if (outer && areaOf(outer) > 8) outAreas.push({ kind: a.kind, rings: [outer, ...a.holes.map((h) => clipRing(h, rect)).filter((h) => h && areaOf(h) > 8)].slice(0, 255) }); }
  // Forest: dense where one drives past, thinner further off, where the colour of the ground does the rest
  const trees = [], seen = new Set();
  const plant = (x, z, gap) => {
    const g = `${Math.floor(x / gap)},${Math.floor(z / gap)}`;
    if (seen.has(g)) return;
    const s = index.locate(x, z);
    if (s.i >= 0 && Math.abs(s.d) < road.half[s.i] + 3.2) return;
    for (const l of t.lines) for (let q = l.from; q < l.to; q += 2) if (dist2(x, z, l.p[q], l.p[q + 1], l.p[q + 2], l.p[q + 3]) < (l.width / 2 + 0.9) ** 2) return;
    if (t.buildings.some((b) => x > b.box[0] - 2 && x < b.box[2] + 2 && z > b.box[1] - 2 && z < b.box[3] + 2)) return;
    seen.add(g); trees.push(x - ox, z - oz);
  };
  for (let q = 0; q < t.trees.length; q += 2) plant(t.trees[q], t.trees[q + 1], 3);
  const woods = outAreas.filter((a) => a.kind === AREA.wood), far = roadFrom(...rect) > 260, beside = around(...rect);
  for (let x = rect[0]; x < rect[2]; x += 5.6) for (let z = rect[1]; z < rect[3]; z += 5.6) {
    const px = x + rand() * 5.6, pz = z + rand() * 5.6, r = rand(), d = far ? 400 : roadFrom(px, pz, px, pz, beside);
    if (px >= rect[2] || pz >= rect[3] || r > (d < 45 ? 0.95 : d < 110 ? 0.42 : d < 220 ? 0.18 : 0.1)) continue;
    if (woods.some((a) => inRing(px, pz, a.rings[0]) && !a.rings.slice(1).some((h) => inRing(px, pz, h)))) plant(px, pz, 2.4);
  }
  const bytes = encodeTile({
    step, base, heights, cells: [[-T / 2, -T / 2, T / 2, T / 2]], areas: outAreas.map((a) => ({ kind: a.kind, rings: a.rings.map(local) })),
    lines: t.lines.map((l) => ({ kind: l.kind, pave: l.pave, flags: l.flags, width: l.width, pts: local(l.p.slice(l.from, l.to + 2)) })).sort((a, b) => a.kind - b.kind),
    buildings: t.buildings.map((b) => {
      const g = []; for (let i = 0; i < b.outer.length; i += 2) g.push(at(b.outer[i], b.outer[i + 1]));
      const ground = Math.max(at(b.cx, b.cz), (Math.max(...g) + Math.min(...g)) / 2), own = Math.floor(b.cx / T) === t.i && Math.floor(b.cz / T) === t.j;
      return { kind: b.kind, ground, drop: ground - Math.min(...g) + 0.3, flags: own ? b.flags : b.flags | B_HIDDEN, variant: b.variant, height: b.h, minHeight: 0, roofHeight: b.roofHeight, wall: 0, roof: 0, rings: [local(b.outer)] };
    }),
    decks: [], passages: [], trees, bumps: [],
  });
  fs.writeFileSync(path.join(outDir, `${k}.bin`), bytes);
  stamp.update(bytes);
  ((core.has(k) ? rows : edge)[t.i] ??= []).push(t.j);
  stats.tiles++; stats.fine += t.fine ? 1 : 0; stats.bytes += bytes.length; stats.max = Math.max(stats.max, bytes.length); stats.trees += trees.length / 2; stats.mostTrees = Math.max(stats.mostTrees, trees.length / 2);
}
stamp.update(roadBytes);
if (fs.existsSync(path.join(outDir, 'far.bin'))) stamp.update(fs.readFileSync(path.join(outDir, 'far.bin')));
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ v: stamp.digest('hex').slice(0, 10), rows, edge }));
console.timeEnd('write');
console.log(stats, `x ${Math.min(...Object.keys(rows))}..${Math.max(...Object.keys(rows))}, z ${Math.min(...Object.values(rows).flat())}..${Math.max(...Object.values(rows).flat())}`);

// --- what the GPS and the map of the whole region follow: metres, 4 m tolerance ----------------------------------------
{
  const lines = [...LINKS.map(([a, b]) => route(graph, a, b).pts), ...MOUNTAIN_ROADS.map((q) => chain(graph, { ...q, trim: undefined }).map((o) => o.p))].map((l) => l.map((p) => p.map(Math.round)));
  // It turns only where two lines share a point: an end on another line stays a point of that one
  const ends = new Set(lines.flatMap((l) => [l[0], l.at(-1)]).map(String));
  const roads = lines.map((l) => {
    const out = [...l[0]];
    for (let i = 1, from = 0; i < l.length; i++) if (i === l.length - 1 || ends.has(String(l[i]))) { out.push(...simplify(l.slice(from, i + 1).flat(), 4).slice(2)); from = i; }
    return out;
  });
  // A road that begins a few metres beside another one: that one goes through the point nearest to it, and it starts there
  for (const l of roads) for (const last of [false, true]) {
    const p = last ? l.slice(-2) : l.slice(0, 2);
    if (roads.some((m) => m !== l && m.some((v, i) => i % 2 === 0 && v === p[0] && m[i + 1] === p[1]))) continue;
    let best = { d: 40 };
    for (const m of roads) if (m !== l) for (let i = 2; i < m.length; i += 2) {
      const [ax, az, dx, dz] = [m[i - 2], m[i - 1], m[i] - m[i - 2], m[i + 1] - m[i - 1]], k = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1)));
      const q = [Math.round(ax + k * dx), Math.round(az + k * dz)], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) best = { d, m, i, q };
    }
    if (!best.m) continue;
    best.m.splice(best.i, 0, ...best.q);
    if (last) l.push(...best.q); else l.unshift(...best.q);
  }
  fs.writeFileSync(path.join(outDir, 'gps.json'), JSON.stringify({ roads }));
}

// --- rally stages: gates of a race along the axis, no more of them than a race may have ------------------------------
const GATES = 32, GAP = 45;
const stages = STAGES.flatMap(([id, name, pass, from, to]) => {
  const nearest = ([x, z], [a, b] = [0, road.n - 1]) => { let m = a; for (let i = a; i <= b; i++) if (Math.hypot(road.xz[i * 2] - x, road.xz[i * 2 + 1] - z) < Math.hypot(road.xz[m * 2] - x, road.xz[m * 2 + 1] - z)) m = i; return m; };
  const s = nearest(from), part = parts.find(([a, b]) => s >= a && s <= b), e = nearest(to, part);
  for (const [i, p] of [[s, from], [e, to]]) if (Math.hypot(road.xz[i * 2] - p[0], road.xz[i * 2 + 1] - p[1]) > 90) throw new Error(`${name}: ${p} is not on its road`);
  if (e <= s) throw new Error(`${name}: runs against its road`);
  const length = road.way[e] - road.way[s], n = Math.min(GATES, Math.floor(length / GAP) + 1), points = [];
  for (let k = 0, i = s; k < n; k++) { while (i < e && road.way[i] - road.way[s] < (length * k) / (n - 1)) i++; points.push(Math.round(road.xz[i * 2]), Math.round(road.xz[i * 2 + 1])); }
  const y = Array.from(road.y.slice(s, e + 1)), swap = [], back = name.split(' – ').reverse().join(' – ');
  for (let k = points.length - 2; k >= 0; k -= 2) swap.push(points[k], points[k + 1]);
  const climb = [0, 0]; let at = y[0]; for (const v of y) if (Math.abs(v - at) > 2) { climb[v > at ? 0 : 1] += Math.abs(v - at); at = v; }
  const about = { pass, length: Math.round(length) };
  return [{ id, name, ...about, climb: Math.round(climb[0]), points }, { id: `${id}-back`, name: back, ...about, climb: Math.round(climb[1]), points: swap }];
});
fs.writeFileSync(path.join(import.meta.dirname, '../../src/race/stages.json'), `[\n${stages.map((q) => JSON.stringify(q)).join(',\n')}\n]\n`);
for (const q of stages) console.log(`${q.name}: ${q.length} m, up ${q.climb} m, ${q.points.length / 2} gates`);
