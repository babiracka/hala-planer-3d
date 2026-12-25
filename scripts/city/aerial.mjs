/**
 * Aerial photo -> colours of roofs and ground, appended to finished tiles in public/city.
 *
 *   node scripts/city/aerial.mjs sample public/city samples [i..i j..j | i_j ...]
 *   node scripts/city/aerial.mjs satellite public/city/sowie samples a.tif b.tif ...
 *   node scripts/city/aerial.mjs apply public/city samples
 *   node scripts/city/aerial.mjs overlay public/city folder i_j ...     (draws the outlines as sampled over the photo)
 *
 * `sample` fetches the orthophoto map of GUGiK (geoportal.gov.pl) tile by tile, one request at a time, and keeps
 * only colour histograms of every roof and area in `samples`, which does not belong in the repository. The photo
 * itself is never written to disk. Stopped, it carries on where it was; tiles whose outlines changed are done again.
 * `satellite` is for when the server of GUGiK cannot be reached: true colour pictures of Sentinel-2 (level 2A, TCI.tif
 * from the open bucket sentinel-cogs on AWS; of one day, or fields change colour where two meet). At 10 m a pixel they
 * tell fields, meadows and woods apart, nothing smaller: roofs, yards and squares keep the game's own colours.
 * Samples of the aerial photo, once there, replace them. Credit: contains modified Copernicus Sentinel data [year].
 * `--wroclaw 2022` (2020 to 2024) samples the copies of the photos of GUGiK that the city of Wrocław keeps, when its own
 * server cannot be reached. They end just beyond the city limits, only 2020 goes further south (Bielany). 2025 is not open.
 * `apply` works offline: it turns the histograms into colours and appends them, everything else in the tiles stays
 * byte for byte. It can be run again, and a tile without samples keeps the colours it has.
 * With `--roofs` the ground keeps its colours as well.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { HALL_LAT, HALL_LON, lonLatToHall } from '../../src/city/geo.ts';
import { appendPhoto, AREA, B_HIDDEN, B_RAISED, decodeTile, LINE, PAVE, TILE_SIZE } from '../../src/city/tileFormat.ts';

const argv = process.argv.slice(2), from = argv.indexOf('--wroclaw'), year = from < 0 ? null : argv.splice(from, 2)[1];
/** The ground keeps the colours it has */
const roofsOnly = argv.includes('--roofs') && !!argv.splice(argv.indexOf('--roofs'), 1);
const [mode, cityDir, sampleDir, ...only] = argv;
const WMS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution';
/** Copies of the photos of GUGiK kept by the city of Wrocław, one service a year */
const CITY = 'https://gis1.um.wroc.pl/arcgis/rest/services/ogc/OGC_ortofoto_';
if (year && !/^202[0-4]$/.test(year)) throw new Error('--wroclaw: 2020 to 2024, the others are not open data');
/**
 * A flight much darker and bluer than the rest, by channel [its level, the same roofs and streets in 2022]: without
 * this grey roofs come out brick red. 2022 is the year that gives the colours the photo of GUGiK gave
 */
const CURVES = {
  2020: [
    [[0, 0], [62, 109], [80, 139], [100, 168], [127, 197], [160, 218], [255, 255]],
    [[0, 0], [60, 101], [80, 134], [99, 160], [137, 200], [158, 214], [255, 255]],
    [[0, 0], [73, 115], [86, 142], [105, 168], [142, 208], [162, 220], [255, 255]],
  ],
};
const levels = CURVES[year]?.map((c) => Uint8Array.from({ length: 256 }, (_, v) => { const i = Math.max(1, c.findIndex((p) => p[0] >= v)), [[a, p], [b, q]] = [c[i - 1], c[i]]; return Math.round(p + ((q - p) * (v - a)) / (b - a)); }));
const T = TILE_SIZE, STEP = 0.5, MARGIN = 60, N = (T + 2 * MARGIN) / STEP; // photo grid: N x N, square with the tile
const PAUSE = 400; // ms between requests
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A tile, its bytes without the colours of an earlier run, and a mark of the outlines the samples belong to */
function readTile(key) {
  const raw = fs.readFileSync(path.join(cityDir, `${key}.bin`)), tile = decodeTile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const coloured = [...tile.areas, ...tile.buildings].some((a) => a.photo !== undefined);
  const plain = coloured ? raw.subarray(0, raw.length - 2 * (1 + tile.areas.length + tile.buildings.length)) : raw;
  if (coloured && raw.readUInt16LE(plain.length) !== 0x4850) throw new Error(`${key}: colours are not the last section`);
  const shape = [tile.areas.map((a) => [a.kind, a.rings]), tile.buildings.map((b) => [b.flags, b.height, b.minHeight, b.roofHeight, b.rings])];
  return { key, tile, plain, hash: crypto.createHash('sha1').update(JSON.stringify(shape)).digest('hex') };
}
const allKeys = () => fs.readdirSync(cityDir).filter((f) => /^-?\d+_-?\d+\.bin$/.test(f)).map((f) => f.slice(0, -4));
const sampleFile = (key) => path.join(sampleDir, `${key}.gz`);
const readSample = (key) => (fs.existsSync(sampleFile(key)) ? v8.deserialize(zlib.gunzipSync(fs.readFileSync(sampleFile(key)))) : null);

