/**
 * Regions other than Wrocław for build-tiles.mjs, each written to its own folder in public/city.
 *
 *   node scripts/city/build-tiles.mjs poznan.v8 nmt-folder public/city/poznan --region poznan
 *   node scripts/city/build-tiles.mjs gokart.v8 nmt-folder public/city/gokart --region gokart
 *   node scripts/city/build-tiles.mjs trasa.v8 nmt-folder public/city/trasa --region trasa
 *   node scripts/city/build-tiles.mjs south.v8 nmt-folder public/city/trasa-sowie --region trasa-sowie
 *
 * poznan: the surroundings of Tor Poznań. Map: osm-overpass.mjs 52.386,16.755,52.448,16.855; heights: squares 505_345,
 *   505_350, 510_345 and 510_350 (address in heights.mjs).
 * tor-poznan: the six tiles Tor Poznań itself stands on, with its woods, service roads and the viaduct of the way in.
 *   Their heights come from the tiles in public/city/poznan, so any folder will do for nmt-folder. Same map as poznan:
 *   node scripts/city/build-tiles.mjs poznan.v8 empty-folder folder/tor-poznan --region tor-poznan
 *   then clear-streets.mjs and aerial.mjs on that folder, and copy its *.bin over those in public/city/poznan (new `v` in index.json).
 * gokart: the surroundings of GoKart Poznań. Map: osm-overpass.mjs (or osm-api.mjs) 52.361,16.957,52.389,17.006; heights:
 *   square 500_360. Then mend-tiles, level-rails, grade-streets and clear-streets as for the others.
 * trasa: the strip along the road from Wrocław to it (trasa-line.json: the quickest way there and
 *   back on the map, in decimetres, with the OSM ways it runs on), between the tiles of these two, which have to
 *   be in public/city already. Map: osm-extract.mjs dolnoslaskie.osm.pbf a.v8 16.68,51.16,17.14,51.66 and
 *   wielkopolskie.osm.pbf b.v8 16.33,51.50,17.05,52.50, put together by osm-join.mjs. Heights: every square under it.
 * trasa-sowie: the same along the way to Góry Sowie (trasa-sowie-line.json, made by route-line.mjs), between the tiles of
 *   Wrocław and sowie (build-region.mjs), with its map and heights. Of these two it opens the outermost tiles on the way.
 * krzywa: the surroundings of Tor Krzywa, as poznan. Map for it and for the way there: osm-extract.mjs
 *   dolnoslaskie.osm.pbf west.v8 15.66,50.98,17.12,51.40; heights: every square under it (heights-mapterhorn.py).
 * trasa-krzywa: the DK5 and the A4 from Wrocław to it (trasa-krzywa-line.json), between the tiles of these two.
 *
 * obwodnica: the eastern ring road from Siechnice to the S8 at Długołęka (obwodnica-line.json), with the map of Wrocław.
 *   Build it into any folder of that name, then join-tiles.mjs moves it into public/city.
 * poznan-miasto: Poznań within its administrative limits, between the tiles of poznan, gokart and trasa, which have to be in
 *   public/city already; it opens the outermost ones within the limits. Map: osm-extract.mjs wielkopolskie.osm.pbf
 *   poznan.v8 16.68,52.26,17.12,52.54; heights: squares 490_340 to 515_370 (heights-mapterhorn.py).
 * bielany: Bielany Wrocławskie, between the tiles of Wrocław and those of trasa-sowie, with the map of Wrocław and squares
 *   350_350 to 355_360. It opens the outermost tiles of both there; then as with obwodnica.
 *   Those of trasa-sowie within it have since moved to public/city, where traffic and GPS see them.
 *
 * The same input gives the same files.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { KRZYWA_LEVEL, KRZYWA_PLATE } from '../../src/city/krzywaSite.ts';
import { GOKART_AT, gokartDistance } from '../../src/city/gokartSite.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { POZNAN_LEVEL, POZNAN_PLATE } from '../../src/city/poznanSite.ts';
import { POZNAN_LINE, poznanClear, poznanGroundAt } from '../../src/utils/poznanTrack.ts';
import { decodeRoad, RoadIndex } from '../../src/city/mountainRoad.ts';
import { decodeTile, HEIGHT_N, HEIGHT_STEP, L_BRIDGE, LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';
import { HALL_ZERO, siteWeight } from './heights.mjs';

const T = TILE_SIZE;
const CITY = path.join(import.meta.dirname, '../../public/city');

/** A stamp made of the files themselves */
function finish(outDir) {
  const stamp = createHash('sha1');
  for (const f of fs.readdirSync(outDir).sort()) if (f !== 'index.json') stamp.update(fs.readFileSync(path.join(outDir, f)));
  return stamp.digest('hex').slice(0, 10);
}

