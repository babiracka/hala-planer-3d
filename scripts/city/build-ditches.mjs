/**
 * Roadside ditches of Wrocław, Poznań and the ways to other regions -> public/ditches-city.bin (format and shape:
 * src/city/ditches.ts). The mountains have their own, see mountain-road.mjs.
 *
 *   node scripts/city/build-ditches.mjs nmt-folder wroclaw.v8 trasa.v8 poznan.v8 south.v8
 *   node scripts/city/build-ditches.mjs --region trasa-sowie nmt-folder south.v8      (only its own; all others stay as they are)
 *   node scripts/city/build-ditches.mjs --region bielany nmt-folder wroclaw.v8     (the same for these tiles of Wrocław)
 *
 * After everything that puts something beside a road (tiles, lamps, signals, furniture, stops, stations, fuel, radars);
 * reads them, changes none. nmt-folder: the 5 m squares of all regions together (heights.mjs), links will do.
 *   1. ditches and drains mapped in OpenStreetMap that run along a road, where they are,
 *   2. where the map has none: a dip beside the road in the height model. A ditch is narrower than its 5 m grid, so the
 *      cross-section is averaged along 40 m of the road, which crosses the grid at an angle. Compared with the 1 m model
 *      at some 20 places nearly all dips found were ditches, and somewhat over half of the ditches were found,
 *   3. both are cut wherever something else is: streets, paths, driveways, bridges, houses, water, lamps, stops.
 * Every ditch gets the same width and depth. Data © OpenStreetMap contributors, ODbL; terrain heights: GUGiK (open data).
 */
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { isInArea, isLevel, isOnSite, siteDistance, SOWIE } from '../../src/city/bounds.ts';
import { DITCH_HALF, encodeDitches } from '../../src/city/ditches.ts';
import { lonLatToHall } from '../../src/city/geo.ts';
import { decodeLamps, LAMP_N } from '../../src/city/lampFormat.ts';
import { AREA, L_KERB, LINE, TILE_SIZE as T, decodeTile } from '../../src/city/tileFormat.ts';
import { to1992 } from './heights.mjs';
import { BIELANY } from './regions.mjs';
import { hallToLonLat } from './region-heights.mjs';
import { inRing, root, tileOf, useRegions } from './street-tiles.mjs';

const args = process.argv.slice(2), only = args[0] === '--region' ? args.splice(0, 2)[1] : null;
const [nmt, ...maps] = args;
const REGIONS = ['', 'trasa', 'poznan', 'trasa-sowie', 'poznan-miasto', 'gokart'];
/** A part of Wrocław */
const PART = only === 'bielany' ? BIELANY : null;
if (only !== null && !PART && !REGIONS.includes(only)) throw new Error(`no ditches in ${only}`);
useRegions('poznan', 'gokart', 'poznan-miasto', 'trasa', 'trasa-sowie');
const json = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const bytes = (f) => { const b = fs.readFileSync(path.join(root, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

/** Distance to a stretch of a line */
const off = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9))); return Math.hypot(x - ax - k * dx, z - az - k * dz); };

// --- what stands beside the roads ----------------------------------------------
const C = 50, ck = (x, z) => Math.floor(x / C) * 65536 + Math.floor(z / C), things = new Map();
const put = (map, x, z, v) => { const k = ck(x, z); (map.get(k) ?? map.set(k, []).get(k)).push(v); };
const any = (map, x, z, fn) => { for (const a of [-C, 0, C]) for (const b of [-C, 0, C]) for (const v of map.get(ck(x + a, z + b)) ?? []) if (fn(v)) return true; return false; };
const thing = (x, z, r) => put(things, x, z, [x, z, r + DITCH_HALF]);
for (const f of ['lamps-city.bin', 'furniture-city.bin', 'lamps-poznan.bin', 'furniture-poznan.bin']) for (const l of decodeLamps(bytes(`public/${f}`)).values()) for (let i = 0; i < l.length; i += LAMP_N) thing(l[i], l[i + 1], 0.4);
for (const f of ['signals-city.json', 'signals-poznan.json']) for (const h of json(`public/${f}`).heads) thing(h[0], h[1], 0.5);
for (const [, , , p] of json('src/travel/stops.json')) for (let i = 0; i < p.length; i += 3) thing(p[i], p[i + 1], p[i + 2] ? 5 : 2);
for (const [, , x, z] of json('src/travel/stations.json')) thing(x, z, 3);
for (const [, x, z] of json('src/fuel/stations.json')) thing(x, z, 18);
for (const [, x, z] of json('src/police/radars.json')) thing(x, z, 2);