// --- hall metres -> PUWG 1992 (EPSG:2180) -------------------------------------
const RAD = Math.PI / 180, A = 6378137, E2 = 0.00669437999014, EP2 = E2 / (1 - E2);
const meridian = (p) => A * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * p));
const puwg = (lon, lat) => mercator(lon, lat, 19, 0.9993, -5300000);
function mercator(lon, lat, middle, scale, north) {
  const p = lat * RAD, s = Math.sin(p), c = Math.cos(p), n = A / Math.sqrt(1 - E2 * s * s), t = (s / c) ** 2, k = EP2 * c * c, a = (lon - middle) * RAD * c;
  return [500000 + scale * n * (a + ((1 - t + k) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * k - 58 * EP2) * a ** 5) / 120),
    north + scale * (meridian(p) + n * (s / c) * ((a * a) / 2 + ((5 - t + 9 * k + 4 * k * k) * a ** 4) / 24 + ((61 - 58 * t + t * t) * a ** 6) / 720))];
}
/** Inverse of lonLatToHall by Newton steps */
function hallToLonLat(x, z) {
  let [lon, lat] = [HALL_LON, HALL_LAT];
  for (let i = 0; i < 8; i++) {
    const e = 1e-5, [px, pz] = lonLatToHall(lon, lat), [ax, az] = lonLatToHall(lon + e, lat), [bx, bz] = lonLatToHall(lon, lat + e);
    const [a, b, c, d] = [(ax - px) / e, (bx - px) / e, (az - pz) / e, (bz - pz) / e], det = a * d - b * c;
    lon += (d * (x - px) - b * (z - pz)) / det;
    lat += (a * (z - pz) - c * (x - px)) / det;
  }
  return [lon, lat];
}

// --- photo --------------------------------------------------------------------
/** Photo of a tile and MARGIN around it, turned to the axes of the hall: N x N x RGB, index (iz * N + ix) * 3 */
async function loadPhoto(key) {
  const [i, j] = key.split('_').map(Number), [x0, z0] = [i * T - MARGIN, j * T - MARGIN], S = T + 2 * MARGIN;
  const at = (x, z) => puwg(...hallToLonLat(x, z));
  const c = [at(x0, z0), at(x0 + S, z0), at(x0, z0 + S), at(x0 + S, z0 + S)], [o, u, v] = c; // straight to within centimetres
  const e0 = Math.floor(Math.min(...c.map((p) => p[0]))) - 1, n0 = Math.floor(Math.min(...c.map((p) => p[1]))) - 1;
  const size = Math.ceil(Math.max(...c.map((p) => Math.max(p[0] - e0, p[1] - n0)))) + 1, side = size / STEP;
  const url = `${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Raster&STYLES=&CRS=EPSG:2180&BBOX=${[n0, e0, n0 + size, e0 + size]}&WIDTH=${side}&HEIGHT=${side}&FORMAT=image/jpeg`;
  const box = [e0, n0, e0 + size, n0 + size].join(','), city = `${CITY}${year}/MapServer/export?bbox=${box}&bboxSR=2180&imageSR=2180&size=${side},${side}&format=jpg&f=image`;
  for (let n = 0; ; n++) {
    let why;
    try {
      const res = await fetch(year ? city : url, { signal: AbortSignal.timeout(60000) }), got = Buffer.from(await res.arrayBuffer());
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) why = `HTTP ${res.status}`;
      else {
        const { data, info } = await sharp(got).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        // A busy server answers with a white picture and HTTP 200
        let white = 0;
        for (let q = 0; q < data.length; q += 3 * 97) if (data[q] > 250 && data[q + 1] > 250 && data[q + 2] > 250) white++;
        if (info.width !== side || info.channels !== 3) why = 'unexpected kind of picture';
        else if (white > (data.length / (3 * 97)) * 0.5) why = 'white picture';
        else {
          const out = new Uint8Array(N * N * 3);
          for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
            const a = (ix + 0.5) / N, b = (iz + 0.5) / N;
            const px = Math.floor((o[0] + (u[0] - o[0]) * a + (v[0] - o[0]) * b - e0) / STEP), py = Math.floor((n0 + size - o[1] - (u[1] - o[1]) * a - (v[1] - o[1]) * b) / STEP);
            const q = (py * side + px) * 3, r = (iz * N + ix) * 3;
            out[r] = data[q]; out[r + 1] = data[q + 1]; out[r + 2] = data[q + 2];
          }
          if (levels) for (let q = 0; q < out.length; q++) out[q] = levels[q % 3][out[q]];
          return { photo: out, bytes: got.length };
        }
      }
    } catch (e) { why = e.message; }
    if (n === 5) throw new Error(why);
    await sleep(2000 * 2 ** n);
  }
}