/** The surroundings of a circuit that has a map of its own */
function circuit(plate, level) {
  const [x0, z0, x1, z1] = plate, zero = HALL_ZERO + level; // the circuit is height 0
  const from = (x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
  return {
    SITE_RECTS: [plate], isOnSite: (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1, finish,
    bounds: { X_MIN: x0 - 2500, X_MAX: x1 + 2500, Z_MIN: z0 - 2500, Z_MAX: z1 + 2500 },
    // Level with the circuit at its edge, the real ground from 180 m away
    fine: (raw) => (x, z) => { const h = raw(x, z); return Number.isNaN(h) ? 0 : (h - zero) * siteWeight(x, z, from(x, z)); },
    // A kilometre of real surroundings, and one more ring of tiles as scenery
    addTiles(around) { for (let x = x0; x <= x1; x += 100) for (let z = z0; z <= z1; z += 100) around(x, z, 1000); },
  };
}

/** The way in from ul. Rzemieślnicza to the paddock: the ways that climb over the circuit in order, then the others */
const OVER_TRACK = [32059074, 457508870, 175404340, 457508871, 32059071], INFIELD = [302972590, 215071428];
/** Top of the viaduct: a car passes below its slab. Level so far to both sides, then down within that far, round at both ends (m) */
const CREST = 5.7, LEVEL_TOP = 10, DESCENT = 122, ROUND = 30;
function torPoznan() {
  const old = oldGround(['poznan']), [x0, z0, x1, z1] = POZNAN_PLATE;
  const onPlate = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  const points = (w) => { const p = []; for (let i = 0; i < w.ll.length; i += 2) p.push(lonLatToHall(w.ll[i], w.ll[i + 1])); return p; };
  /** The game draws the circuit itself: a little above the ground of the tiles */
  const underCircuit = (x, z) => { for (let a = -20; a <= 20; a += 4) for (let b = -20; b <= 20; b += 4) if (poznanGroundAt(x + a, z + b) !== 'grass') return true; return false; };
  const way = []; // x, z, distance from the middle of the viaduct's level part
  const climb = (s) => {
    const d = Math.abs(s) - LEVEL_TOP, slope = CREST / (DESCENT - ROUND);
    if (d <= 0) return CREST;
    if (d >= DESCENT) return 0;
    return d < ROUND ? CREST - (slope * d * d) / (2 * ROUND) : d > DESCENT - ROUND ? (slope * (DESCENT - d) ** 2) / (2 * ROUND) : CREST - slope * (d - ROUND / 2);
  };
  const at = (x, z) => {
    let best = Infinity, s = 0;
    for (let i = 1; i < way.length; i++) {
      const [a, b] = [way[i - 1], way[i]], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l));
      const d = Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
      if (d < best) { best = d; s = a[2] + (b[2] - a[2]) * t; }
    }
    return s;
  };
  return {
    SITE_RECTS: [], isOnSite: () => false, finish,
    bounds: { X_MIN: x0 - 1000, X_MAX: x1 + 1000, Z_MIN: z0 - 1000, Z_MAX: z1 + 1000 },
    fine: () => (x, z) => { const h = old.at(x, z); return Number.isNaN(h) ? 0 : h; },
    shape(x, z, h) { if (onPlate(x, z)) return underCircuit(x, z) ? -0.1 : 0; const was = old.node(x, z); return Number.isNaN(was) ? h : was; },
    tagsOf(w) {
      const t = w.tags;
      if (OVER_TRACK.includes(w.id) || INFIELD.includes(w.id)) return { ...t, width: '6', surface: 'asphalt' };
      if (t.landuse === 'raceway') return { landuse: 'grass' };
      const p = points(w);
      if (!p.some(([x, z]) => onPlate(x, z))) return t;
      // Run-offs, gravel traps and what would stand in the way of the game's own circuit and buildings
      if (t.area === 'yes' || t.natural === 'sand') return {};
      if (t.building) for (const [x, z] of p) for (const a of [-3, 0, 3]) for (const b of [-3, 0, 3]) if (poznanClear(x + a, z + b, 12)) return {};
      return t;
    },
    /** Service roads end where the circuit begins */
    prepare(roads) {
      for (const id of OVER_TRACK) for (const q of roads.filter((w) => w.id === id)) for (let i = way.length ? 2 : 0; i < q.pts.length; i += 2) way.push([q.pts[i], q.pts[i + 1], way.length ? way.at(-1)[2] + Math.hypot(q.pts[i] - way.at(-1)[0], q.pts[i + 1] - way.at(-1)[1]) : 0]);
      let top = [Infinity, 0];
      for (let i = 1; i < way.length; i++) for (let k = 0; k < 20; k++) {
        const [a, b] = [way[i - 1], way[i]], [x, z, s] = a.map((v, n) => v + ((b[n] - v) * k) / 20);
        for (let j = 0; j < POZNAN_LINE.x.length; j++) { const d = Math.hypot(POZNAN_LINE.x[j] - x, POZNAN_LINE.z[j] - z); if (d < top[0]) top = [d, s]; }
      }
      for (const p of way) p[2] -= top[1];
      console.log(`way in: ${Math.round(way.at(-1)[2] - way[0][2])} m, over the circuit ${Math.round(top[1])} m from its start`);
      for (let n = roads.length - 1; n >= 0; n--) {
        const w = roads[n], p = w.pts;
        if (OVER_TRACK.includes(w.id) || !p.some((_, i) => i % 2 === 0 && onPlate(p[i], p[i + 1]))) continue;
        const parts = [];
        let cur = null;
        for (let i = 2; i < p.length; i += 2) {
          const steps = Math.ceil(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 4) || 1;
          for (let k = i === 2 ? 0 : 1; k <= steps; k++) {
            const x = p[i - 2] + ((p[i] - p[i - 2]) * k) / steps, z = p[i - 1] + ((p[i + 1] - p[i - 1]) * k) / steps;
            if (onPlate(x, z) && poznanClear(x, z, w.kind >= LINE.service ? 1 : 3)) cur = null;
            else if (cur) cur.push(x, z);
            else parts.push((cur = [x, z]));
          }
        }
        roads.splice(n, 1, ...parts.filter((q) => q.length > 6).map((pts) => ({ ...w, pts })));
      }
    },
    setHeights(w, densify) {
      if (!OVER_TRACK.includes(w.id)) {
        // The other streets keep the ramps and dikes they have in the older tiles
        if (w.kind < LINE.service || w.flags & L_BRIDGE) return false;
        const p = densify(w.pts, 10), n = p.length - 2;
        const y = p.flatMap((_, i) => { if (i % 2) return []; const a = Math.max(0, i - 2), b = Math.min(n, i + 2), h = old.deck(p[i], p[i + 1], p[b] - p[a], p[b + 1] - p[a + 1]); return [Number.isNaN(h) ? undefined : h]; });
        if (y.every((h) => h === undefined)) return false;
        w.pts = p; w.fixed = y;
        return true;
      }
      w.pts = densify(w.pts, 5);
      w.fixed = w.pts.flatMap((_, i) => { if (i % 2) return []; const h = climb(at(w.pts[i], w.pts[i + 1])); return [h > 0.02 ? Math.max(h, old.at(w.pts[i], w.pts[i + 1])) : undefined]; });
      return true;
    },
    addTiles(around) { for (let i = Math.floor(x0 / T); i <= Math.floor(x1 / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor(z1 / T); j++) around((i + 0.5) * T, (j + 0.5) * T, 1); },
    addScenery() {},
    ownTrees: true,
  };
}

/** The fenced ground of the track and its office, a container */
const KART_GROUND = 1341655197, KART_OFFICE = 1341656126;
function gokart() {
  let zero;
  return {
    SITE_RECTS: [], isOnSite: () => false, finish,
    bounds: { X_MIN: GOKART_AT.x - 2000, X_MAX: GOKART_AT.x + 2000, Z_MIN: GOKART_AT.z - 2000, Z_MAX: GOKART_AT.z + 2000 },
    // Height 0 is the track; the real ground from 180 m away
    fine: (raw) => { zero = raw(GOKART_AT.x, GOKART_AT.z); return (x, z) => { const h = raw(x, z); return Number.isNaN(h) ? 0 : (h - zero) * siteWeight(x, z, gokartDistance(x, z)); }; },
    // Paved, but not a car park: the game would park cars on the track
    tagsOf: (w) => (w.id === KART_GROUND ? { landuse: 'commercial' } : w.id === KART_OFFICE ? { building: 'service', height: '2.8' } : w.tags),
    addTiles(around) { around(GOKART_AT.x, GOKART_AT.z, 700); },
  };
}

/** Poznań: boundary relation, and the middle of Stary Rynek */
const POZNAN_LIMITS = 2989158, STARY_RYNEK = lonLatToHall(16.934, 52.4082);
/** The tiles around GoKart Poznań have heights of their own (0 = the track): from so far off the two meet, over so many metres */
const KART_REACH = 1800, KART_BLEND = 1500;
function poznanMiasto() {
  const old = oldGround(['poznan', 'gokart', 'trasa']), opened = [], { level, from, to } = { level: POZNAN_LEVEL, ...WAYS.trasa.ramp };
  let mine = [];
  return {
    SITE_RECTS: [], isOnSite: () => false, boundary: POZNAN_LIMITS, centre: STARY_RYNEK,
    bounds: { X_MIN: -165500, X_MAX: -138500, Z_MIN: 5500, Z_MAX: 32000 },
    // Its map is made of pictures and gps-poznan.bin
    finish(outDir) { fs.rmSync(path.join(outDir, 'overview.json')); old.enter(opened); return finish(outDir); },
    opened: () => opened,
    fine(raw) {
      const kart = raw(GOKART_AT.x, GOKART_AT.z);
      return (x, z) => {
        const h = raw(x, z);
        if (Number.isNaN(h)) return 0;
        const zero = HALL_ZERO + level * Math.max(0, Math.min(1, (x - from) / (to - from)));
        return h - zero - (kart - zero) * (1 - smooth((gokartDistance(x, z) - KART_REACH) / KART_BLEND));
      };
    },
    /** The terrain meets that of the older tiles at their borders */
    shape(x, z, h) { const was = old.node(x, z); return Number.isNaN(was) ? h : was; },
    addTiles() {},
    /** Within the limits, less what is there already */
    settle(wanted) {
      for (const k of [...wanted]) if (old.tile(...k.split('_').map(Number))) { wanted.delete(k); opened.push(k); }
      mine = [...wanted];
    },
    addScenery(wanted) { for (const k of [...mine, ...opened]) { const [i, j] = k.split('_').map(Number); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (!old.tile(i + p, j + q)) wanted.add(`${i + p}_${j + q}`); } },
    ownTrees: true,
  };
}

/** Bielany Wrocławskie (boundary relation 5412115) in tiles: { z index: [first, last x index] } */
export const BIELANY = { 11: [-6, 2], 12: [-5, 2], 13: [-6, 2], 14: [-6, 2], 15: [-4, 2], 16: [-4, 2], 17: [-4, 2], 18: [-3, 0], 19: [-1, 0] };
function bielany() {
  const old = oldGround(['', 'trasa-sowie']), mine = [], opened = [], bounds = { X_MIN: -5000, X_MAX: 3000, Z_MIN: 4000, Z_MAX: 11500 };
  for (const j in BIELANY) for (let i = BIELANY[j][0]; i <= BIELANY[j][1]; i++) (old.tile(i, +j) ? opened : mine).push(`${i}_${j}`);
  const at = (k) => k.split('_').map(Number);
  return {
    SITE_RECTS: [], isOnSite: () => false, bounds,
    // What was only a view so far becomes part of the regions it belongs to
    finish(outDir) { old.enter(opened); return finish(outDir); },
    opened: () => opened,
    fine: (raw) => (x, z) => { const h = raw(x, z) - HALL_ZERO; return Number.isNaN(h) ? 0 : h; },
    /** The terrain meets that of the older tiles at their borders */
    shape(x, z, h) { const was = old.node(x, z); return Number.isNaN(was) ? h : was; },
    addTiles(around) { for (const k of mine) { const [i, j] = at(k); around((i + 0.5) * T, (j + 0.5) * T, 1); } },
    addScenery(wanted) { for (const [i, j] of [...mine, ...opened].map(at)) for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (!old.tile(i + p, j + q)) wanted.add(`${i + p}_${j + q}`); },
    ownTrees: true,
  };
}

// --- the roads from Wrocław to other regions ----------------------------------
/** How far one may leave the road, and how far tiles are loaded around a player (CityTiles.tsx) */
const OPEN = 60, SEEN = 520;
/** The road's own height reaches so far beyond it, and has faded into the terrain there (m) */
const FLAT = 36, FADE = 72;
/** `old`: folders of the regions at both ends; `ramp`: the difference between the heights of the two ends (`level`) is spread between these X or Z (`axis`); `gps`: where the GPS needs a line of its own; `city`: from and to which points of overview.json it uses streets missing there; `gaps`: how many times it leaves the old tiles; `join`: these tiles become part of the old ones */
const WAYS = {
  // From the junction with the S8 on: its slip roads are not in the overview.json of Wrocław
  trasa: { line: 'trasa-line.json', old: ['', 'poznan'], ramp: { level: POZNAN_LEVEL, axis: 0, from: -24000, to: -151000 }, gps: (x) => x < -14_400 },
  // From the last street that is joined to the others in the overview.json of Wrocław to the roundabout in Pieszyce, where the roads of the mountains begin (gps.json there)
  'trasa-sowie': { line: 'trasa-sowie-line.json', old: ['', 'sowie'], gps: (x, z) => x > -2100 && x < 36440 && (x > 500 || z > 6765), city: [[-36, 394], [-3266, 5288]] },
  // The DK5 from Wrocław to Bielany, then the A4 to the junction Krzywa
  'trasa-krzywa': { line: 'trasa-krzywa-line.json', gaps: 2, old: ['', 'krzywa', 'trasa-sowie'], ramp: { level: KRZYWA_LEVEL, axis: 1, from: 14000, to: 90000 }, gps: (x, z) => z > 6765 || (x > -1810 && z > 6600), city: [[-36, 394], [-2092, 6777]] },
  // Two gaps in the tiles of Wrocław itself, from Siechnice to Łany and on to the S8: join-tiles.mjs puts these among them
  obwodnica: { line: 'obwodnica-line.json', old: [''], gaps: 2, join: true },
};
const smooth = (t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** Heights of the tiles that are there already, and the roads of the mountains on them */
function oldGround(dirs) {
  const list = new Map(), edge = new Map(), cache = new Map(), key = (i, j) => `${i}_${j}`;
  const read = (...f) => { const b = fs.readFileSync(path.join(CITY, ...f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  for (const dir of dirs) {
    const index = JSON.parse(fs.readFileSync(path.join(CITY, dir, 'index.json'), 'utf8'));
    for (const part of ['rows', 'edge']) for (const i in index[part]) for (const j of index[part][i]) { list.set(key(i, j), dir); if (part === 'edge') edge.set(key(i, j), dir); }
  }
  const roads = dirs.filter((d) => fs.existsSync(path.join(CITY, d, 'road.bin'))).map((d) => new RoadIndex(decodeRoad(read(d, 'road.bin'))));
  /** Grid of a tile: { h, n nodes along a side, S metres between them } */
  const grid = (k) => {
    let g = cache.get(k);
    if (!g) { const t = decodeTile(read(list.get(k), `${k}.bin`)), n = Math.round(Math.sqrt(t.heights.length)); cache.set(k, (g = { decks: t.decks, h: t.heights.map((v) => v + (t.base ?? 0)), n, S: T / (n - 1) })); }
    return g;
  };
  /** NaN where no old tile has this node of the 20 m grid, its border included */
  const node = (x, z) => {
    const i = Math.floor(x / T), j = Math.floor(z / T);
    for (const p of x % T ? [i] : [i, i - 1]) for (const q of z % T ? [j] : [j, j - 1]) if (list.has(key(p, q))) { const { h, n, S } = grid(key(p, q)); return h[Math.round((x - p * T) / S) * n + Math.round((z - q * T) / S)]; }
    return NaN;
  };
  const has = (x, z) => list.has(key(Math.floor(x / T), Math.floor(z / T)));
  /** The triangles the game drives on */
  const at = (x, z) => {
    if (!has(x, z)) return NaN;
    for (const r of roads) { const h = r.heightAt(x, z); if (!Number.isNaN(h)) return h; }
    const ti = Math.floor(x / T), tj = Math.floor(z / T), { h, n, S } = grid(key(ti, tj)), u = (x - ti * T) / S, v = (z - tj * T) / S, i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v)), fu = u - i, fv = v - j, o = i * n + j, p = h[o], s = h[o + n + 1];
    if (fu > fv) { const q = h[o + n]; return p + (q - p) * fu + (s - q) * fv; }
    const r = h[o + 1];
    return p + (r - p) * fv + (s - r) * fu;
  };
  /** The bridge or ramp there that runs along (dx, dz), NaN without one */
  const deck = (x, z, dx, dz) => {
    if (!has(x, z)) return NaN;
    const ti = Math.floor(x / T), tj = Math.floor(z / T), u = x - (ti + 0.5) * T, v = z - (tj + 0.5) * T, d = Math.hypot(dx, dz) || 1;
    let best = 3, y = NaN;
    for (const l of grid(key(ti, tj)).decks) if (l.kind >= LINE.service) for (let i = 1; i < l.y.length; i++) {
      const [ax, az, bx, bz] = l.pts.slice(i * 2 - 2, i * 2 + 2), ex = bx - ax, ez = bz - az, e = Math.hypot(ex, ez);
      if (!e || Math.abs(ex * dx + ez * dz) < 0.9 * e * d) continue;
      const t = Math.max(0, Math.min(1, ((u - ax) * ex + (v - az) * ez) / (e * e))), off = Math.hypot(u - ax - t * ex, v - az - t * ez);
      if (off < best) { best = off; y = l.y[i - 1] + (l.y[i] - l.y[i - 1]) * t; }
    }
    return y;
  };
  /** The outermost tiles of a region are only scenery: those the way leads through become part of it */
  const enter = (keys) => {
    for (const dir of dirs) {
      const f = path.join(CITY, dir, 'index.json'), index = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const k of keys) {
        const [i, j] = k.split('_').map(Number);
        if (edge.get(k) !== dir || !index.edge[i]?.includes(j)) continue;
        index.edge[i] = index.edge[i].filter((v) => v !== j);
        if (!index.edge[i].length) delete index.edge[i];
        index.rows[i] = [...(index.rows[i] ?? []), j].sort((a, b) => a - b);
        console.log(`opened ${dir || 'wroclaw'} ${k}`);
      }
      fs.writeFileSync(f, JSON.stringify(index));
    }
  };
  return { node, has, at, deck, enter, tile: (i, j) => list.has(key(i, j)) };
}

export function readRoute(file) {
  const d = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, file), 'utf8'));
  return [d.there, d.back].map(({ pts, ways }) => ({ pts: pts.map((v) => v / 10), ways: ways.flatMap(([id, n]) => new Array(n).fill(id)) }));
}