// --- where there is room ---------------------------------------------------------
const SOFT = new Set([AREA.residential, AREA.farmland, AREA.wetland, AREA.park, AREA.grass, AREA.scrub, AREA.wood]);
/** Between the edge of a road and the lip of a ditch (m) */
const VERGE = 0.45;
const isKept = (x, z) => isOnSite(x, z) || isLevel(x, z);
function isFree(x, z) {
  if (only !== null && !isMine(x, z)) return false;
  if (isKept(x, z) || siteDistance(x, z) < 5 || isKept(x + 5, z) || isKept(x - 5, z) || isKept(x, z + 5) || isKept(x, z - 5) || isInArea(SOWIE, x, z)) return false;
  const t = tileOf(x, z);
  if (!t) return false;
  const lx = x - t.ox, lz = z - t.oz, c = t.at(lx, lz);
  for (const s of c.segs) {
    const need = s.deck ? 3 : s.kind === LINE.rail || s.kind === LINE.tram ? 3 : s.flags & L_KERB ? 3 : s.kind === LINE.stream ? DITCH_HALF + 0.6 : DITCH_HALF + VERGE - 0.1;
    if (off(lx, lz, s.ax, s.az, s.bx, s.bz) < s.w / 2 + need) return false;
  }
  for (const h of c.houses) for (const r of h.rings) if (inRing(lx, lz, r) || r.some((_, i) => i % 2 === 0 && off(lx, lz, r[i], r[i + 1], r[(i + 2) % r.length], r[(i + 3) % r.length]) < DITCH_HALF + 0.8)) return false;
  // What is on top at the axis and at both lips
  for (const [a, b] of [[0, 0], [DITCH_HALF, 0], [-DITCH_HALF, 0], [0, DITCH_HALF], [0, -DITCH_HALF]]) {
    for (let i = t.areas.length - 1; i >= 0; i--) {
      const { kind, rings } = t.areas[i], box = (t.areas[i].box ??= rings[0].reduce((q, v, k) => { q[k % 2] = Math.min(q[k % 2], v); q[2 + (k % 2)] = Math.max(q[2 + (k % 2)], v); return q; }, [1e9, 1e9, -1e9, -1e9]));
      if (lx + a < box[0] || lx + a > box[2] || lz + b < box[1] || lz + b > box[3]) continue;
      if (!inRing(lx + a, lz + b, rings[0]) || rings.slice(1).some((r) => inRing(lx + a, lz + b, r))) continue;
      if (!SOFT.has(kind)) return false;
      break;
    }
  }
  return !any(things, x, z, ([a, b, r]) => Math.hypot(a - x, b - z) < r);
}