// --- sampling -------------------------------------------------------------------
const cellOf = (v) => (v + T / 2 + MARGIN) / STEP;
/** Calls fn(index) for the photo cells inside rings (metres from the tile centre), moved by (dx, dz); every `skip`th row */
function scan(rings, dx, dz, fn, skip = 1) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < rings[0].length; i += 2) { lo = Math.min(lo, rings[0][i]); hi = Math.max(hi, rings[0][i]); }
  const cuts = [];
  for (let iz = Math.max(0, Math.floor(cellOf(lo + dz))); iz <= Math.min(N - 1, cellOf(hi + dz)); iz += skip) {
    const z = (iz + 0.5) * STEP - T / 2 - MARGIN - dz;
    cuts.length = 0;
    for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1] > z !== r[k + 1] > z) cuts.push(((r[k] - r[i]) * (z - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i]);
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let ix = Math.max(0, Math.ceil(cellOf(cuts[k] + dx) - 0.5)); ix <= Math.min(N - 1, cellOf(cuts[k + 1] + dx) - 0.5); ix++) fn(iz * N + ix);
  }
}
const lum = (r, g, b) => r * 0.3 + g * 0.59 + b * 0.11;
/** Shadows on this photo: dark and bluish */
const shaded = (r, g, b) => lum(r, g, b) < 66 || (lum(r, g, b) < 112 && b > r * 1.03);

/** Colour histogram of photo cells: { k: bin, n: cells in it, c: their mean colour }, all filters come later */
const Q = 10, W = 26;
function histogram(photo, cells) {
  const bins = new Map();
  for (const q of cells) {
    const [r, g, b] = [photo[q * 3], photo[q * 3 + 1], photo[q * 3 + 2]];
    if (r > 253 && g > 253 && b > 253) continue; // no photo here
    const k = (Math.floor(r / Q) * W + Math.floor(g / Q)) * W + Math.floor(b / Q);
    let s = bins.get(k);
    if (!s) bins.set(k, (s = [0, 0, 0, 0]));
    s[0]++; s[1] += r; s[2] += g; s[3] += b;
  }
  const h = { k: new Uint16Array(bins.size), n: new Uint32Array(bins.size), c: new Uint8Array(bins.size * 3) };
  let i = 0;
  for (const [k, s] of bins) { h.k[i] = k; h.n[i] = s[0]; for (let a = 0; a < 3; a++) h.c[i * 3 + a] = Math.round(s[a + 1] / s[0]); i++; }
  return h;
}

/**
 * The photo is not a true orthophoto: roofs lean away from the point under the plane. How far per metre of height,
 * around a place in the tile: the shift with which the outlines hold the most roof tiles and the least shadow
 * and sunlit wall. Null where the buildings do not tell.
 */
function findLean(photo, buildings, cx, cz) {
  const far = (b) => Math.hypot(b.rings[0][0] - cx, b.rings[0][1] - cz);
  const tall = buildings.filter((b) => !(b.flags & B_HIDDEN) && b.minHeight === 0 && b.height > 5.5 && Math.abs(b.rings[0][0]) < T / 2 && Math.abs(b.rings[0][1]) < T / 2)
    .sort((p, q) => (q.height > 8) - (p.height > 8) || far(p) - far(q)).slice(0, 45);
  if (tall.length < 6) return null;
  const kind = (i) => { const [r, g, b] = [photo[i * 3], photo[i * 3 + 1], photo[i * 3 + 2]]; return shaded(r, g, b) || lum(r, g, b) > 200 ? -1 : r > g * 1.25 && r > b * 1.25 ? 1 : 0; };
  const score = (u, v) => {
    let sum = 0, n = 0;
    for (const b of tall) { const h = b.height + b.roofHeight / 2; scan(b.rings, u * h, v * h, (i) => { n++; sum += kind(i); }, 2); }
    return sum / (n || 1);
  };
  const straight = score(0, 0);
  let best = [straight, 0, 0];
  for (const [span, step] of [[0.6, 0.1], [0.075, 0.025]]) {
    const [, u0, v0] = best;
    for (let u = u0 - span; u <= u0 + span + 1e-9; u += step) for (let v = v0 - span; v <= v0 + span + 1e-9; v += step) if (Math.hypot(u, v) < 0.55) { const s = score(u, v); if (s > best[0] + 1e-9) best = [s, u, v]; }
  }
  return best[0] - straight > 0.03 ? { u: best[1], v: best[2] } : null;
}

