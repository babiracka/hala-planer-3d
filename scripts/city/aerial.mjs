/**
 * Aerial photo -> colours of roofs and ground, appended to finished tiles in public/city.
 *
 *   node scripts/city/aerial.mjs photo-folder public/city -19..-17 5..6 [--overlay]
 *
 * Photo: orthophoto map of GUGiK (geoportal.gov.pl, 25 cm), fetched per tile into photo-folder, which does not
 * belong in the repository. Only the colours go into the tiles, everything else in them stays byte for byte.
 * Can be run again. `--overlay` draws the outlines it sampled into photo-folder/*.ppm.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { HALL_LAT, HALL_LON, lonLatToHall } from '../../src/city/geo.ts';
import { appendPhoto, AREA, B_HIDDEN, B_RAISED, decodeTile, encodeTile, LINE, TILE_SIZE } from '../../src/city/tileFormat.ts';

const [, , photoDir, cityDir, iRange, jRange, ...opts] = process.argv;
const range = (s) => { const [a, b = a] = s.split('..').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); };
const WMS = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution';
const T = TILE_SIZE, STEP = 0.25, MARGIN = 60, N = (T + 2 * MARGIN) / STEP; // photo grid: N x N, square with the tile

// --- hall metres -> PUWG 1992 (EPSG:2180) -------------------------------------
const RAD = Math.PI / 180, A = 6378137, E2 = 0.00669437999014, EP2 = E2 / (1 - E2);
const meridian = (p) => A * ((1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256) * p - ((3 * E2) / 8 + (3 * E2 ** 2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * p) + ((15 * E2 ** 2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * p));
function puwg(lon, lat) {
  const p = lat * RAD, s = Math.sin(p), c = Math.cos(p), n = A / Math.sqrt(1 - E2 * s * s), t = (s / c) ** 2, k = EP2 * c * c, a = (lon - 19) * RAD * c;
  return [500000 + 0.9993 * n * (a + ((1 - t + k) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * k - 58 * EP2) * a ** 5) / 120),
    -5300000 + 0.9993 * (meridian(p) + n * (s / c) * ((a * a) / 2 + ((5 - t + 9 * k + 4 * k * k) * a ** 4) / 24 + ((61 - 58 * t + t * t) * a ** 6) / 720))];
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
/** 8 bit RGB(A) PNG without interlacing -> { w, h, ch, px } */
function decodePng(d) {
  let o = 8, w = 0, h = 0, ch = 3;
  const idat = [];
  while (o < d.length) {
    const n = d.readUInt32BE(o), type = d.toString('latin1', o + 4, o + 8), c = d.subarray(o + 8, o + 8 + n);
    if (type === 'IHDR') { w = c.readUInt32BE(0); h = c.readUInt32BE(4); ch = { 2: 3, 6: 4 }[c[9]]; if (c[8] !== 8 || !ch || c[12]) throw new Error('unexpected kind of PNG'); }
    if (type === 'IDAT') idat.push(c);
    o += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * ch, px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const at = y * row + i, a = i >= ch ? px[at - ch] : 0, b = y ? px[at - row] : 0, c = y && i >= ch ? px[at - row - ch] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, [u, v, r] = [Math.abs(q - a), Math.abs(q - b), Math.abs(q - c)]; p = u <= v && u <= r ? a : v <= r ? b : c; }
      px[at] = raw[y * (row + 1) + 1 + i] + p;
    }
  }
  return { w, h, ch, px };
}

