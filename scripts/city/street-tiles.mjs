/**
 * The finished tiles as a place to put things in: what lies at a point, for lamps and traffic lights
 * (build-lamps.mjs). Reads public/city, a tile at a time when it is first asked for.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isKept } from '../../src/city/bounds.ts';
import { AREA, B_RAISED, B_SHELL, decodeTile, HEIGHT_N, HEIGHT_STEP, L_CROSSING, LINE, TILE_SIZE as T } from '../../src/city/tileFormat.ts';
import { S67_ROUTE } from '../../src/utils/s67Route.ts';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.join(root, 'public/city');
const HALF = T / 2;
const CELL = 25;
const PAD = 2; // cells beyond the edge

function terrainAt(h, x, z) { // as in tileMesh.ts
  const u = Math.max(0, Math.min(HEIGHT_N - 1, (x + HALF) / HEIGHT_STEP)), v = Math.max(0, Math.min(HEIGHT_N - 1, (z + HALF) / HEIGHT_STEP));
  const i = Math.min(HEIGHT_N - 2, Math.floor(u)), j = Math.min(HEIGHT_N - 2, Math.floor(v)), fu = u - i, fv = v - j, at = i * HEIGHT_N + j, p = h[at], s = h[at + HEIGHT_N + 1];
  if (fu > fv) { const q = h[at + HEIGHT_N]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1]; return p + (r - p) * fv + (s - r) * fu;
}
export const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
/** Distance to a stretch of a line, and how far along it (0..1) */
const near = (x, z, s) => { const dx = s.bx - s.ax, dz = s.bz - s.az, k = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-9))); return [Math.hypot(x - s.ax - k * dx, z - s.az - k * dz), k]; };

const loaded = new Map();
export function tileOf(x, z) {
  const i = Math.floor(x / T), j = Math.floor(z / T), k = `${i}_${j}`;
  let t = loaded.get(k);
  if (t !== undefined) return t;
  const f = path.join(dir, `${k}.bin`);
  if (!fs.existsSync(f)) { loaded.set(k, null); return null; }
  const b = fs.readFileSync(f), tile = decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const n = T / CELL + PAD * 2, grid = Array.from({ length: n * n }, () => null);
  const cell = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + HALF) / CELL) + PAD));
  const put = (box, pad, what, item) => { for (let p = cell(box[0] - pad); p <= cell(box[2] + pad); p++) for (let q = cell(box[1] - pad); q <= cell(box[3] + pad); q++) ((grid[p * n + q] ??= { segs: [], houses: [], ponds: [], trees: [] })[what]).push(item); };
  for (const [list, deck] of [[tile.lines, false], [tile.decks, true]]) for (const l of list) for (let p = 0; p + 3 < l.pts.length; p += 2) {
    const [ax, az, bx, bz] = l.pts.slice(p, p + 4), s = { ax, az, bx, bz, w: l.width, kind: l.kind, flags: l.flags, pave: l.pave, deck, y0: deck ? l.y[p / 2] : 0, y1: deck ? l.y[p / 2 + 1] : 0 };
    if (Math.hypot(bx - ax, bz - az) > 0.02) put([Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)], l.width / 2 + 3, 'segs', s);
  }
  const box = (r) => { let q = [Infinity, Infinity, -Infinity, -Infinity]; for (let p = 0; p < r.length; p += 2) q = [Math.min(q[0], r[p]), Math.min(q[1], r[p + 1]), Math.max(q[2], r[p]), Math.max(q[3], r[p + 1])]; return q; };
  for (const h of tile.buildings) if (!(h.flags & B_SHELL)) put(box(h.rings[0]), 1, 'houses', { rings: h.rings, raised: !!(h.flags & B_RAISED) });
  for (const a of tile.areas) if (a.kind === AREA.water) put(box(a.rings[0]), 0, 'ponds', a.rings);
  for (let p = 0; p < tile.trees.length; p += 2) put([tile.trees[p], tile.trees[p + 1], tile.trees[p], tile.trees[p + 1]], 1, 'trees', [tile.trees[p], tile.trees[p + 1]]);
  t = { i, j, ox: (i + 0.5) * T, oz: (j + 0.5) * T, heights: tile.heights, at: (x, z) => grid[cell(x) * n + cell(z)] ?? EMPTY };
  loaded.set(k, t);
  return t;
}
const EMPTY = { segs: [], houses: [], ponds: [], trees: [] };