function sampleTile({ key, tile, hash }, photo) {
  const found = [-T / 4, T / 4].flatMap((x) => [-T / 4, T / 4].map((z) => findLean(photo, tile.buildings, x, z)));
  const sure = found.filter(Boolean), mean = (k) => sure.reduce((s, l) => s + l[k], 0) / (sure.length || 1);
  const leans = found.map((l) => l ?? { u: mean('u'), v: mean('v') });
  // What one sees at each point of the ground: which area, or something else on top
  const top = new Int16Array(N * N).fill(-1);
  tile.areas.forEach((a, k) => scan(a.rings, 0, 0, (q) => { top[q] = k; }));
  const roofs = tile.buildings.map((b) => {
    const lean = leans[(b.rings[0][0] > 0 ? 2 : 0) + (b.rings[0][1] > 0 ? 1 : 0)], h = b.height + b.roofHeight / 2, [dx, dz] = [lean.u * h, lean.v * h], cells = [];
    if (!(b.flags & B_HIDDEN)) scan(b.rings, dx, dz, (q) => cells.push(q));
    for (let k = 0; k <= 4; k++) scan(b.rings, (dx * k) / 4, (dz * k) / 4, (q) => { top[q] = -1; });
    return cells;
  });
  // Streets hide the ground; the middle of the paved ones shows how this photo renders a known grey
  const road = [], strip = (p, half, fn) => {
    for (let k = 2; k < p.length; k += 2) {
      const [ax, az, bx, bz] = p.slice(k - 2, k + 2), len = Math.hypot(bx - ax, bz - az) || 1, [nx, nz] = [(-(bz - az) / len) * half, ((bx - ax) / len) * half];
      scan([[ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz]], 0, 0, fn);
    }
  };
  for (const l of tile.lines) if (l.kind >= LINE.residential && l.pave === PAVE.asphalt) strip(l.pts, l.width / 4, (q) => { if (top[q] !== -1 || !tile.areas.length) road.push(q); });
  for (const l of [...tile.lines, ...tile.decks]) if (l.kind !== LINE.stream) strip(l.pts, l.width / 2 + 0.5, (q) => { top[q] = -1; });
  const areas = tile.areas.map(() => []), [lo, hi] = [MARGIN / STEP, N - MARGIN / STEP];
  for (let z = lo; z < hi; z++) for (let x = lo; x < hi; x++) { const k = top[z * N + x]; if (k >= 0) areas[k].push(z * N + x); }
  const h = (cells) => histogram(photo, cells);
  return { key, hash, leans, sure: sure.length, road: h(road), roofs: roofs.map(h), areas: areas.map(h) };
}