const stats = { downloadedMB: 0, downloadS: 0 };
/** Photo of a tile and MARGIN around it, turned to the axes of the hall: N x N x RGB, index (iz * N + ix) * 3 */
async function loadPhoto(i, j) {
  const [x0, z0] = [i * T - MARGIN, j * T - MARGIN], S = T + 2 * MARGIN;
  const at = (x, z) => puwg(...hallToLonLat(x, z));
  const [o, u, v, w] = [at(x0, z0), at(x0 + S, z0), at(x0, z0 + S), at(x0 + S, z0 + S)]; // straight to within centimetres
  const e0 = Math.floor(Math.min(o[0], u[0], v[0], w[0])) - 1, n0 = Math.floor(Math.min(o[1], u[1], v[1], w[1])) - 1;
  const size = Math.ceil(Math.max(o[0], u[0], v[0], w[0], e0 + o[1] - n0, e0 + u[1] - n0, e0 + v[1] - n0, e0 + w[1] - n0) - e0) + 1;
  const file = path.join(photoDir, `${i}_${j}.png`), side = size / STEP;
  if (!fs.existsSync(file)) {
    const t0 = performance.now();
    let data = null;
    // A busy server answers with a white picture and HTTP 200: a real photo of this size takes megabytes
    for (let n = 0; !data; n++) {
      const res = await fetch(`${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=Raster&STYLES=&CRS=EPSG:2180&BBOX=${[n0, e0, n0 + size, e0 + size]}&WIDTH=${side}&HEIGHT=${side}&FORMAT=image/png`);
      const got = Buffer.from(await res.arrayBuffer());
      if (res.ok && got.readUInt32BE(0) === 0x89504e47 && got.length > side * side * 0.2) data = got;
      else if (n === 5) throw new Error(`photo ${i}_${j}: HTTP ${res.status}, ${got.length} B`);
      else await new Promise((r) => setTimeout(r, 1500 * (n + 1)));
    }
    fs.writeFileSync(file, data);
    stats.downloadedMB += data.length / 1e6; stats.downloadS += (performance.now() - t0) / 1000;
  }
  const png = decodePng(fs.readFileSync(file)), out = new Uint8Array(N * N * 3);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
    const a = (ix + 0.5) / N, b = (iz + 0.5) / N;
    const px = Math.floor((o[0] + (u[0] - o[0]) * a + (v[0] - o[0]) * b - e0) / STEP), py = Math.floor((n0 + size - o[1] - (u[1] - o[1]) * a - (v[1] - o[1]) * b) / STEP);
    const q = (py * png.w + px) * png.ch, r = (iz * N + ix) * 3;
    out[r] = png.px[q]; out[r + 1] = png.px[q + 1]; out[r + 2] = png.px[q + 2];
  }
  return out;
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

/** Of a roof only the tiled part, if there is a fair share of it: that is what one sees from the street */
function tiles(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 3) if (list[i] > list[i + 1] * 1.22 && list[i] > list[i + 2] * 1.22) out.push(list[i], list[i + 1], list[i + 2]);
  return out.length > list.length * 0.25 ? out : list;
}

/** Of paved ground only what is not green: trees over a square are not its colour */
function paved(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 3) {
    const [r, g, b] = [0, 1, 2].map((k) => (list[i + k] - HAZE[k]) * GAIN[k]);
    if (g < r * 0.95 || g < b * 1.15) out.push(list[i], list[i + 1], list[i + 2]);
  }
  return out;
}

/**
 * Typical colour of a set of pixels: the fullest cell of a coarse colour histogram (with its neighbours), and
 * the mean of what lies there. Chimneys, dormers and what is left of shadows end up in other cells.
 */
function typical(list, least) {
  const Q = 20, W = 14, bins = new Map();
  let kept = 0;
  for (let i = 0; i < list.length; i += 3) {
    const [r, g, b] = [list[i], list[i + 1], list[i + 2]];
    if (shaded(r, g, b)) continue;
    kept++;
    const k = Math.floor(r / Q) * W * W + Math.floor(g / Q) * W + Math.floor(b / Q), c = bins.get(k) ?? [0, 0, 0, 0];
    c[0]++; c[1] += r; c[2] += g; c[3] += b;
    bins.set(k, c);
  }
  if (kept < least) return null;
  let best = null;
  for (const k of bins.keys()) {
    const s = [0, 0, 0, 0];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) bins.get(k + a * W * W + b * W + c)?.forEach((v, i) => (s[i] += v));
    if (!best || s[0] > best[0]) best = s;
  }
  return best.slice(1).map((v) => v / best[0]);
}

/**
 * The photo is not a true orthophoto: roofs lean away from the point under the plane. How far per metre of height,
 * around a place in the tile: the shift with which the outlines hold the most roof tiles and the least shadow
 * and sunlit wall.
 */
