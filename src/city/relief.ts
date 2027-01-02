import { type CityTile, HEIGHT_N, HEIGHT_STEP, L_BRIDGE, LINE, TILE_SIZE, type TileDeck, type TileLine } from './tileFormat.ts';

/**
 * Banks, quays, dikes and cuttings that the 20 m grid of the tiles cannot show: written by scripts/city/build-relief.py
 * in squares of 2 km (those of greenery.ts), read by the tile worker. Only erasable TypeScript: Node runs this file as is.
 *
 * Little endian, gzipped: magic, version (u16); for each of the 4 x 4 tiles a bit per cell of its 20 m grid (79 bytes,
 * lowest first, ix * 25 + iz): 1 = finer heights there; for each such cell, in the same order, 9 x 9 numbers: how far
 * the ground is above the triangles of the 20 m grid, every 2.5 m, in steps of 5 cm, each row as differences along z.
 * These are i16, all their low bytes first, then all high ones.
 */
const MAGIC = 0x4c52; // "RL"
const UNIT = 0.05;
const STEP = 2.5;
const PER = HEIGHT_STEP / STEP;
const CELLS = HEIGHT_N - 1;
const BITS = Math.ceil((CELLS * CELLS) / 8);
const TILES = 4;
/** Nodes along the side of a tile */
const N = CELLS * PER + 1;

export interface Relief {
  /** Which cells of the 20 m grid have finer heights (ix * 25 + iz) */
  cells: Uint8Array;
  /** What to add at the nodes of the finer grid, ix * 201 + iz (m) */
  up: Float32Array;
}

/** `data`: the unpacked square. Null if nothing is finer on this tile, or if it is not of this version */
export function decodeRelief(data: ArrayBuffer, ix: number, iz: number): Relief | null {
  const buf = new DataView(data);
  if (buf.getUint16(0, true) !== MAGIC || buf.getUint16(2, true) !== 1) return null;
  const mine = (((ix % TILES) + TILES) % TILES) * TILES + (((iz % TILES) + TILES) % TILES);
  const cells = new Uint8Array(CELLS * CELLS);
  let [before, count, all] = [0, 0, 0];
  for (let t = 0; t < TILES * TILES; t++) for (let k = 0; k < CELLS * CELLS; k++) {
    if (!((buf.getUint8(4 + t * BITS + (k >> 3)) >> (k & 7)) & 1)) continue;
    all++;
    if (t < mine) before++;
    else if (t === mine) { cells[k] = 1; count++; }
  }
  if (!count) return null;
  const size = (PER + 1) ** 2;
  const low = 4 + TILES * TILES * BITS;
  const high = low + all * size;
  const up = new Float32Array(N * N);
  let o = before * size;
  for (let k = 0; k < cells.length; k++) {
    if (!cells[k]) continue;
    const [i, j] = [Math.floor(k / CELLS) * PER, (k % CELLS) * PER];
    for (let a = 0; a <= PER; a++) {
      let v = 0;
      for (let b = 0; b <= PER; b++, o++) {
        v += buf.getUint8(low + o) | (buf.getInt8(high + o) << 8);
        up[(i + a) * N + j + b] = v * UNIT;
      }
    }
  }
  return { cells, up };
}

/** The tile with its finer heights. The last step: whatever levels the ground before works on the 20 m grid */
export function withRelief(tile: CityTile, relief: Relief | null): CityTile {
  if (!relief || tile.heights.length !== HEIGHT_N * HEIGHT_N) return tile;
  const h = tile.heights;
  const heights = new Float32Array(N * N);
  for (let a = 0; a < N; a++) {
    const i = Math.min(CELLS - 1, Math.floor(a / PER));
    const u = a / PER - i;
    for (let b = 0; b < N; b++) {
      const j = Math.min(CELLS - 1, Math.floor(b / PER));
      const v = b / PER - j;
      const at = i * HEIGHT_N + j;
      const [p, s] = [h[at], h[at + HEIGHT_N + 1]];
      // The triangles of `terrainAt`
      const k = a * N + b;
      heights[k] = (u > v ? p + (h[at + HEIGHT_N] - p) * u + (s - h[at + HEIGHT_N]) * v : p + (h[at + 1] - p) * v + (s - h[at + 1]) * u) + relief.up[k];
    }
  }
  const fine = { ...tile, heights, step: TILE_SIZE / (N - 1), uneven: relief.cells };
  layDown(fine, relief.cells);
  return fine;
}