// --- satellite ------------------------------------------------------------------
/** Its pixels are PX m wide and count for an area if at least PURE of what lies in the tile is of that area */
const PX = 10, PURE = 0.8;
/** Corner and UTM zone of a GeoTIFF; the pixels are left to sharp */
function openPicture(file) {
  const fd = fs.openSync(file), at = (o, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, o); return b; };
  const head = at(0, 8);
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) throw new Error(`${file}: unexpected kind of TIFF`);
  const ifd = head.readUInt32LE(4), n = at(ifd, 2).readUInt16LE(0), tags = at(ifd + 2, n * 12), tag = {};
  for (let i = 0; i < n; i++) tag[tags.readUInt16LE(i * 12)] = { count: tags.readUInt32LE(i * 12 + 4), v: tags.readUInt32LE(i * 12 + 8), short: tags.readUInt16LE(i * 12 + 8) };
  const size = at(tag[33550].v, 8).readDoubleLE(0), tie = at(tag[33922].v, 48), keys = at(tag[34735].v, tag[34735].count * 2);
  let epsg = 0;
  for (let i = 4; i * 2 < keys.length; i += 4) if (keys.readUInt16LE(i * 2) === 3072) epsg = keys.readUInt16LE(i * 2 + 6);
  fs.closeSync(fd);
  if (size !== PX || epsg < 32601 || epsg > 32660) throw new Error(`${file}: not a 10 m picture in UTM`);
  return { file, e: tie.readDoubleLE(24), n: tie.readDoubleLE(32), w: tag[256].short, h: tag[257].short, middle: (epsg - 32600) * 6 - 183 };
}
async function sampleSatellite({ key, tile, hash }, pictures) {
  const [i, j] = key.split('_').map(Number), IN = T / STEP, M = MARGIN / STEP;
  for (const s of pictures) {
    const at = (x, z) => { const [e, n] = mercator(...hallToLonLat(x, z), s.middle, 0.9996, 0); return [(e - s.e) / PX, (s.n - n) / PX]; };
    const c = [at(i * T, j * T), at((i + 1) * T, j * T), at(i * T, (j + 1) * T), at((i + 1) * T, (j + 1) * T)], [o, u, v] = c;
    const [left, top, right, low] = [Math.floor(Math.min(...c.map((p) => p[0]))), Math.floor(Math.min(...c.map((p) => p[1]))), Math.floor(Math.max(...c.map((p) => p[0]))) + 1, Math.floor(Math.max(...c.map((p) => p[1]))) + 1];
    if (left < 0 || top < 0 || right > s.w || low > s.h) continue;
    const w = right - left, h = low - top, data = await sharp(s.file, { limitInputPixels: false }).extract({ left, top, width: w, height: h }).removeAlpha().raw().toBuffer();
    if (data.some((_, q) => q % 3 === 0 && !(data[q] | data[q + 1] | data[q + 2]))) continue; // black: beyond the edge of the pass
    const ground = groundOf(tile), all = new Uint16Array(w * h), own = new Map();
    for (let iz = 0; iz < IN; iz++) for (let ix = 0; ix < IN; ix++) {
      const a = (ix + 0.5) / IN, b = (iz + 0.5) / IN, p = Math.floor(o[1] - top + (u[1] - o[1]) * a + (v[1] - o[1]) * b) * w + Math.floor(o[0] - left + (u[0] - o[0]) * a + (v[0] - o[0]) * b);
      const k = ground[(iz + M) * N + ix + M];
      all[p]++;
      if (k >= 0) { const id = k * w * h + p; own.set(id, (own.get(id) ?? 0) + 1); }
    }
    const areas = tile.areas.map(() => []);
    for (const [id, n] of own) { const p = id % (w * h); if (n >= all[p] * PURE) for (let q = 0; q < n; q++) areas[Math.floor(id / (w * h))].push(p); }
    const none = histogram(data, []);
    return { key, hash, satellite: true, leans: [], sure: 0, road: none, roofs: tile.buildings.map(() => none), areas: areas.map((l) => histogram(data, l)) };
  }
  return null;
}
/** Which area one sees at each point of the ground, -1 = something else on top */
function groundOf(tile) {
  const top = new Int16Array(N * N).fill(-1);
  tile.areas.forEach((a, k) => scan(a.rings, 0, 0, (q) => { top[q] = k; }));
  for (const b of tile.buildings) scan(b.rings, 0, 0, (q) => { top[q] = -1; });
  return top;
}
async function satellite() {
  fs.mkdirSync(sampleDir, { recursive: true });
  const pictures = only.map(openPicture), missing = [];
  const todo = allKeys().map(readTile).filter((t) => { const s = readSample(t.key); return t.tile.areas.length && !(s?.hash === t.hash); });
  for (const t of todo) {
    const s = await sampleSatellite(t, pictures);
    if (s) fs.writeFileSync(sampleFile(t.key), zlib.gzipSync(v8.serialize(s), { level: 4 })); else missing.push(t.key);
  }
  console.log({ done: todo.length - missing.length, missing });
}

/** To look at: outlines on the ground (blue) and moved to where the roofs are on the photo (yellow) */
async function overlay() {
  fs.mkdirSync(sampleDir, { recursive: true });
  for (const key of only) {
    const { photo } = await loadPhoto(key), t = readTile(key), { leans } = sampleTile(t, photo), img = Buffer.from(photo);
    const dot = (x, z, c) => { const [ix, iz] = [Math.floor(cellOf(x)), Math.floor(cellOf(z))]; if (ix >= 0 && iz >= 0 && ix < N && iz < N) img.set(c, (iz * N + ix) * 3); };
    for (const b of t.tile.buildings) if (!(b.flags & B_HIDDEN)) for (const r of b.rings) for (let a = 0, k = r.length - 2; a < r.length; k = a, a += 2) for (let s = 0; s <= 1; s += 0.004) {
      const [x, z] = [r[k] + (r[a] - r[k]) * s, r[k + 1] + (r[a + 1] - r[k + 1]) * s], lean = leans[(r[0] > 0 ? 2 : 0) + (r[1] > 0 ? 1 : 0)];
      dot(x, z, [0, 90, 255]); dot(x + lean.u * b.height, z + lean.v * b.height, [255, 255, 0]);
    }
    await sharp(img, { raw: { width: N, height: N, channels: 3 } }).jpeg().toFile(path.join(sampleDir, `${key}.jpg`));
    await sleep(PAUSE);
  }
}