function findLean(photo, buildings, cx, cz) {
  const far = (b) => Math.hypot(b.rings[0][0] - cx, b.rings[0][1] - cz);
  const tall = buildings.filter((b) => !(b.flags & B_HIDDEN) && b.minHeight === 0 && b.height > 8 && Math.abs(b.rings[0][0]) < T / 2 && Math.abs(b.rings[0][1]) < T / 2).sort((p, q) => far(p) - far(q)).slice(0, 45);
  const kind = (i) => { const [r, g, b] = [photo[i * 3], photo[i * 3 + 1], photo[i * 3 + 2]]; return shaded(r, g, b) || lum(r, g, b) > 200 ? -1 : r > g * 1.25 && r > b * 1.25 ? 1 : 0; };
  const score = (u, v) => {
    let sum = 0, n = 0;
    for (const b of tall) { const h = b.height + b.roofHeight / 2; scan(b.rings, u * h, v * h, (i) => { if (i & 1) return; n++; sum += kind(i); }, 4); }
    return sum / (n || 1);
  };
  let best = [-Infinity, 0, 0];
  for (const [span, step] of [[0.7, 0.1], [0.075, 0.025]]) {
    const [, u0, v0] = best;
    for (let u = u0 - span; u <= u0 + span + 1e-9; u += step) for (let v = v0 - span; v <= v0 + span + 1e-9; v += step) { const s = score(u, v); if (s > best[0]) best = [s, u, v]; }
  }
  return { u: best[1], v: best[2], score: best[0], straight: score(0, 0) };
}

/**
 * Air between the plane and the ground adds light, blue the most: HAZE is taken off, GAIN brings what is left to
 * the level of the game's own palette (it lights its colours itself, the photo is in full sun). Set by eye and by
 * three things of known colour: red roof tiles, lawns, stone slabs.
 */
const HAZE = [18, 40, 62], GAIN = [0.92, 1.08, 1.2];
const CHROMA = 1.45;
function pack(c, chroma = CHROMA) {
  if (!c) return 0;
  const lit = c.map((v, i) => (v - HAZE[i]) * GAIN[i]), grey = lum(...lit);
  const [r, g, blue] = lit.map((v) => Math.max(0, Math.min(255, grey + (v - grey) * chroma)));
  const b = Math.min(blue, g * 1.12); // no roof is purple: that is red in half shadow
  return Math.max(1, (Math.round(r / 8.226) << 11) | (Math.round(g / 4.048) << 5) | Math.round(b / 8.226));
}

