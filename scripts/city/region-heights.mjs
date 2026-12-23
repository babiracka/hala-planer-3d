/**
 * Heights for areas away from Wrocław: GUGiK's height model (see heights.mjs), read without the limits of the city
 * (any square size, mountains). Files are named `{northing km}_{easting km}.tif` as there.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HALL_LAT, HALL_LON, lonLatToHall } from '../../src/city/geo.ts';
import { to1992 } from './heights.mjs';

/** Ground at the hall (m above sea level): `loadTerrain(...).zero` of the Wrocław squares. Every region shares it */
export const HALL_ZERO = 129.09;

export function hallToLonLat(x, z) {
  let lon = HALL_LON - z / 70000, lat = HALL_LAT - x / 111200;
  for (let i = 0; i < 8; i++) { const p = lonLatToHall(lon, lat); lat += (p[0] - x) / 111200; lon += (p[1] - z) / 70000; }
  return [lon, lat];
}

/** Returns height(x, z): metres above the hall at a hall position. Outside the data and in large holes: NaN */
export function loadRegionTerrain(dir) {
  const files = fs.readdirSync(dir).filter((q) => /^\d+_\d+\.tif$/.test(q)).map((q) => {
    const b = fs.readFileSync(path.join(dir, q)), o = b.readUInt32LE(4), tag = {};
    for (let i = 0; i < b.readUInt16LE(o); i++) { const p = o + 2 + i * 12; tag[b.readUInt16LE(p)] = [b.readUInt32LE(p + 4), b.readUInt16LE(p + 2) === 3 ? b.readUInt16LE(p + 8) : b.readUInt32LE(p + 8)]; }
    if (tag[259][1] !== 1) throw new Error(`${q}: compressed`);
    return { b, tag, w: tag[256][1], h: tag[257][1], px: b.readDoubleLE(tag[33550][1]), n: +q.split('_')[0] * 1000, e: +q.split('_')[1].slice(0, -4) * 1000 };
  });
  const { px } = files[0];
  if (files.some((q) => Math.abs(q.px - px) > 1e-6)) throw new Error('mixed resolutions');
  const E0 = Math.min(...files.map((q) => q.e)), N1 = Math.max(...files.map((q) => q.n + q.h * px));
  const W = Math.round((Math.max(...files.map((q) => q.e + q.w * px)) - E0) / px), H = Math.round((N1 - Math.min(...files.map((q) => q.n))) / px);
  const src = new Float32Array(W * H).fill(NaN);
  for (const { b, tag, w, h, n, e } of files) {
    const rows = tag[278][1], top = Math.round((N1 - n) / px) - h, left = Math.round((e - E0) / px);
    for (let y = 0; y < h; y++) {
      const strip = Math.floor(y / rows), at = (tag[273][0] > 1 ? b.readUInt32LE(tag[273][1] + strip * 4) : tag[273][1]) + (y % rows) * w * 4;
      for (let x = 0; x < w; x++) { const v = b.readFloatLE(at + x * 4); src[(top + y) * W + left + x] = v > 40 && v < 1700 ? v : NaN; }
    }
  }
  // The server leaves whole sheets blank when a request covers too many: only small gaps are filled, from the
  // nearest known neighbours, ring by ring. The rest stays NaN, for the caller to notice
  let holes = 0;
  for (let pass = 0; pass < 6; pass++) {
    const fill = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      if (!Number.isNaN(src[j * W + i])) continue;
      let s = 0, k = 0;
      for (let q = Math.max(0, j - 1); q <= Math.min(H - 1, j + 1); q++) for (let p = Math.max(0, i - 1); p <= Math.min(W - 1, i + 1); p++) { const v = src[q * W + p]; if (!Number.isNaN(v)) { s += v; k++; } }
      if (k) fill.push(j * W + i, s / k);
    }
    if (!fill.length) break;
    holes += fill.length / 2;
    for (let i = 0; i < fill.length; i += 2) src[fill[i]] = fill[i + 1];
  }
  const at1992 = (E, N) => {
    const u = (E - E0) / px - 0.5, v = (N1 - N) / px - 0.5, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return NaN;
    const o = j * W + i, fu = u - i, fv = v - j;
    return (src[o] * (1 - fu) + src[o + 1] * fu) * (1 - fv) + (src[o + W] * (1 - fu) + src[o + W + 1] * fu) * fv;
  };
  const knots = new Map();
  const knot = (i, j) => { const k = i * 1000 + j; let v = knots.get(k); if (!v) knots.set(k, (v = to1992(...hallToLonLat(i * 500, j * 500)))); return v; };
  const height = (x, z) => {
    const i = Math.floor(x / 500), j = Math.floor(z / 500), u = x / 500 - i, v = z / 500 - j;
    const [p, q, r, s] = [knot(i, j), knot(i + 1, j), knot(i, j + 1), knot(i + 1, j + 1)];
    const mix = (k) => (p[k] * (1 - u) + q[k] * u) * (1 - v) + (r[k] * (1 - u) + s[k] * u) * v;
    return at1992(mix(0), mix(1)) - HALL_ZERO;
  };
  return { height, holes, cells: W * H };
}