async function sample() {
  fs.mkdirSync(sampleDir, { recursive: true });
  let keys = allKeys();
  if (only[0]?.includes('..')) { const [[a, b], [c, d]] = only.map((s) => s.split('..').map(Number)); keys = keys.filter((k) => { const [i, j] = k.split('_').map(Number); return i >= a && i <= b && j >= c && j <= d; }); }
  else if (only.length) keys = only;
  const todo = keys.map(readTile).filter((t) => t.tile.areas.length + t.tile.buildings.length && (readSample(t.key)?.hash !== t.hash || readSample(t.key).satellite)).map((t) => t.key);
  console.log(`${todo.length} of ${keys.length} tiles to do`);
  const t0 = performance.now(), sum = { done: 0, failed: [], MB: 0, waitS: 0, sampleS: 0 };
  // The next photo is on its way while a tile is being worked on, never more than one at a time
  const get = async (key) => { const t = performance.now(); try { return { key, ...(await loadPhoto(key)), s: (performance.now() - t) / 1000 }; } catch (e) { return { key, error: e.message }; } };
  let next = todo.length ? get(todo[0]) : null;
  for (let n = 0; n < todo.length; n++) {
    const got = await next;
    await sleep(PAUSE);
    next = n + 1 < todo.length ? get(todo[n + 1]) : null;
    if (got.error) { sum.failed.push(got.key); console.log(`${got.key}: ${got.error}`); continue; }
    const t = performance.now(), s = sampleTile(readTile(got.key), got.photo);
    fs.writeFileSync(`${sampleFile(got.key)}.part`, zlib.gzipSync(v8.serialize(s), { level: 4 }));
    fs.renameSync(`${sampleFile(got.key)}.part`, sampleFile(got.key));
    sum.done++; sum.MB += got.bytes / 1e6; sum.waitS += got.s; sum.sampleS += (performance.now() - t) / 1000;
    const spent = (performance.now() - t0) / 1000;
    console.log(`${got.key}: ${n + 1}/${todo.length}, leans ${s.sure}/4 ${s.leans.map((l) => `${l.u.toFixed(2)}/${l.v.toFixed(2)}`).join(' ')}, photo ${got.s.toFixed(1)} s, ${Math.round(((spent / (n + 1)) * (todo.length - n - 1)) / 60)} min left`);
  }
  console.log({ ...sum, totalS: (performance.now() - t0) / 1000 });
}

// --- colours --------------------------------------------------------------------
/**
 * Air between the plane and the ground adds light, blue the most: HAZE is taken off, GAIN brings what is left to
 * the level of the game's own palette (it lights its colours itself, the photo is in full sun). Set by eye and by
 * three things of known colour: red roof tiles, lawns, stone slabs.
 */
const HAZE = [18, 40, 62], GAIN = [0.92, 1.08, 1.2];
/** How bright asphalt comes out around the Rynek, where the above was set; other flights are brought to that */
const ROAD = 112;
/** The game's own ground colours (AREA_COLOR in src/city/tileMesh.ts), and how far the photo may move them */
const SOFT = {
  [AREA.residential]: ['7d8263', 0.5], [AREA.farmland]: ['8b8558', 0.8], [AREA.wetland]: ['5f6d48', 0.5], [AREA.park]: ['62753f', 0.5], [AREA.grass]: ['6b7d45', 0.6],
  [AREA.scrub]: ['55683a', 0.5], [AREA.wood]: ['43572f', 0.35], [AREA.sand]: ['b0a27f', 0.6], [AREA.pitch]: ['5f8a4a', 0.6],
};
const FAR = 30;
const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The colours of satellite pictures lie further apart; times this as far as those of the photo do on the same fields (Wrocław, 2025) */
const SPACE = 0.6;