// --- tiles ----------------------------------------------------------------------
fs.mkdirSync(photoDir, { recursive: true });
const done = [];
const keys = range(iRange).flatMap((i) => range(jRange).map((j) => [i, j]));
const photos = [];
for (const [i, j] of keys) photos.push(await loadPhoto(i, j)); // one at a time, see above
const t0 = performance.now();
keys.forEach(([i, j], n) => {
  const photo = photos[n], file = path.join(cityDir, `${i}_${j}.bin`), raw = fs.readFileSync(file);
  const tile = decodeTile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const plain = raw.subarray(0, encodeTile(tile).length); // without the colours of an earlier run
  const leans = [-T / 4, T / 4].flatMap((x) => [-T / 4, T / 4].map((z) => findLean(photo, tile.buildings, x, z)));
  const leanAt = (b) => leans[(b.rings[0][0] > 0 ? 2 : 0) + (b.rings[0][1] > 0 ? 1 : 0)];
  const px = (list) => (q) => list.push(photo[q * 3], photo[q * 3 + 1], photo[q * 3 + 2]);
  // What one sees at each point of the ground: which area, or something else on top
  const top = new Int16Array(N * N).fill(-1);
  tile.areas.forEach((a, k) => scan(a.rings, 0, 0, (q) => { top[q] = k; }));
  const roofs = tile.buildings.map((b) => {
    const lean = leanAt(b), [dx, dz] = [lean.u * (b.height + b.roofHeight / 2), lean.v * (b.height + b.roofHeight / 2)], list = [];
    if (!(b.flags & B_HIDDEN)) scan(b.rings, dx, dz, px(list));
    for (let k = 0; k <= 4; k++) scan(b.rings, (dx * k) / 4, (dz * k) / 4, (q) => { top[q] = -1; });
    return typical(tiles(list), 40);
  });
  for (const l of [...tile.lines, ...tile.decks]) {
    if (l.kind === LINE.stream) continue;
    for (let k = 2; k < l.pts.length; k += 2) {
      const [ax, az, bx, bz] = l.pts.slice(k - 2, k + 2), len = Math.hypot(bx - ax, bz - az) || 1, w = l.width / 2 + 0.5, [nx, nz] = [(-(bz - az) / len) * w, ((bx - ax) / len) * w];
      scan([[ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz]], 0, 0, (q) => { top[q] = -1; });
    }
  }
  const areas = tile.areas.map(() => []);
  for (let q = 0; q < top.length; q++) {
    const k = top[q], x = q % N, z = Math.floor(q / N);
    if (k >= 0 && x >= MARGIN / STEP && z >= MARGIN / STEP && x < N - MARGIN / STEP && z < N - MARGIN / STEP) px(areas[k])(q);
  }
  done.push({ i, j, file, plain, tile, roofs, areas, group: areas.map((_, k) => ({ tile: n, k })) });
  console.log(`${i}_${j}: lean per m ${leans.map((l) => `${l.u.toFixed(2)}/${l.v.toFixed(2)} (${l.straight.toFixed(2)} -> ${l.score.toFixed(2)})`).join(' ')}, roofs ${roofs.filter(Boolean).length} of ${tile.buildings.filter((b) => !(b.flags & B_HIDDEN)).length}`);
  if (opts.includes('--overlay')) {
    const img = Buffer.from(photo);
    const dot = (x, z, c) => { const [ix, iz] = [Math.floor(cellOf(x)), Math.floor(cellOf(z))]; if (ix >= 0 && iz >= 0 && ix < N && iz < N) img.set(c, (iz * N + ix) * 3); };
    for (const b of tile.buildings) if (!(b.flags & B_HIDDEN)) for (const r of b.rings) for (let a = 0, k = r.length - 2; a < r.length; k = a, a += 2) for (let s = 0; s <= 1; s += 0.004) {
      const [x, z] = [r[k] + (r[a] - r[k]) * s, r[k + 1] + (r[a + 1] - r[k + 1]) * s];
      dot(x, z, [0, 90, 255]); dot(x + leanAt(b).u * b.height, z + leanAt(b).v * b.height, [255, 255, 0]);
    }
    fs.writeFileSync(path.join(photoDir, `${i}_${j}.ppm`), Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), img]));
  }
});
// Areas are cut at the edges of tiles: the pieces of one lawn share their pixels, or a seam would show
const H = T / 2 - 0.05, near = (r, axis, side) => { const s = []; for (let i = 0; i < r.length; i += 2) if (r[i + axis] * side > H) s.push(r[i + 1 - axis]); return s.length > 1 ? [Math.min(...s), Math.max(...s)] : null; };
for (const a of done) for (const [di, dj] of [[1, 0], [0, 1]]) {
  const b = done.find((t) => t.i === a.i + di && t.j === a.j + dj);
  if (!b) continue;
  a.tile.areas.forEach((p, k) => {
    const e = near(p.rings[0], di ? 0 : 1, 1);
    if (e) b.tile.areas.forEach((q, m) => {
      const f = q.kind === p.kind && near(q.rings[0], di ? 0 : 1, -1);
      if (!f || Math.min(e[1], f[1]) - Math.max(e[0], f[0]) < 2 || a.areas[k] === b.areas[m]) return;
      const [one, two] = [a.areas[k], b.areas[m]], both = one.concat(two);
      for (const t of done) t.areas.forEach((l, s) => { if (l === one || l === two) t.areas[s] = both; });
    });
  });
}
const HARD = new Set([AREA.built, AREA.parking, AREA.plaza]);
for (const t of done) {
  const areas = t.tile.areas.map((a, k) => (a.kind === AREA.water || a.kind === AREA.bridge ? 0 : HARD.has(a.kind) ? pack(typical(paved(t.areas[k]), 60), 1) : pack(typical(t.areas[k], 60))));
  const out = appendPhoto(t.plain, areas, t.tile.buildings.map((b, k) => (b.flags & B_RAISED ? 0 : pack(t.roofs[k]))));
  fs.writeFileSync(t.file, out);
  console.log(`${t.i}_${t.j}: ${t.plain.length} -> ${out.length} B, areas ${areas.filter(Boolean).length} of ${areas.length}`);
}
// A new stamp, so that browsers fetch the tiles again
const index = path.join(cityDir, 'index.json');
fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(/"v":"[^"]*"/, `"v":"${Date.now().toString(36)}"`));
console.log({ ...stats, sampleS: +((performance.now() - t0) / 1000).toFixed(1) });