// --- ditches so far ----------------------------------------------------------------
const lines = [], taken = new Map(), STEP = 2;
const isTaken = (x, z, r) => any(taken, x, z, ([a, b]) => Math.hypot(a - x, b - z) < r);
/** Points every STEP metres along a line */
function walk(p) {
  const out = [];
  let left = 0;
  for (let i = 2; i < p.length; i += 2) {
    const [ax, az] = [p[i - 2], p[i - 1]], dx = p[i] - ax, dz = p[i + 1] - az, l = Math.hypot(dx, dz);
    let s = left;
    for (; s < l; s += STEP) out.push([ax + (dx * s) / l, az + (dz * s) / l, dx / l, dz / l]);
    left = s - l;
  }
  return out;
}
/** Fewer points, none of the others further than `tol` from the line */
function simplify(p, tol) {
  const keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    let far = tol, at = -1;
    for (let i = a + 1; i < b; i++) { const d = off(...p[i], ...p[a], ...p[b]); if (d > far) { far = d; at = i; } }
    if (at < 0 && Math.hypot(p[b][0] - p[a][0], p[b][1] - p[a][1]) > 300) at = (a + b) >> 1;
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => p[i]);
}
/** Stretches of the points that are not null and have room become ditches */
function lay(points, from) {
  let run = [];
  const end = () => {
    const p = run;
    run = [];
    if (p.length * STEP < 16) return;
    const s = simplify(p, 0.12);
    lines.push({ p: s, from });
    for (const [x, z] of p) put(taken, x, z, [x, z]);
  };
  const fresh = points.map((p) => p && isFree(p[0], p[1]) && !isTaken(p[0], p[1], DITCH_HALF * 2 + 0.5));
  points.forEach((p, i) => {
    const q = run[run.length - 1], o = run[run.length - 2];
    if (!fresh[i]) { end(); return; }
    // No sharp corners and no gaps
    if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) > STEP * 2.5) end();
    else if (o && ((p[0] - q[0]) * (q[0] - o[0]) + (p[1] - q[1]) * (q[1] - o[1])) < 0.75 * Math.hypot(p[0] - q[0], p[1] - q[1]) * Math.hypot(q[0] - o[0], q[1] - o[1])) end();
    run.push([p[0], p[1]]);
  });
  end();
}

// --- 0. those of the other regions, if only one is done ----------------------------------
const inPart = (i, j) => !!PART[j] && i >= PART[j][0] && i <= PART[j][1];
/** In a tile that only the region being done has: where two have it, the one before counts (street-tiles.mjs) */
function isMine(x, z) {
  if (PART) return inPart(Math.floor(x / T), Math.floor(z / T));
  const f = `${Math.floor(x / T)}_${Math.floor(z / T)}.bin`, has = (d) => fs.existsSync(path.join(root, 'public/city', d, f));
  return has(only) && !['', 'poznan', 'gokart', 'poznan-miasto', 'trasa', 'trasa-sowie'].some((d, i, all) => i < all.indexOf(only) && has(d));
}
/** Lines of the file as it is: { bytes, p: points } */
function oldLines() {
  const b = fs.readFileSync(path.join(root, 'public/ditches-city.bin')), out = [];
  for (let o = 4, n = b.readUInt16LE(2); n > 0; n--) {
    const from = o, count = b.readUInt16LE(o), p = [[b.readInt32LE(o + 2) / 100, b.readInt32LE(o + 6) / 100]];
    o += 10;
    for (let i = 1; i < count; i++, o += 4) p.push([p[i - 1][0] + b.readInt16LE(o) / 50, p[i - 1][1] + b.readInt16LE(o + 2) / 50]);
    out.push({ bytes: b.subarray(from, o), p });
  }
  return out;
}
const kept = only === null ? [] : oldLines().filter(({ p }) => !isMine(...p[p.length >> 1]));
for (const { p } of kept) for (const [x, z] of walk(p.flat())) put(taken, x, z, [x, z]);

// --- 1. from the map ---------------------------------------------------------------
const seen = new Set();
for (const f of maps) for (const w of v8.deserialize(fs.readFileSync(f)).ways) {
  const t = w.tags;
  if (!(t.waterway === 'ditch' || t.waterway === 'drain' || t.barrier === 'ditch') || t.tunnel || t.covered === 'yes' || seen.has(w.id)) continue;
  seen.add(w.id);
  const p = [];
  for (let i = 0; i < w.ll.length; i += 2) p.push(...lonLatToHall(w.ll[i], w.ll[i + 1]));
  const pts = walk(p).map(([x, z, ux, uz]) => {
    const q = tileOf(x, z);
    if (!q) return null;
    const lx = x - q.ox, lz = z - q.oz;
    let best = null;
    // The tile lists what is within 3 m of a cell of 25 m: look from a little to either side as well
    for (const o of [-6, 0, 6]) for (const s of q.at(lx - uz * o, lz + ux * o).segs) {
      if (s.kind < LINE.track || s.deck) continue;
      const l = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (Math.abs(ux * (s.bz - s.az) - uz * (s.bx - s.ax)) > 0.4 * l) continue;
      const d = off(lx, lz, s.ax, s.az, s.bx, s.bz) - s.w / 2;
      if (!best || d < best.d) best = { d, s, l };
    }
    if (!best || best.d < 0 || best.d > 10) return null;
    // Drawn too near a road that is wider here: moved off it
    const { s, l } = best, more = Math.max(0, DITCH_HALF + VERGE - best.d), side = (lz - s.az) * (s.bx - s.ax) - (lx - s.ax) * (s.bz - s.az) > 0 ? 1 : -1;
    return [x - ((s.bz - s.az) / l) * side * more, z + ((s.bx - s.ax) / l) * side * more];
  });
  lay(pts, 'osm');
}