/** Bins of a histogram as rows n, r, g, b: shadows left out, haze taken off, times `ex` */
function lit(h, ex, keepShade = false, space = false) {
  const out = [];
  if (space) { for (let i = 0; i < h.n.length; i++) out.push([h.n[i], h.c[i * 3], h.c[i * 3 + 1], h.c[i * 3 + 2]]); return out; } // no haze and no shadows to speak of
  for (let i = 0; i < h.n.length; i++) {
    const c = [h.c[i * 3], h.c[i * 3 + 1], h.c[i * 3 + 2]];
    if (keepShade || !shaded(...c)) out.push([h.n[i], ...c.map((v, k) => Math.max(0, (v - HAZE[k]) * GAIN[k] * ex))]);
  }
  return out;
}
const count = (list) => list.reduce((s, r) => s + r[0], 0);
const leafy = ([, r, g, b]) => g > r * 1.03 && g > b * 1.15;
/** Brick red to orange, as roof tiles */
const tile = (r, g, b) => r > g * 1.22 && r > b * 1.22;

/**
 * Typical colour of a set of pixels: the fullest cell of a coarse colour histogram (with its neighbours), and
 * the mean of what lies there. Chimneys, dormers and what is left of shadows end up in other cells.
 */
function typical(list, least) {
  const C = 20, V = 20, bins = new Map();
  if (count(list) < least) return null;
  for (const [n, r, g, b] of list) {
    const k = (Math.floor(r / C) * V + Math.floor(g / C)) * V + Math.floor(b / C), c = bins.get(k) ?? [0, 0, 0, 0];
    c[0] += n; c[1] += r * n; c[2] += g * n; c[3] += b * n;
    bins.set(k, c);
  }
  let best = null;
  for (const k of bins.keys()) {
    const s = [0, 0, 0, 0];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) bins.get(k + (a * V + b) * V + c)?.forEach((v, i) => (s[i] += v));
    if (!best || s[0] > best[0]) best = s;
  }
  return best.slice(1).map((v) => v / best[0]);
}
const median = (list) => { const v = list.filter((x) => x !== undefined).sort((a, b) => a - b); return v[v.length >> 1]; };

function pack(c) {
  const [r, g, b] = c.map((v) => Math.max(0, Math.min(255, v)));
  return Math.max(1, (Math.round(r / 8.226) << 11) | (Math.round(g / 4.048) << 5) | Math.round(b / 8.226));
}
/** Colour strength times `k`, glaring white and pitch black held back */
function tone(c, k) {
  const grey = lum(...c), level = grey > 150 ? 150 + (grey - 150) * 0.4 : grey < 90 ? 90 - (90 - grey) * 0.4 : grey;
  return c.map((v) => level + (v - grey) * k);
}
function roofColour(h, ex) {
  const all = lit(h, ex), clear = all.filter((r) => !leafy(r)); // trees hang over many roofs
  if (count(clear) < count(all) * 0.25) return 0;
  // Only the tiled part, if there is a fair share of it: that is what one sees from the street
  const red = clear.filter(([, ...c]) => tile(...c)), c = typical(count(red) > count(clear) * 0.25 ? red : clear, 10);
  if (!c) return 0;
  if (tile(...c)) { const [r, g, b] = tone(c, 1.35); return pack([r, Math.max(g, r * 0.4), Math.min(b, Math.max(g, r * 0.4) * 0.9)]); }
  const [r, g, b] = tone(c, 0.9);
  return pack([Math.min(r, g * 1.16), g, Math.min(b, g * 1.05)]); // no roof is purple: that is red in half shadow
}
const hardColour = (list) => { const c = typical(list.filter((r) => !leafy(r)), 15); return c ? pack(tone(c, 0.5)) : 0; };
/** The photo says how this lawn or field differs from the usual one around (`ref`), the game's palette what that one is */
function softColour(kind, c, ref, more = 1) {
  const [hex, k] = SOFT[kind], d = c.map((v, i) => (v - ref[i]) * k * more), far = Math.hypot(...d);
  return pack(rgb(hex).map((v, i) => v + d[i] * Math.min(1, FAR / (far || 1))));
}

/** Areas are cut at the edges of tiles: the pieces of one lawn share their pixels, or a seam would show */
function joinAreas(tiles) {
  const root = new Map(), find = (a) => { while (root.get(a) !== a) { root.set(a, root.get(root.get(a))); a = root.get(a); } return a; };
  for (const t of tiles.values()) for (const a of t.tile.areas) root.set(a, a);
  const H = T / 2 - 0.05, near = (r, axis, side) => { const s = []; for (let i = 0; i < r.length; i += 2) if (r[i + axis] * side > H) s.push(r[i + 1 - axis]); return s.length > 1 ? [Math.min(...s), Math.max(...s)] : null; };
  for (const [key, a] of tiles) for (const [di, dj] of [[1, 0], [0, 1]]) {
    const [i, j] = key.split('_').map(Number), b = tiles.get(`${i + di}_${j + dj}`), axis = di ? 0 : 1;
    if (!b) continue;
    const there = b.tile.areas.map((q) => [q, near(q.rings[0], axis, -1)]).filter(([, f]) => f);
    for (const p of a.tile.areas) {
      const e = near(p.rings[0], axis, 1);
      if (e) for (const [q, f] of there) if (q.kind === p.kind && Math.min(e[1], f[1]) - Math.max(e[0], f[0]) >= 2) root.set(find(q), find(p));
    }
  }
  return find;
}