/** An embankment this far off the finer ground stays (m); less where it meets a bridge or a main street */
const OFF = 0.8;
const OFF_JOINT = 0.15;
/** One that the ground covers comes up onto it, from no deeper than this (m) */
const UNDER = 5;

/**
 * Paths and small streets on banks got embankments because the coarse ground falls short of the real one there. Where
 * the finer ground comes up to them they lie on it like any other.
 */
function layDown(tile: CityTile, cells: Uint8Array): void {
  const half = TILE_SIZE / 2;
  const cell = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((v + half) / HEIGHT_STEP)));
  // On the triangles that are drawn, as `terrainAt`
  const ground = (x: number, z: number) => {
    const [u, v] = [x, z].map((q) => Math.max(0, Math.min(N - 1.001, (q + half) / STEP)));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fu, fv] = [u - i, v - j];
    const at = i * N + j;
    const [p, r] = [tile.heights[at], tile.heights[at + N + 1]];
    const q = tile.heights[fu > fv ? at + N : at + 1];
    return fu > fv ? p + (q - p) * fu + (r - q) * fv : p + (q - p) * fv + (r - q) * fu;
  };
  const stays = (d: TileDeck) => (d.flags & L_BRIDGE) !== 0 || d.kind >= LINE.tertiary || d.kind === LINE.rail || d.kind === LINE.tram;
  const spot = (x: number, z: number) => `${Math.round(x * 2)}_${Math.round(z * 2)}`;
  const joints = new Set(tile.decks.filter(stays).flatMap((d) => d.y.map((_, i) => spot(d.pts[i * 2], d.pts[i * 2 + 1]))));
  const decks: TileDeck[] = [];
  const lines: TileLine[] = [];
  for (const d of tile.decks) {
    if (stays(d)) { decks.push(d); continue; }
    const under = d.y.map((_, i) => {
      const [x, z] = [d.pts[i * 2], d.pts[i * 2 + 1]];
      return Math.max(Math.abs(x), Math.abs(z)) <= half && cells[cell(x) * CELLS + cell(z)] === 1 ? ground(x, z) : NaN;
    });
    const low = d.y.map((y, i) => y - under[i] > -UNDER && y - under[i] < (joints.has(spot(d.pts[i * 2], d.pts[i * 2 + 1])) ? OFF_JOINT : OFF));
    d.y = d.y.map((y, i) => (low[i] ? Math.max(y, under[i] + 0.02) : y));
    if (!low.some((v, i) => v && low[i + 1])) { decks.push(d); continue; }
    for (let from = 0; from < d.y.length - 1;) {
      const down = low[from] && low[from + 1];
      let to = from + 1;
      while (to < d.y.length - 1 && (low[to] && low[to + 1]) === down) to++;
      const pts = d.pts.slice(from * 2, to * 2 + 2);
      const { y, ...rest } = d;
      // Streets whose lanes change have a width at every point
      const cut = <T>(v: T[] | undefined) => (v && v.length === y.length ? v.slice(from, to + 1) : undefined);
      const line = { ...rest, widths: cut(d.widths), bounds: cut(d.bounds) };
      if (down) lines.push({ ...line, pts });
      // What is left of it runs out onto the ground at its new ends
      else decks.push({ ...line, pts, y: y.slice(from, to + 1).map((v, i) => ((i === 0 && from > 0) || (i === to - from && to < y.length - 1) ? ground(pts[i * 2], pts[i * 2 + 1]) + 0.02 : v)) });
      from = to;
    }
  }
  if (!lines.length) return;
  tile.decks = decks;
  tile.lines = [...tile.lines, ...lines].sort((a, b) => a.kind - b.kind);
}
