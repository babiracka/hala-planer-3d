/**
 * Terrain for the city: GUGiK's open height model (NMT, PL-KRON86-NH / NH, 1 m grid sampled every 5 m) turned
 * into a 20 m grid in hall coordinates, 1:1 vertically, measured from the ground at the hall.
 *
 * Input: 5 x 5 km GeoTIFFs (float32, uncompressed, EPSG:2180) named `{northing km}_{easting km}.tif`, from
 *   https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WCS/DigitalTerrainModelFormatTIFF
 *   ?SERVICE=WCS&REQUEST=GetCoverage&VERSION=2.0.1&COVERAGEID=DTM_PL-KRON86-NH_TIFF&FORMAT=image/tiff
 *   &SUBSET=x(E,E+5000)&SUBSET=y(N,N+5000)&SCALEFACTOR=0.2
 */
import fs from 'node:fs';
import path from 'node:path';
import { HALL_LAT, HALL_LON, lonLatToHall } from '../../src/city/geo.ts';
import { HEIGHT_STEP } from '../../src/city/tileFormat.ts';
import { CITY_BOUNDS as hall, siteDistance } from '../../src/city/bounds.ts';

// WGS84 -> PL-1992 (Krüger series)
const a = 6378137, f = 1 / 298.257222101, n = f / (2 - f), A = (a / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64), e = Math.sqrt(f * (2 - f));
const AL = [n / 2 - (2 * n * n) / 3 + (5 * n ** 3) / 16, (13 * n * n) / 48 - (3 * n ** 3) / 5, (61 * n ** 3) / 240];
export function to1992(lon, lat) {
  const p = (lat * Math.PI) / 180, l = ((lon - 19) * Math.PI) / 180;
  const t = Math.sinh(Math.atanh(Math.sin(p)) - e * Math.atanh(e * Math.sin(p)));
  const xi = Math.atan2(t, Math.cos(l)), et = Math.asinh(Math.sin(l) / Math.hypot(t, Math.cos(l)));
  let X = xi, Y = et;
  for (let i = 1; i <= 3; i++) { X += AL[i - 1] * Math.sin(2 * i * xi) * Math.cosh(2 * i * et); Y += AL[i - 1] * Math.cos(2 * i * xi) * Math.sinh(2 * i * et); }
  return [500000 + 0.9993 * A * Y, -5300000 + 0.9993 * A * X];
}
function hallToLonLat(x, z) {
  let lon = HALL_LON - z / 70000, lat = HALL_LAT - x / 111200;
  for (let i = 0; i < 6; i++) { const p = lonLatToHall(lon, lat); lat += (p[0] - x) / 111200; lon += (p[1] - z) / 70000; }
  return [lon, lat];
}

const PX = 5; // source sampling (m)
/** Ground at the hall above sea level (m): `zero` below, for the regions that do not have its square */
export const HALL_ZERO = 129.09;

/** `region`: see regions.mjs; without it Wrocław */
export function loadTerrain(dir, region = null) {
  const files = fs.readdirSync(dir).filter((q) => /^\d+_\d+\.tif$/.test(q)).map((q) => ({ q, n: +q.split('_')[0] * 1000, e: +q.split('_')[1].slice(0, -4) * 1000 }));
  const E0 = Math.min(...files.map((q) => q.e)), N1 = Math.max(...files.map((q) => q.n)) + 5000;
  const S = 5000 / PX, cols = (Math.max(...files.map((q) => q.e)) + 5000 - E0) / 5000, W = cols * S, H = (N1 - Math.min(...files.map((q) => q.n))) / PX;
  const src = []; // by square: along a route most of the rectangle around them is empty
  for (const { q, n: north, e: east } of files) {
    const b = fs.readFileSync(path.join(dir, q)), o = b.readUInt32LE(4), tag = {};
    for (let i = 0; i < b.readUInt16LE(o); i++) { const p = o + 2 + i * 12; tag[b.readUInt16LE(p)] = [b.readUInt32LE(p + 4), b.readUInt16LE(p + 2) === 3 ? b.readUInt16LE(p + 8) : b.readUInt32LE(p + 8)]; }
    const out = (src[((N1 - north - 5000) / 5000) * cols + (east - E0) / 5000] = new Float32Array(S * S));
    const w = tag[256][1], h = tag[257][1], rows = tag[278][1];
    if (w !== 5000 / PX || h !== 5000 / PX || tag[259][1] !== 1) throw new Error(`${q}: unexpected layout`);
    for (let y = 0; y < h; y++) {
      const strip = Math.floor(y / rows), at = (tag[273][0] > 1 ? b.readUInt32LE(tag[273][1] + strip * 4) : tag[273][1]) + (y % rows) * w * 4;
      for (let x = 0; x < w; x++) { const v = b.readFloatLE(at + x * 4); out[y * S + x] = v > 40 && v < 400 ? v : NaN; }
    }
  }
  const px = (i, j) => src[Math.floor(j / S) * cols + Math.floor(i / S)]?.[(j % S) * S + (i % S)] ?? NaN;
  const at1992 = (E, N) => {
    const u = (E - E0) / PX - 0.5, v = (N1 - N) / PX - 0.5, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return NaN;
    const [p, q, r, s] = [px(i, j), px(i + 1, j), px(i, j + 1), px(i + 1, j + 1)], fu = u - i, fv = v - j;
    const m = (p * (1 - fu) + q * fu) * (1 - fv) + (r * (1 - fu) + s * fu) * fv;
    return Number.isNaN(m) ? [p, q, r, s].find((k) => !Number.isNaN(k)) ?? NaN : m;
  };
  // Hall -> PL-1992 is smooth: exact every 500 m, bilinear in between (error < 1 cm)
  const knots = new Map();
  const knot = (i, j) => { const k = (i + 200) * 1000 + j + 200; let v = knots.get(k); if (!v) knots.set(k, (v = to1992(...hallToLonLat(i * 500, j * 500)))); return v; };
  /** Raw terrain height above sea level at a hall position */
  const raw = (x, z) => {
    const i = Math.floor(x / 500), j = Math.floor(z / 500), u = x / 500 - i, v = z / 500 - j;
    const [p, q, r, s] = [knot(i, j), knot(i + 1, j), knot(i, j + 1), knot(i + 1, j + 1)];
    const mix = (k) => (p[k] * (1 - u) + q[k] * u) * (1 - v) + (r[k] * (1 - u) + s[k] * u) * v;
    return at1992(mix(0), mix(1));
  };
  if (region) return { raw, zero: HALL_ZERO, fine: region.fine(raw) };
  // Zero: the yard in front of the hall, which the game keeps flat
  const yard = [];
  for (let x = -40; x <= -10; x += 5) for (let z = -40; z <= 60; z += 5) yard.push(raw(x, z));
  yard.sort((p, q) => p - q);
  const zero = yard[yard.length >> 1];
  return { raw, zero, fine: (x, z) => { const h = raw(x, z); return Number.isNaN(h) ? 0 : (h - zero) * siteWeight(x, z); } };
}