// --- 2. from the height model -------------------------------------------------------
const sheets = fs.readdirSync(nmt).filter((f) => /^\d+_\d+\.tif$/.test(f)).map((f) => ({ f, n: +f.split('_')[0] * 1000, e: +f.split('_')[1].slice(0, -4) * 1000 }));
let sheet = null;
function open(s) {
  if (s.at) return s;
  const b = fs.readFileSync(path.join(nmt, s.f)), o = b.readUInt32LE(4), tag = {};
  for (let i = 0; i < b.readUInt16LE(o); i++) { const p = o + 2 + i * 12; tag[b.readUInt16LE(p)] = [b.readUInt32LE(p + 4), b.readUInt16LE(p + 2) === 3 ? b.readUInt16LE(p + 8) : b.readUInt32LE(p + 8)]; }
  if (tag[259][1] !== 1) throw new Error(`${s.f}: compressed`);
  const w = tag[256][1], h = tag[257][1], rows = tag[278][1];
  s.px = b.readDoubleLE(tag[33550][1]);
  s.top = s.n + h * s.px;
  s.at = (x, y) => {
    x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
    const v = b.readFloatLE((tag[273][0] > 1 ? b.readUInt32LE(tag[273][1] + Math.floor(y / rows) * 4) : tag[273][1]) + (y % rows) * w * 4 + x * 4);
    return v > 40 && v < 400 ? v : NaN;
  };
  return s;
}
// Hall -> PL-1992 is smooth: exact every 500 m, bilinear in between
const knots = new Map();
const knot = (i, j) => { const k = i * 100000 + j; let v = knots.get(k); if (!v) knots.set(k, (v = to1992(...hallToLonLat(i * 500, j * 500)))); return v; };
function height(x, z) {
  const i = Math.floor(x / 500), j = Math.floor(z / 500), u = x / 500 - i, v = z / 500 - j, [p, q, r, s] = [knot(i, j), knot(i + 1, j), knot(i, j + 1), knot(i + 1, j + 1)];
  const mix = (k) => (p[k] * (1 - u) + q[k] * u) * (1 - v) + (r[k] * (1 - u) + s[k] * u) * v, E = mix(0), N = mix(1);
  const holds = (t) => N >= t.n && N < t.n + 5000 && E >= t.e && E < t.e + 5000;
  if (!sheet || !holds(sheet)) { sheet = sheets.find(holds) ?? null; if (!sheet) return NaN; open(sheet); }
  const a = (E - sheet.e) / sheet.px - 0.5, b = (sheet.top - N) / sheet.px - 0.5, c = Math.floor(a), d = Math.floor(b), fa = a - c, fb = b - d;
  return (sheet.at(c, d) * (1 - fa) + sheet.at(c + 1, d) * fa) * (1 - fb) + (sheet.at(c, d + 1) * (1 - fa) + sheet.at(c + 1, d + 1) * fa) * fb;
}
const OFFSETS = Array.from({ length: 23 }, (_, i) => i * 0.5 - 1), EVERY = 5; // stations of the cross-section are 10 m apart, 5 points of `walk`
/** Depth of the deepest dip with a bank on either side, and where it is */
function dip(h) {
  let best = [0, 0];
  for (let i = 3; i < OFFSETS.length - 2; i++) {
    const d = Math.min(Math.max(...h.slice(0, i)), Math.max(...h.slice(i + 1, i + 9))) - h[i];
    if (d > best[0]) best = [d, OFFSETS[i]];
  }
  return best;
}
for (const region of only === null ? REGIONS : [PART ? '' : only]) for (const f of fs.readdirSync(path.join(root, 'public/city', region)).sort()) {
  const m = /^(-?\d+)_(-?\d+)\.bin$/.exec(f);
  if (!m || (PART && !inPart(+m[1], +m[2]))) continue;
  const ox = (+m[1] + 0.5) * T, oz = (+m[2] + 0.5) * T;
  for (const l of decodeTile(bytes(path.join('public/city', region, f))).lines) {
    if (l.kind < LINE.living || l.flags & L_KERB) continue;
    const road = walk(l.pts.map((v, i) => v + (i % 2 ? oz : ox)));
    const n = Math.floor(road.length / EVERY);
    if (n < 4) continue;
    for (const side of [1, -1]) {
      // Every 4 m along the road, averaged 20 m to either side of a station
      const raw = road.filter((_, i) => i % 2 === 0).map(([x, z, ux, uz]) => OFFSETS.map((o) => height(x - uz * side * (l.width / 2 + o), z + ux * side * (l.width / 2 + o))));
      const found = Array.from({ length: n }, (_, k) => {
        const near = raw.slice(Math.max(0, Math.round((k * EVERY) / 2) - 5), Math.round((k * EVERY) / 2) + 6);
        const [d, o] = dip(OFFSETS.map((_, q) => near.reduce((s, h) => s + h[q], 0) / near.length));
        return d > 0.12 && o < 8 ? o : NaN;
      });
      // Short gaps are filled, short runs are chance
      for (let a = 0; a < n; a++) if (Number.isNaN(found[a]) && a > 0) { let b = a; while (b < n && Number.isNaN(found[b])) b++; if (b < n && b - a <= 3) for (let k = a; k < b; k++) found[k] = found[a - 1]; else a = b; }
      for (let a = 0; a < n; a++) if (!Number.isNaN(found[a])) { let b = a; while (b < n && !Number.isNaN(found[b])) b++; if (b - a < 4) found.fill(NaN, a, b); a = b; }
      const smooth = found.map((v, k) => { if (Number.isNaN(v)) return NaN; const q = found.slice(Math.max(0, k - 4), k + 5).filter((w) => !Number.isNaN(w)); return Math.max(DITCH_HALF + VERGE + 0.1, q.reduce((s, w) => s + w, 0) / q.length); });
      lay(road.map(([x, z, ux, uz], i) => {
        const k = Math.floor(i / EVERY), t = i / EVERY - k, a = smooth[k], b = smooth[k + 1] ?? a, o = l.width / 2 + (Number.isNaN(b) ? a : a + (b - a) * t);
        const p = [x - uz * side * o, z + ux * side * o];
        // Another row beside one from the map would be the same ditch
        return Number.isNaN(o) || isTaken(p[0], p[1], 4) ? null : p;
      }), 'nmt');
    }
  }
}

const length = (from) => (lines.filter((l) => !from || l.from === from).reduce((s, l) => s + l.p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - l.p[i - 1][0], q[1] - l.p[i - 1][1]) : 0), 0), 0) / 1000).toFixed(1);
const fresh = encodeDitches(lines.map((l) => l.p.flat())), out = Buffer.concat([fresh.subarray(0, 4), ...kept.map((l) => l.bytes), fresh.subarray(4)]);
if (kept.length + lines.length > 65535) throw new Error('too many ditches for the file');
out.writeUInt16LE(kept.length + lines.length, 2);
fs.writeFileSync(path.join(root, 'public/ditches-city.bin'), out);
console.log(`${kept.length} kept, ${lines.length} ditches, ${length()} km (map ${length('osm')}, heights ${length('nmt')}), ${out.length} bytes`);