function along({ line, old: ends, ramp, gps, city, gaps = 1, join }) {
  const old = oldGround(ends), lines = readRoute(line), mine = new Set();
  const levelAt = (x, z) => HALL_ZERO + (ramp ? ramp.level * Math.max(0, Math.min(1, ((ramp.axis ? z : x) - ramp.from) / (ramp.to - ramp.from))) : 0);
  for (const { pts, ways } of lines) ways.forEach((id, i) => { if (!old.has(pts[i * 2], pts[i * 2 + 1]) || !old.has(pts[i * 2 + 2], pts[i * 2 + 3])) mine.add(id); });
  const walk = (step, fn) => {
    for (const { pts } of lines) for (let i = 0; i + 3 < pts.length; i += 2) {
      const [ax, az, bx, bz] = pts.slice(i, i + 4), n = Math.ceil(Math.hypot(bx - ax, bz - az) / step) || 1;
      for (let k = 0; k < n; k++) fn(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
    }
  };
  const tilesWithin = (r, all) => {
    const set = new Set();
    walk(25, (x, z) => { for (let i = Math.floor((x - r) / T); i <= Math.floor((x + r) / T); i++) for (let j = Math.floor((z - r) / T); j <= Math.floor((z + r) / T); j++) {
      if (Math.hypot(Math.max(i * T - x, 0, x - (i + 1) * T), Math.max(j * T - z, 0, z - (j + 1) * T)) <= r && (all || !old.tile(i, j))) set.add(`${i}_${j}`);
    } });
    return set;
  };
  const open = tilesWithin(OPEN), seen = tilesWithin(SEEN), near = tilesWithin(1100, true);
  const xs = [...near].map((k) => +k.split('_')[0]), zs = [...near].map((k) => +k.split('_')[1]);
  const at = (raw) => (x, z) => raw(x, z) - levelAt(x, z);
  const inTrasa = (x, z) => near.has(`${Math.floor(x / T)}_${Math.floor(z / T)}`);

  /** Pieces of both carriageways: { ax, az, bx, bz, way, ya, yb, gap }, and an index of them */
  let pieces = [];
  const C = 100, cells = new Map(), ck = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  /** Nearest piece: [distance, height, piece] */
  const nearest = (x, z, test) => {
    let best = null;
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const s of cells.get(ck(x + p * C, z + q * C)) ?? []) {
      if (test && !test(s)) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l)) : 0;
      const d = Math.hypot(x - s.ax - t * dx, z - s.az - t * dz);
      if (!best || d < best[0]) best = [d, s.ya + (s.yb - s.ya) * t, s];
    }
    return best;
  };
  /** Older tiles the way passes: some of them were only a view */
  const doors = () => {
    const set = new Set();
    for (const { pts } of lines) {
      const p = [];
      for (let i = 0; i + 3 < pts.length; i += 2) { const [ax, az, bx, bz] = pts.slice(i, i + 4), n = Math.ceil(Math.hypot(bx - ax, bz - az) / 10) || 1; for (let k = 0; k < n; k++) p.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); }
      p.forEach(([x, z]) => {
        if (!old.has(x, z)) return;
        for (const a of [-20, 20]) for (const b of [-20, 20]) set.add(`${Math.floor((x + a) / T)}_${Math.floor((z + b) / T)}`);
      });
    }
    return set;
  };
  const gauss = (y, sigma, step) => {
    const n = Math.round((sigma * 3) / step), k = Array.from({ length: 2 * n + 1 }, (_, i) => Math.exp(-(((i - n) * step) ** 2) / (2 * sigma * sigma)));
    // Beyond the ends the slope carries on
    const get = (i) => (i < 0 ? 2 * y[0] - y[Math.min(y.length - 1, -i)] : i >= y.length ? 2 * y.at(-1) - y[Math.max(0, 2 * y.length - 2 - i)] : y[i]);
    return y.map((_, i) => { let s = 0, w = 0; for (let q = -n; q <= n; q++) { s += get(i + q) * k[q + n]; w += k[q + n]; } return s / w; });
  };
  return {
    SITE_RECTS: [], isOnSite: () => false, finish(outDir) { if (!join) writeGps(outDir, lines, gps, city); old.enter(doors()); return finish(outDir); },
    bounds: { X_MIN: Math.min(...xs) * T, X_MAX: (Math.max(...xs) + 1) * T, Z_MIN: Math.min(...zs) * T, Z_MAX: (Math.max(...zs) + 1) * T },
    skip: (x, z) => !inTrasa(x, z) && !inTrasa(x - 1, z) && !inTrasa(x, z - 1) && !inTrasa(x - 1, z - 1),
    fine: (raw) => { const f = at(raw); return (x, z) => { if (!inTrasa(x, z)) return 0; const h = f(x, z); return Number.isNaN(h) ? 0 : h; }; },
    /** Short tunnels under crossings for animals, which the tiles cannot show: an open cutting instead */
    tagsOf: (w) => (mine.has(w.id) ? { ...w.tags, level: undefined, ...((w.tags.tunnel || w.tags.covered) && { tunnel: undefined, covered: undefined, gap: true }) } : w.tags),
    /** The height of the road: the real one, smoothed, with bridges and tunnels as straight gaps */
    prepare(roads, terrain) {
      const tags = new Map(roads.filter((w) => mine.has(w.id)).map((w) => [w.id, w]));
      for (const id of mine) if (!tags.has(id)) throw new Error(`way ${id} of the route is not on the map`);
      const STEP = 10, made = [];
      for (const { pts, ways } of lines) {
        const p = [];
        ways.forEach((way, i) => {
          const [ax, az, bx, bz] = pts.slice(i * 2, i * 2 + 4), n = Math.ceil(Math.hypot(bx - ax, bz - az) / STEP) || 1;
          for (let k = 0; k < n; k++) p.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, way });
        });
        p.push({ x: pts.at(-2), z: pts.at(-1), way: ways.at(-1) });
        // One run outside the old tiles after another, with some of the old road at both ends
        let s = 0;
        p.forEach((q, i) => { q.s = s += i ? Math.hypot(q.x - p[i - 1].x, q.z - p[i - 1].z) : 0; q.old = old.at(q.x, q.z); });
        // The seam may lie on a bridge
        if (join) p.forEach((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], y = old.deck(q.x, q.z, b.x - a.x, b.z - a.z); if (!Number.isNaN(y)) q.old = y; });
        for (let i = 0; i < p.length;) {
          if (!Number.isNaN(p[i].old)) { i++; continue; }
          let a = i, b = i;
          while (b + 1 < p.length && Number.isNaN(p[b + 1].old)) b++;
          i = b + 1;
          while (a > 0 && !stopAt(p, a, b, -1)) a--;
          while (b < p.length - 1 && !stopAt(p, a, b, 1)) b++;
          i = b + 1; // gaps close to each other are one
          made.push(Object.assign(p.slice(a, b + 1), { back: pts === lines[1].pts }));
        }
      }
      for (const run of made) {
        const gap = (q) => { const w = tags.get(q.way); return !!w && (!!(w.flags & L_BRIDGE) || w.gap); };
        let y = run.map((q, i) => (!Number.isNaN(q.old) ? q.old : gap(q) || (i && gap(run[i - 1])) ? NaN : terrain.fine(q.x, q.z)));
        fill(y, run);
        // Even steps for the smoothing
        const L = run.at(-1).s - run[0].s, n = Math.max(2, Math.round(L / STEP)), even = [];
        for (let i = 0, k = 0; k <= n; k++) { const s = run[0].s + (L * k) / n; while (i < run.length - 2 && run[i + 1].s < s) i++; even.push(y[i] + ((y[i + 1] - y[i]) * (s - run[i].s)) / (run[i + 1].s - run[i].s || 1)); }
        const soft = gauss(even, 90, L / n);
        run.forEach((q) => { const u = ((q.s - run[0].s) / L) * n, i = Math.min(n - 1, Math.floor(u)); q.y = soft[i] + (soft[i + 1] - soft[i]) * (u - i); });
        // Meet the old tiles at their edge
        const ends = run.flatMap((q, i) => (i && Number.isNaN(q.old) !== Number.isNaN(run[i - 1].old) ? [Number.isNaN(q.old) ? run[i - 1] : q] : [])).map((e) => [e.s, e.old - e.y]);
        for (const q of run) if (Number.isNaN(q.old)) for (const [s, d] of ends) q.y += d * (1 - smooth(Math.abs(q.s - s) / 250)); else q.y = q.old;
      }
      const add = (run) => {
        for (let i = 1; i < run.length; i++) {
          const [a, b] = [run[i - 1], run[i]], w = tags.get(a.way);
          const s = { ax: a.x, az: a.z, bx: b.x, bz: b.z, ya: a.y, yb: b.y, way: a.way, gap: !!w && !!(w.flags & L_BRIDGE) };
          pieces.push(s);
          for (const k of new Set([ck(s.ax, s.az), ck(s.bx, s.bz)])) (cells.get(k) ?? cells.set(k, []).get(k)).push(s);
        }
      };
      if (made.length !== 2 * gaps) throw new Error(`the route leaves the old tiles ${made.length} times`);
      // Carriageways side by side share one height, that of the way there
      for (const run of made) if (!run.back) add(run);
      for (const run of made) if (run.back) {
        run.forEach((q, i) => {
          const o = run[Math.min(run.length - 1, i + 1)], l = run[Math.max(0, i - 1)], dx = o.x - l.x, dz = o.z - l.z, d = Math.hypot(dx, dz) || 1;
          const n = nearest(q.x, q.z, (s) => ((s.bx - s.ax) * dx + (s.bz - s.az) * dz) / (d * (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1)) < -0.9 || s.way === q.way);
          q.mix = n && Number.isNaN(q.old) && (!ramp || n[0] > 5 || n[2].way === q.way) ? 1 - smooth((n[0] - 40) / 50) : 0;
          q.other = n?.[1] ?? 0;
        });
        const m = gauss(run.map((q) => q.mix), 40, STEP);
        run.forEach((q, i) => { if (q.mix > 0) q.y += (q.other - q.y) * Math.min(q.mix, Math.max(0, m[i] * 2 - 1)); });
        add(run);
      }
      let steep = 0, where = '';
      for (const s of pieces) { const g = Math.abs(s.yb - s.ya) / (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1); if (g > steep) { steep = g; where = `${Math.round(s.ax)},${Math.round(s.az)}`; } }
      console.log(`route: ${Math.round(pieces.reduce((l, s) => l + Math.hypot(s.bx - s.ax, s.bz - s.az), 0) / 1000)} km of carriageway, slope up to ${(steep * 100).toFixed(1)}% at ${where}`);
    },
    /** The streets of the route follow it, on their own bridges or on the terrain made to fit */
    setHeights(w, densify) {
      if (!mine.has(w.id)) {
        // A slip road keeps to it while the two run side by side
        if (w.kind === LINE.stream || w.flags & L_BRIDGE) return false;
        const p = densify(w.pts, 10);
        const beside = (i) => {
          // What passes under a bridge of the route stays under it
          const over = nearest(p[i], p[i + 1]);
          if (over && over[2].gap && over[0] < 11) return over[1] - 5;
          // What joins it does so at its height
          if (over && !over[2].gap && over[0] < 8 && w.kind >= LINE.service) return over[1];
          const a = Math.max(0, i - 2), b = Math.min(p.length - 2, i + 2), dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], d = Math.hypot(dx, dz) || 1;
          const n = nearest(p[i], p[i + 1], (s) => Math.abs((s.bx - s.ax) * dx + (s.bz - s.az) * dz) / (d * (Math.hypot(s.bx - s.ax, s.bz - s.az) || 1)) > 0.9);
          return n && n[0] < 14 && w.kind >= LINE.service ? n[1] : undefined;
        };
        const y = p.flatMap((_, i) => (i % 2 ? [] : [beside(i)]));
        if (y.every((v) => v === undefined)) return false;
        w.pts = p;
        w.fixed = y;
        w.bank = true;
        return true;
      }
      const p = densify(w.pts, 10), y = [];
      for (let i = 0; i < p.length; i += 2) { const n = nearest(p[i], p[i + 1], (s) => s.way === w.id); y.push(n && n[0] < 25 ? n[1] : undefined); } // beyond the last piece built
      w.pts = p;
      w.fixed = y;
      return true;
    },
    shape(x, z, h) {
      const was = old.node(x, z);
      if (!Number.isNaN(was)) return was;
      const n = nearest(x, z);
      if (!n) return h;
      // Under a bridge the ground stays, but clear of it
      if (n[2].gap) return n[0] < FLAT ? Math.min(h, n[1] - 0.5) : h;
      return h + (n[1] - h) * (1 - smooth((n[0] - FLAT) / (FADE - FLAT)));
    },
    addTiles(around) { for (const k of open) { const [i, j] = k.split('_').map(Number); around((i + 0.5) * T, (j + 0.5) * T, 1); } },
    addScenery(wanted) { for (const k of seen) wanted.add(k); },
    opened: () => (join ? doors() : []),
    ownTrees: true, // a tile does not depend on the others
  };
  function stopAt(p, a, b, way) {
    const i = way < 0 ? a : b;
    if (Number.isNaN(p[i].old)) return false;
    let n = 0;
    for (let k = i; k >= 0 && k < p.length && !Number.isNaN(p[k].old); k -= way) n++;
    return n > 40;
  }
  function fill(y, run) {
    for (let i = 0; i < y.length; i++) {
      if (!Number.isNaN(y[i])) continue;
      let b = i;
      while (b < y.length && Number.isNaN(y[b])) b++;
      const p = y[i - 1] ?? y[b], q = y[b] ?? p, s0 = run[Math.max(0, i - 1)].s, s1 = run[Math.min(y.length - 1, b)].s;
      for (; i < b; i++) y[i] = p + ((q - p) * (run[i].s - s0)) / (s1 - s0 || 1);
    }
  }
}