export const groundAt = (x, z) => { const t = tileOf(x, z); return t ? terrainAt(t.heights, x - t.ox, z - t.oz) : 0; };

/** Streets, tracks and paths within `reach` of a point: { s, d: distance to the axis, y: height there, ux, uz } */
export function linesAt(x, z, reach) {
  const t = tileOf(x, z), out = [];
  if (!t) return out;
  const [lx, lz] = [x - t.ox, z - t.oz];
  for (const s of t.at(lx, lz).segs) {
    const [d, k] = near(lx, lz, s);
    if (d > reach + s.w / 2) continue;
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    out.push({ s, d, y: s.deck ? s.y0 + (s.y1 - s.y0) * k : terrainAt(t.heights, lx, lz), ux: (s.bx - s.ax) / len, uz: (s.bz - s.az) / len });
  }
  return out;
}

/** Height of the deck (pavement, street on a bridge) one stands on at a point near level `y`, or null */
export function deckAt(x, z, y) {
  let best = null;
  for (const l of linesAt(x, z, 0)) if (l.s.deck && l.d < l.s.w / 2 - 0.05 && Math.abs(l.y - y) < 0.9 && (best === null || l.y > best)) best = l.y;
  return best;
}

/** The S67 in cells, for what stands under it */
const S67 = new Set();
for (let i = 0; i + 7 < S67_ROUTE.length; i += 4) for (let k = 0; k < 4; k++) S67.add(`${Math.round((S67_ROUTE[i] + ((S67_ROUTE[i + 4] - S67_ROUTE[i]) * k) / 4) / 16)},${Math.round((S67_ROUTE[i + 1] + ((S67_ROUTE[i + 5] - S67_ROUTE[i + 1]) * k) / 4) / 16)}`);
const underS67 = (x, z) => { for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (S67.has(`${Math.round(x / 16) + a},${Math.round(z / 16) + b}`)) return true; return false; };

/**
 * What keeps a post of height `tall`, standing at height `y`, from this point: '' = nothing. Everything of the
 * street plan is measured as it is drawn.
 */
export function blockedAt(x, z, y, tall, bridge = false) {
  if (isKept(x, z)) return 'site';
  if (underS67(x, z)) return 's67';
  const t = tileOf(x, z);
  if (!t) return 'edge';
  const [lx, lz] = [x - t.ox, z - t.oz], c = t.at(lx, lz);
  for (const s of c.segs) {
    const [d, k] = near(lx, lz, s), yl = s.deck ? s.y0 + (s.y1 - s.y0) * k : terrainAt(t.heights, lx, lz), up = yl - y;
    if (s.deck && up > 1.5) { if (up < tall + 1 && d < s.w / 2 + 1.2) return 'under a bridge'; continue; }
    if (up < -1.5) continue; // passes below
    if (s.kind >= LINE.track && d < s.w / 2 + (bridge && s.deck ? 0.1 : 0.3)) return 'street';
    if (s.kind === LINE.tram && d < 1.75) return 'tram';
    if (s.kind === LINE.rail && d < 2.6) return 'rail';
    if (s.flags & L_CROSSING && d < 2.4) return 'crossing';
    if (s.kind === LINE.cycleway && d < s.w / 2 + 0.05) return 'cycle path';
    if (s.kind === LINE.stream && d < s.w / 2 + 0.3 && !bridge) return 'water';
  }
  for (const h of c.houses) {
    if (inRing(lx, lz, h.rings[0]) && !h.rings.slice(1).some((r) => inRing(lx, lz, r))) return 'building';
    for (const r of h.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (near(lx, lz, { ax: r[j], az: r[j + 1], bx: r[i], bz: r[i + 1] })[0] < 0.25) return 'building';
  }
  if (!bridge) for (const r of c.ponds) if (inRing(lx, lz, r[0]) && !r.slice(1).some((h) => inRing(lx, lz, h))) return 'water';
  for (const [tx, tz] of c.trees) if (Math.hypot(tx - lx, tz - lz) < 0.7) return 'tree';
  return '';
}

/** Buildings that reach into the 25 m cells around a point */
export function housesNear(x, z) {
  const seen = new Set();
  for (const a of [-CELL, 0, CELL]) for (const b of [-CELL, 0, CELL]) { const t = tileOf(x + a, z + b); if (t) for (const h of t.at(x + a - t.ox, z + b - t.oz).houses) seen.add(h); }
  return seen.size;
}