/** 0 next to the hall's own flat map (or `d` metres from another one), 1 from 180 m away */
export function siteWeight(x, z, d = siteDistance(x, z)) {
  const t = Math.max(0, Math.min(1, (d - 32) / 150));
  return t * t * (3 - 2 * t);
}

/**
 * 20 m grid of ground heights (m from the ground at the hall). `isWater(x, z)` tells water at 5 m detail: the
 * bed is levelled at the water's surface up to its banks. `isStreet(x, z)`: nodes a street passes.
 */
export function buildGrid(terrain, isWater, isStreet, region = null) {
  const CITY_BOUNDS = region?.bounds ?? hall;
  const S = HEIGHT_STEP, x0 = Math.floor(CITY_BOUNDS.X_MIN / 500) * 500, z0 = Math.floor(CITY_BOUNDS.Z_MIN / 500) * 500;
  const nx = (Math.ceil(CITY_BOUNDS.X_MAX / 500) * 500 - x0) / S + 1, nz = (Math.ceil(CITY_BOUNDS.Z_MAX / 500) * 500 - z0) / S + 1;
  const h = new Float32Array(nx * nz), isWet = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = x0 + i * S, z = z0 + j * S;
    if (region?.skip?.(x, z)) continue;
    let sum = 0, w = 0, wet = Infinity;
    for (let p = -15; p <= 15; p += 5) for (let q = -15; q <= 15; q += 5) {
      const v = terrain.fine(x + p, z + q), k = 1 / (1 + (p * p + q * q) / 60);
      if (isWater(x + p, z + q)) wet = Math.min(wet, v); else { sum += v * k; w += k; }
    }
    const under = wet < Infinity && !(isStreet(x, z) && !isWater(x, z));
    h[i * nz + j] = under ? wet : sum / w;
    isWet[i * nz + j] = under ? 1 : 0;
  }
  // The model's water is uneven by a few decimetres: take the lowest within 100 m (rows, then columns)
  for (const [step, n, m, across] of [[1, nz, nx, nz], [nz, nx, nz, 1]]) for (let k = 0; k < m; k++) {
    const row = Float32Array.from({ length: n }, (_, i) => (isWet[k * across + i * step] ? h[k * across + i * step] : Infinity));
    for (let i = 0; i < n; i++) if (row[i] < Infinity) { let v = row[i]; for (let q = Math.max(0, i - 5); q <= Math.min(n - 1, i + 5); q++) if (row[q] > row[i] - 1.2) v = Math.min(v, row[q]); h[k * across + i * step] = v; }
  }
  if (region?.shape) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) h[i * nz + j] = region.shape(x0 + i * S, z0 + j * S, h[i * nz + j]);
  const node = (i, j) => h[Math.max(0, Math.min(nx - 1, i)) * nz + Math.max(0, Math.min(nz - 1, j))];
  /** The same triangles the game draws and drives on */
  const at = (x, z) => {
    const u = (x - x0) / S, v = (z - z0) / S, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const p = node(i, j), s = node(i + 1, j + 1);
    if (fu > fv) { const q = node(i + 1, j); return p + (q - p) * fu + (s - q) * fv; }
    const r = node(i, j + 1);
    return p + (r - p) * fv + (s - r) * fu;
  };
  return { at, node: (x, z) => node(Math.round((x - x0) / S), Math.round((z - z0) / S)) };
}