/** What the GPS follows (gps.json): both carriageways outside the older tiles, whole metres, 3 m tolerance */
function writeGps(outDir, lines, wanted, city) {
  const thin = (p, a, b, out) => {
    let far = 0, at = -1;
    const [ax, az] = p[a], [bx, bz] = p[b], l = Math.hypot(bx - ax, bz - az) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - ax) * (bz - az) - (p[i][1] - az) * (bx - ax)) / l; if (d > far) { far = d; at = i; } }
    if (far > 3) { thin(p, a, at, out); thin(p, at, b, out); } else out.push(p[b]);
  };
  const line = (kept) => { const r = [kept[0]]; thin(kept, 0, kept.length - 1, r); return r.flat().map(Math.round); };
  const all = lines.map(({ pts }) => Array.from({ length: pts.length / 2 }, (_, i) => [pts[i * 2], pts[i * 2 + 1]]));
  const [there, back] = all.map((p) => line(p.filter(([x, z]) => wanted(x, z))));
  const streets = city && line(all[0].slice(...city.map(([x, z], k) => k + all[0].findIndex((p) => Math.round(p[0]) === x && Math.round(p[1]) === z))));
  fs.rmSync(path.join(outDir, 'overview.json')); // gps.json is all the maps need
  fs.writeFileSync(path.join(outDir, 'gps.json'), JSON.stringify({ there, back, city: streets }));
}

const REGIONS = { poznan: () => circuit(POZNAN_PLATE, POZNAN_LEVEL), krzywa: () => circuit(KRZYWA_PLATE, KRZYWA_LEVEL), 'trasa-krzywa': () => along(WAYS['trasa-krzywa']), 'tor-poznan': torPoznan, gokart, 'poznan-miasto': poznanMiasto, bielany, obwodnica: () => along(WAYS.obwodnica), trasa: () => along(WAYS.trasa), 'trasa-sowie': () => along(WAYS['trasa-sowie']) };
export function loadRegion(name, outDir) {
  if (!REGIONS[name]) throw new Error(`no such region: ${name}`);
  // build-tiles.mjs empties its output folder first
  if (path.basename(path.resolve(outDir ?? '')) !== name) throw new Error(`the output folder has to be .../${name}`);
  return REGIONS[name]();
}