const HARD = new Set([AREA.built, AREA.parking, AREA.plaza]);
function apply() {
  const tiles = new Map();
  let stale = 0;
  for (const key of allKeys()) {
    const t = readTile(key), s = readSample(key);
    if (s && s.hash === t.hash) tiles.set(key, { ...t, s }); else if (s) stale++;
  }
  // Brightness of the photo around each tile, from its asphalt
  const around = (key, far, get) => { const [i, j] = key.split('_').map(Number), out = []; for (let a = -far; a <= far; a++) for (let b = -far; b <= far; b++) { const t = tiles.get(`${i + a}_${j + b}`); if (t) out.push(get(t)); } return out; };
  for (const t of tiles.values()) { const c = typical(lit(t.s.road, 1), 200); t.road = c ? lum(...c) : undefined; }
  for (const t of tiles.values()) t.ex = Math.max(0.8, Math.min(1.2, (ROAD / (median(around(t.key, 2, (o) => o.road)) ?? ROAD)) ** 0.4)); // in part it is the asphalt itself that is paler
  // The usual colour of each kind of ground there: flights differ in season, too
  for (const t of tiles.values()) { t.usual = {}; for (const kind of Object.keys(SOFT)) t.usual[kind] = typical(t.tile.areas.flatMap((a, k) => (a.kind === +kind ? lit(t.s.areas[k], t.ex, a.kind === AREA.wood, t.s.satellite) : [])), 200); }
  for (const t of tiles.values()) { t.ref = {}; for (const kind of Object.keys(SOFT)) { const near = around(t.key, 4, (o) => o.usual[kind]).filter(Boolean); if (near.length) t.ref[kind] = [0, 1, 2].map((i) => median(near.map((c) => c[i]))); } }
  const find = joinAreas(tiles), pieces = new Map(), colour = new Map();
  for (const t of tiles.values()) t.tile.areas.forEach((a, k) => { const r = find(a); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r).push([t, t.s.areas[k]]); });
  for (const [r, list] of pieces) {
    if (r.kind === AREA.water || r.kind === AREA.bridge) continue;
    const px = list.flatMap(([t, h]) => lit(h, t.ex, r.kind === AREA.wood, t.s.satellite));
    if (HARD.has(r.kind) && list.some(([t]) => t.s.satellite)) continue;
    if (HARD.has(r.kind)) { colour.set(r, hardColour(px)); continue; }
    const c = typical(px, 15), refs = list.map(([t]) => t.ref[r.kind]).filter(Boolean);
    colour.set(r, c && refs.length ? softColour(r.kind, c, [0, 1, 2].map((i) => refs.reduce((s, v) => s + v[i], 0) / refs.length), list.some(([t]) => t.s.satellite) ? SPACE : 1) : 0);
  }
  const sum = { tiles: 0, stale, areas: 0, ofAreas: 0, roofs: 0, ofRoofs: 0, grownB: 0 };
  for (const t of tiles.values()) {
    const areas = t.tile.areas.map((a) => (roofsOnly ? a.photo : colour.get(find(a))) ?? 0);
    const roofs = t.tile.buildings.map((b, k) => (b.flags & (B_RAISED | B_HIDDEN) ? 0 : roofColour(t.s.roofs[k], t.ex)));
    const out = appendPhoto(t.plain, areas, roofs);
    fs.writeFileSync(path.join(cityDir, `${t.key}.bin`), out);
    sum.tiles++; sum.areas += areas.filter(Boolean).length; sum.ofAreas += areas.length; sum.roofs += roofs.filter(Boolean).length; sum.ofRoofs += roofs.length; sum.grownB += out.length - t.plain.length;
  }
  // A new stamp, so that browsers fetch the tiles again
  const index = path.join(cityDir, 'index.json');
  fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(/"v":"[^"]*"/, `"v":"${Date.now().toString(36)}"`));
  console.log(sum);
}

if (mode === 'sample') await sample();
else if (mode === 'satellite') await satellite();
else if (mode === 'overlay') await overlay();
else if (mode === 'apply') apply();
else throw new Error('sample, satellite or apply?');
