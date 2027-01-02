import { Earcut } from 'three/src/extras/Earcut.js';
import {
  AREA, B_GABLE, B_HIDDEN, B_PYRAMID, B_RAISED, B_SHELL, BUILDING, BUMP, HEIGHT_N, L_BRIDGE, L_CROSSING, L_KERB, LINE, PAVE, TILE_SIZE,
  type CityTile, type Ring, type Span, type TileBuilding, type TileDeck, type TileLine,
} from './tileFormat';
import { DITCH_BOTTOM, DITCH_CELLS, DITCH_HALF, DITCH_SIZE, ditchAt } from './ditches';
import { parkCars } from './parking.ts';
import { drawCatenary } from './catenary';
import { isInMountains } from './bounds.ts';
import { gardenTrees } from './gardens';
import type { Greenery } from './greenery';
import { TREE } from './plants/kinds';
import { coverOf, layFields, plantTrees } from './plants/planting';
import { paintMarkings } from './markings';
import type { TrailGround } from '../offroad/trailGround';
import { TRAIL_HALF } from '../offroad/trails';
import { cropRing, type Tunnel, tunnelsOf } from './passages';
import { drawDormers, drawRoofThings, resetRoofs } from './roofs';
import { KERB_BACK, KERB_SIZE, kerbLift, raisePavements } from './kerbs';
import { walksOf } from './walks';
import { isUnderpassRamp, UNDER_CLEAR, underpassesOf, type UnderPiece } from './underpass';

/**
 * City tile -> vertex arrays, 1 m surface raster and collision walls. Pure functions, run in the tile worker.
 *
 * Vertices are integers in steps of 2 cm from the tile centre (the meshes are scaled by MESH_STEP), so a tile
 * 20 km from the hall is as exact as one next to it: three.js combines tile and camera position in doubles.
 *
 * Ground, streets and lawns are cut along the triangles of the 20 m terrain grid, so they lie exactly on it and
 * on what the wheels feel (`terrainAt`). Bridges and embankments are solids of their own on top.
 */
export const MESH_STEP = 0.02;
/** Texture coordinates are stored in 1/64 of a facade module */
export const UV_STEP = 1 / 64;
const MODULE_W = 3.2;
const MODULE_H = 3.1;
/** Layers of the facade textures (`facades.ts`): upper storeys, and what stands on the ground */
export const FLOOR = { tenement: 0, ornate: 1, back: 2, panel: 3, strip: 4, curtain: 5, public: 6, house: 7, hall: 8, church: 9 } as const;
export const GROUND = { shops: 0, tenement: 1, block: 2, lobby: 3, public: 4, house: 5, hall: 6, garage: 7, back: 8, workshop: 9 } as const;
export const FLOOR_LAYERS = Object.keys(FLOOR).length;
/** Alpha of the vertex colour names the facade: floor layer * 16 + ground layer, or this for none */
export const PLAIN = 255;
const facade = (floor: number, ground: number) => floor * 16 + ground;
/** Clear height of archways */
const ARCH = 4;

/** Raster values: the low four bits = Surface enum of surfaces.ts, or water; the top bits mark buildings and decks above */
export const R_SURFACE = 15;
export const R_GRASS = 5;
export const R_WATER = 15;
/** Water that cars can wade through, near the bank; and streams, which one also crosses on foot */
export const R_FORD = 14;
export const R_STREAM = 6;
export const [R_DIRT, R_MUD, R_SAND] = [11, 12, 13];
export const R_BUILDING = 0x80;
export const R_DECK = 0x40;
/** A speed bump is about here */
export const R_BUMP = 0x20;
/** A raised pavement is near: ask `kerbLift` */
export const R_KERB = 0x10;
const [R_CONCRETE, R_ASPHALT, R_PAVING, R_GRAVEL, R_SETTS, R_GRAVEL_ROAD, R_CYCLE_PATH, R_SIDEWALK] = [1, 2, 3, 4, 7, 8, 9, 10];
/** Streets and pavements: houses turn their front to them */
const STREETS = new Set([R_ASPHALT, R_PAVING, R_SETTS, R_CYCLE_PATH, R_SIDEWALK]);

/** Layers of the pavement texture (paveTexture.ts). A vertex carries PLAIN - layer as its alpha; facades stay below */
export const LAYER = { none: 0, pavers: 1, setts: 2, gravel: 3, grain: 4, asphalt: 5, worn: 6, slabs: 7, grass: 8, earth: 9, walk: 10, kerb: 11, tiles: 12, felt: 13, track: 14, water: 15, fresh: 16 } as const;
export const PAVE_LAYERS = 17;

export interface MeshArrays {
  pos: Int16Array; // x, y, z, 0
  norm: Int8Array;
  color: Uint8Array;
  uv: Int16Array;
  index: Uint16Array | Uint32Array;
  /** Bounding sphere in mesh units: x, y, z, r */
  sphere: [number, number, number, number];
}

export interface TileResult {
  base: MeshArrays;
  overlay: MeshArrays | null;
  buildings: MeshArrays | null;
  /** TREE_SIZE numbers per tree, and what covers the ground (plants/kinds.ts) */
  trees: Float32Array;
  cover: Uint8Array;
  raster: Uint8Array;
  /** ax, az, bx, bz per wall (m from the tile centre) */
  walls: Float32Array;
  /** Lowest and highest point per wall (m) */
  wallY: Float32Array;
  /** CSR grid over the walls: WALL_CELLS² cells */
  wallStart: Uint32Array;
  wallItems: Uint16Array;
  /** DECK_SIZE numbers per stretch of bridge or embankment: ax, az, bx, bz, ya, yb, half width, surface, slope to the left at both ends */
  decks: Float32Array;
  deckStart: Uint32Array;
  deckItems: Uint16Array;
  /** BUMP_SIZE numbers per speed bump: x, z, direction of the street dx, dz, half width, length, kind, height of the street there */
  bumps: Float32Array;
  /** Raised pavements, KERB_SIZE numbers per piece (kerbs.ts), and a KERB_CELLS grid of lists of them */
  kerbs: Float32Array;
  kerbStart: Uint32Array;
  kerbItems: Uint16Array;
  /** Ditches beside the roads, DITCH_SIZE numbers per piece (ditches.ts), and a DITCH_CELLS grid of lists of them. Not in `heights` */
  ditches: Float32Array;
  ditchStart: Uint32Array;
  ditchItems: Uint16Array;
  /** Terrain grid, see tileFormat.ts */
  heights: Float32Array;
  /** Height at which the meshes and trees are to be placed: in the mountains 16-bit vertices would not reach. The rest of the numbers here has it added already */
  lift: number;
  buildingCount: number;
  /** Where people walk, WALK_SIZE numbers per piece (walks.ts) */
  walks: Float32Array;
  /** Cars on the car parks, PARKED_SIZE numbers each (parking.ts) */
  parked: Float32Array;
}

export const DECK_SIZE = 10;
export const BUMP_SIZE = 8;
export const WALL_CELLS = 20;
export const WALL_CELL = TILE_SIZE / WALL_CELLS;
/** Cells along a tile's side to find raised pavements by */
export const KERB_CELLS = 50;
const HALF = TILE_SIZE / 2;

/** Nodes along a side of a terrain grid: HEIGHT_N in the city, more in the mountains */
const gridSize = (h: Float32Array): number => (h.length === HEIGHT_N * HEIGHT_N ? HEIGHT_N : Math.round(Math.sqrt(h.length)));

/** Height of the terrain grid at a point (m from the tile centre); outside the tile: of its edge */
export function terrainAt(h: Float32Array, x: number, z: number): number {
  const n = gridSize(h);
  const step = TILE_SIZE / (n - 1);
  const u = Math.max(0, Math.min(n - 1, (x + HALF) / step));
  const v = Math.max(0, Math.min(n - 1, (z + HALF) / step));
  const i = Math.min(n - 2, Math.floor(u));
  const j = Math.min(n - 2, Math.floor(v));
  const fu = u - i;
  const fv = v - j;
  const at = i * n + j;
  const p = h[at];
  const s = h[at + n + 1];
  if (fu > fv) { const q = h[at + n]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1];
  return p + (r - p) * fv + (s - r) * fu;
}

/** Cell of a grid of n x n that a coordinate (m from the tile centre) lies in */
const cellAt = (v: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(((v + HALF) * n) / TILE_SIZE)));

/** Slope of one of the two triangles of a cell of the terrain grid (m per m); `first`: the one `terrainAt` takes for fu > fv */
function steepness(h: Float32Array, i: number, j: number, first: boolean): number {
  const n = gridSize(h);
  const at = i * n + j;
  const q = h[first ? at + n : at + 1];
  return (Math.hypot(q - h[at], h[at + n + 1] - q) * (n - 1)) / TILE_SIZE;
}

export type RGB = readonly [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
/** Colour from the map, toned down: mappers pick pure hues, real plaster is paler */
const rgb565 = (v: number): RGB => {
  const c = [((v >> 11) & 31) * 8.2, ((v >> 5) & 63) * 4.05, (v & 31) * 8.2];
  const grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  const level = Math.max(95, Math.min(215, grey));
  return [0, 1, 2].map((i) => Math.max(0, Math.min(235, level + (c[i] - grey) * 0.5))) as unknown as RGB;
};

/** Colour from the aerial photo, as it is */
const photo565 = (v: number): RGB => [((v >> 11) & 31) * 8.226, ((v >> 5) & 63) * 4.048, (v & 31) * 8.226];

/** sRGB colours, matched by eye to aerial photos of Wrocław */
const MEADOW = '6f7a4e';
const AREA_COLOR: Record<number, RGB> = {
  [AREA.residential]: hex('7d8263'), [AREA.built]: hex('8f8d86'), [AREA.farmland]: hex('8b8558'), [AREA.wetland]: hex('5f6d48'),
  [AREA.park]: hex('62753f'), [AREA.grass]: hex('6b7d45'), [AREA.scrub]: hex('55683a'), [AREA.wood]: hex('6a6246'), // litter: from the air one sees the trees instead
  [AREA.sand]: hex('b0a27f'), [AREA.pitch]: hex('5f8a4a'), [AREA.parking]: hex('77787a'), [AREA.plaza]: hex('a39d92'),
  [AREA.water]: hex('3f5a5e'), [AREA.bridge]: hex('96938c'),
};
const AREA_RASTER: Record<number, number> = {
  [AREA.built]: R_CONCRETE, [AREA.sand]: R_GRAVEL, [AREA.parking]: R_ASPHALT, [AREA.plaza]: R_PAVING,
  [AREA.water]: R_WATER, [AREA.bridge]: R_CONCRETE,
};
const PAVE_RASTER: Record<number, number> = {
  [PAVE.asphalt]: R_ASPHALT, [PAVE.concrete]: R_CONCRETE, [PAVE.setts]: R_SETTS, [PAVE.gravel]: R_GRAVEL_ROAD, [PAVE.pavers]: R_PAVING,
};
const PAVE_COLOR: Record<number, RGB> = {
  [PAVE.asphalt]: hex('7a7875'), [PAVE.concrete]: hex('8e8c87'), [PAVE.setts]: hex('7f7a75'), [PAVE.gravel]: hex('968b78'), [PAVE.pavers]: hex('918f8b'),
};
const PAVE_LAYER: Record<number, number> = { [PAVE.setts]: LAYER.setts, [PAVE.gravel]: LAYER.gravel, [PAVE.pavers]: LAYER.pavers, [PAVE.asphalt]: LAYER.worn, [PAVE.concrete]: LAYER.grain };
const AREA_LAYER: Record<number, number> = {
  [AREA.residential]: LAYER.grass, [AREA.built]: LAYER.grain, [AREA.farmland]: LAYER.earth, [AREA.wetland]: LAYER.earth, [AREA.park]: LAYER.grass, [AREA.grass]: LAYER.grass,
  [AREA.scrub]: LAYER.grass, [AREA.wood]: LAYER.earth, [AREA.sand]: LAYER.gravel, [AREA.pitch]: LAYER.grass, [AREA.parking]: LAYER.worn, [AREA.plaza]: LAYER.slabs, [AREA.bridge]: LAYER.grain,
  [AREA.water]: LAYER.water,
};
const MAIN_ROAD = hex('6c6c6b');
const FRESH_ROAD = hex('56575a');
const FRESH_LOT = hex('646568');
const KERB = hex('b5b1a8');
const FOOTWAY = hex('9d9890');
const CYCLEWAY = hex('8e5147');
const BALLAST = hex('7a7067');
const RAIL = hex('4a4544');
const PAINT = hex('d8d8d4');
const FLASHING = hex('8a8d8f');
const IRON = hex('4b4947');
const IRON_RIM = hex('5f5d5a');
const BUMP_YELLOW = hex('e0b020');
const BUMP_BLACK = hex('2c2b2a');
const BUMP_RED = hex('a8382c');
const BUMP_PAVED = hex('96695c');
/** Steeper than this beside water it is a quay (m per m) */
const QUAY = 0.7;
const QUAY_STONE = hex('8c8579');
const TRAIL_EARTH = hex('7d6546');
const TRAIL_MUD = hex('4a3a28');

const WALLS: Record<number, RGB[]> = {
  [BUILDING.block]: ['ece4d2', 'ecd59a', 'e6bd9f', 'c3d3b6', 'b9cbd8', 'e9e7e2', 'dfa88c', 'd9d3c6', 'f0dfb4'].map(hex),
  [BUILDING.tenement]: ['d9c7a0', 'c9ab84', 'd8b9a0', 'c4b8a4', 'b98f74', 'dfd3b6', 'a9b3a2'].map(hex),
  [BUILDING.house]: ['f1ede4', 'f0dfae', 'e8c6a2', 'd3dbc2', 'e2d6bd', 'dfae8d', 'd9d2c6', 'efe3cc'].map(hex),
  [BUILDING.industrial]: ['c3c8cc', 'b4bac0', 'd0cfc8', 'a8b0b4'].map(hex),
  [BUILDING.garage]: ['bdb6aa', 'a5875f', 'c9c3b6', '8f7657', 'a89f92', 'b98f6c', '8c9a83'].map(hex),
  [BUILDING.public]: ['d8cdb8', 'c98f6e', 'dcd6c8', 'c7bda9'].map(hex),
  [BUILDING.office]: ['8ea3ad', 'a9b5ba', 'c4c6c4', '7f939e'].map(hex),
  [BUILDING.church]: ['a3634a', 'b0775a', 'd6c8ac'].map(hex),
  [BUILDING.plain]: ['c9bfae'].map(hex),
  [BUILDING.workshop]: ['d6cfbf', 'c4bfb4', 'ddd8cc', 'b9b3a6', 'cdbf9f', 'b7bcb6', 'c9ad94'].map(hex),
};
const ROOFS: Record<number, RGB[]> = {
  [BUILDING.block]: ['8b8a87', '7b7b7a', '9a9893', '6d6e70'].map(hex),
  [BUILDING.tenement]: ['9c5a43', '8a4f3d', 'a8664c', '6e6964', '7a5a4c'].map(hex),
  [BUILDING.house]: ['9a553f', '8a4a38', '6b6865', '7a4b3d', 'a5674e'].map(hex),
  [BUILDING.industrial]: ['8f9499', 'a3a6a8', '7d8286', '9b9a94'].map(hex),
  [BUILDING.garage]: ['77736d', '8a857c', '6a6763'].map(hex),
  [BUILDING.public]: ['8b8a87', '96543f', '7b7b7a'].map(hex),
  [BUILDING.office]: ['84888b', '9a9c9d', '6f7478'].map(hex),
  [BUILDING.church]: ['8e5040', '6f9a8a', '7a4637'].map(hex),
  [BUILDING.plain]: ['8b8a87'].map(hex),
};
/** The colours above are sRGB, vertex colours are linear */
const LINEAR = Uint8Array.from({ length: 256 }, (_, i) => Math.round(255 * (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4)));

interface Ditches { list: Float32Array; start: Uint32Array; items: Uint16Array }

/** Growing vertex buffer */
export class Builder {
  private cap = 4096;
  pos = new Int16Array(this.cap * 4);
  norm = new Int8Array(this.cap * 4);
  color = new Uint8Array(this.cap * 4);
  uv = new Int16Array(this.cap * 2);
  index: number[] = [];
  n = 0;
  /** Facade or pavement of the vertices to come */
  style = PLAIN;

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, shade: number, u = 0, v = 0): number {
    if (this.n === this.cap) {
      this.cap *= 2;
      const grow = <T extends Int16Array | Int8Array | Uint8Array>(a: T, b: T): T => { b.set(a as never); return b; };
      this.pos = grow(this.pos, new Int16Array(this.cap * 4));
      this.norm = grow(this.norm, new Int8Array(this.cap * 4));
      this.color = grow(this.color, new Uint8Array(this.cap * 4));
      this.uv = grow(this.uv, new Int16Array(this.cap * 2));
    }
    const i = this.n * 4;
    this.pos[i] = Math.round(x / MESH_STEP);
    this.pos[i + 1] = Math.round(y / MESH_STEP);
    this.pos[i + 2] = Math.round(z / MESH_STEP);
    this.norm[i] = nx * 127;
    this.norm[i + 1] = ny * 127;
    this.norm[i + 2] = nz * 127;
    this.color[i] = LINEAR[Math.min(255, Math.round(c[0] * shade))];
    this.color[i + 1] = LINEAR[Math.min(255, Math.round(c[1] * shade))];
    this.color[i + 2] = LINEAR[Math.min(255, Math.round(c[2] * shade))];
    this.color[i + 3] = this.style;
    this.uv[this.n * 2] = u / UV_STEP;
    this.uv[this.n * 2 + 1] = v / UV_STEP;
    return this.n++;
  }

  // --- surfaces lying on the terrain
  heights: Float32Array = new Float32Array(HEIGHT_N * HEIGHT_N);
  /** The slope for the light is measured this far to either side (m); in `uneven` cells over one step, so that small bumps show */
  reach = 10;
  private seen = new Int32Array(8192).fill(-1);
  private from = 0;
  private a = new Float64Array(32);
  private b = new Float64Array(32);
  private c = new Float64Array(32);
  private d = new Float64Array(32);
  private e = new Float64Array(64);

  /**
   * Street the next ground vertices belong to: a point on its axis, its direction and half width. The uv then holds the
   * distance from the axis and that half width (for wheel tracks and kerbs), or the distance along if half is negative
   */
  axis: readonly [x: number, z: number, dx: number, dz: number, half: number] | null = null;

  /** What lies on the terrain here is this much higher (m) */
  raise: ((x: number, z: number) => number) | null = null;

  /** The ground is sunk along these */
  ditches: Ditches | null = null;

  /** Nothing is laid on the ground in here: four corners each, inside to the left of every side */
  holes: number[][] = [];

  /** Starts a new surface: its pieces share vertices */
  surface(): void { this.from = this.n; }

  /** Vertex on the terrain, shared within the surface */
  private ground(x: number, z: number, c: RGB): number {
    const px = Math.round(x / MESH_STEP);
    const pz = Math.round(z / MESH_STEP);
    const slot = (Math.imul(px, 73856093) ^ Math.imul(pz, 19349663)) & 8191;
    const old = this.seen[slot];
    if (old >= this.from && old < this.n && this.pos[old * 4] === px && this.pos[old * 4 + 2] === pz && this.color[old * 4 + 3] === this.style) return old;
    const h = this.heights;
    const r = this.uneven?.[cellAt(x, HEIGHT_N - 1) * (HEIGHT_N - 1) + cellAt(z, HEIGHT_N - 1)] ? TILE_SIZE / (gridSize(h) - 1) : this.reach;
    const gx = (terrainAt(h, x + r, z) - terrainAt(h, x - r, z)) / (2 * r);
    const gz = (terrainAt(h, x, z + r) - terrainAt(h, x, z - r)) / (2 * r);
    const l = Math.hypot(gx, 1, gz);
    let [u, v] = [0, 0];
    if (this.axis) {
      const [ax, az, dx, dz, half] = this.axis;
      u = (z - az) * dx - (x - ax) * dz;
      v = half < 0 ? (x - ax) * dx + (z - az) * dz : half;
    }
    return (this.seen[slot] = this.vert(x, terrainAt(h, x, z) + (this.raise ? this.raise(x, z) : 0), z, -gx / l, 1 / l, -gz / l, c, 1, u, v));
  }

  /** Triangle laid on the terrain: cut along the grid, and to the tile */
  drape(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, color: RGB): void {
    const turn = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(turn) < 1e-5) return;
    if (turn > 0) [bx, bz, cx, cz] = [cx, cz, bx, bz];
    const { a } = this;
    a[0] = ax; a[1] = az; a[2] = bx; a[3] = bz; a[4] = cx; a[5] = cz;
    this.cut(3, Math.min(ax, bx, cx), Math.max(ax, bx, cx), color);
  }

  /** The same for a convex polygon of n points, whichever way round */
  drapePolygon(p: ArrayLike<number>, n: number, color: RGB): void {
    let area = 0;
    let [x0, x1] = [Infinity, -Infinity];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      area += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
      x0 = Math.min(x0, p[i * 2]);
      x1 = Math.max(x1, p[i * 2]);
    }
    if (Math.abs(area) < 1e-3) return;
    for (let i = 0; i < n; i++) { const k = area > 0 ? n - 1 - i : i; this.a[i * 2] = p[k * 2]; this.a[i * 2 + 1] = p[k * 2 + 1]; }
    this.cut(n, x0, x1, color);
  }

  /** Cells of the usual grid where the heights are finer than that; elsewhere such a grid lies flat in the usual triangles */
  uneven: Uint8Array | null = null;

  /** Is there water within a few metres? Steep ground beside it is a wall of stone, in what is laid while this is set */
  quay: ((x: number, z: number) => boolean) | null = null;

  private cut(count: number, x0: number, x1: number, color: RGB, cells = this.uneven ? HEIGHT_N - 1 : gridSize(this.heights) - 1): void {
    const last = cells - 1;
    const S = TILE_SIZE / cells;
    const split = this.uneven && cells === HEIGHT_N - 1 ? this.uneven : null;
    const i0 = Math.max(0, Math.floor((x0 + HALF) / S));
    const i1 = Math.min(last, Math.floor((x1 + HALF - 1e-6) / S));
    for (let i = i0; i <= i1; i++) {
      const x0 = i * S - HALF;
      let n = clip(this.a, count, 1, 0, -x0, this.b);
      n = clip(this.b, n, -1, 0, x0 + S, this.c);
      if (n < 3) continue;
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = 0; k < n; k++) { lo = Math.min(lo, this.c[k * 2 + 1]); hi = Math.max(hi, this.c[k * 2 + 1]); }
      const j1 = Math.min(last, Math.floor((hi + HALF - 1e-6) / S));
      for (let j = Math.max(0, Math.floor((lo + HALF) / S)); j <= j1; j++) {
        const z0 = j * S - HALF;
        let m = clip(this.c, n, 0, 1, -z0, this.b);
        m = clip(this.b, m, 0, -1, z0 + S, this.d);
        if (m < 3) continue;
        if (split?.[i * cells + j]) {
          const { a, c, d } = this;
          [this.a, this.c, this.d] = [d, new Float64Array(32), new Float64Array(32)];
          this.cut(m, x0, x0 + S, color, gridSize(this.heights) - 1);
          [this.a, this.c, this.d] = [a, c, d];
          continue;
        }
        const g = cells % DITCH_CELLS === 0 ? this.ditches : null;
        const cell = Math.floor((j * DITCH_CELLS) / cells) * DITCH_CELLS + Math.floor((i * DITCH_CELLS) / cells);
        const sunk = g !== null && g.start[cell + 1] > g.start[cell];
        for (const s of [1, -1]) {
          const k = clip(this.d, m, s, -s, s * (z0 - x0), this.b);
          const stone = k > 2 && this.quay !== null && cells > HEIGHT_N - 1 && steepness(this.heights, i, j, s > 0) > QUAY && this.quay(x0 + S / 2, z0 + S / 2);
          const style = this.style;
          if (stone) this.style = PLAIN - LAYER.setts;
          const c = stone ? QUAY_STONE : color;
          const left = this.holes.length ? this.pierce(k) : null;
          for (let q = 0; q < (left?.length ?? 1); q++) {
            if (left) this.b.set(left[q]);
            const n = left ? left[q].length / 2 : k;
            if (sunk) this.sink(n, g, cell, c); else this.fan(n, c);
          }
          this.style = style;
        }
      }
    }
  }

  private fan(n: number, color: RGB): void {
    if (n < 3) return;
    const p = this.b;
    const first = this.ground(p[0], p[1], color);
    let prev = this.ground(p[2], p[3], color);
    for (let k = 2; k < n; k++) {
      const next = this.ground(p[k * 2], p[k * 2 + 1], color);
      if (prev !== first && next !== prev && next !== first) this.index.push(first, prev, next);
      prev = next;
    }
  }

  /** The part of a convex polygon within the four-cornered `r`; adds what is left around it to `rest` */
  private carve(p: Float64Array, r: ArrayLike<number>, rest: Float64Array[]): Float64Array {
    let inside = p;
    for (let e = 0; e < 8 && inside.length; e += 2) {
      const f = (e + 2) % 8;
      const [ex, ez] = [r[f] - r[e], r[f + 1] - r[e + 1]];
      if (ex * ex + ez * ez < 1e-6) continue; // the pointed end of a ditch
      const c = ez * r[e] - ex * r[e + 1];
      const m = inside.length / 2;
      const out = this.e.slice(0, 2 * clip(inside, m, ez, -ex, -c, this.e));
      if (Math.abs(signedArea(out as unknown as Ring)) > 1e-3) rest.push(out);
      inside = this.e.slice(0, 2 * clip(inside, m, -ez, ex, c, this.e));
    }
    return inside;
  }

  /** What the holes leave of the polygon in `b`; null = all of it */
  private pierce(n: number): Float64Array[] | null {
    if (n < 3) return null;
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < n; k++) { x0 = Math.min(x0, this.b[k * 2]); x1 = Math.max(x1, this.b[k * 2]); z0 = Math.min(z0, this.b[k * 2 + 1]); z1 = Math.max(z1, this.b[k * 2 + 1]); }
    let left: Float64Array[] | null = null;
    for (const r of this.holes) {
      if (Math.min(r[0], r[2], r[4], r[6]) > x1 || Math.max(r[0], r[2], r[4], r[6]) < x0 || Math.min(r[1], r[3], r[5], r[7]) > z1 || Math.max(r[1], r[3], r[5], r[7]) < z0) continue;
      const rest: Float64Array[] = [];
      for (const p of left ?? [this.b.slice(0, n * 2)]) this.carve(p, r, rest);
      left = rest;
    }
    return left;
  }

  /** Like `fan` where a ditch passes: what lies in it is cut out along its folds and laid on its sides and bottom */
  private sink(n: number, g: Ditches, cell: number, color: RGB): void {
    if (n < 3) return;
    let level: Float64Array[] = [this.b.slice(0, n * 2)];
    const h = this.heights;
    for (let i = g.start[cell]; i < g.start[cell + 1]; i++) {
      const at = g.items[i] * DITCH_SIZE;
      const [ax, az, bx, bz, mx, mz, qx, qz, sa, sb] = g.list.subarray(at, at + DITCH_SIZE);
      for (const [o0, o1] of [[-DITCH_HALF, -DITCH_BOTTOM], [-DITCH_BOTTOM, DITCH_BOTTOM], [DITCH_BOTTOM, DITCH_HALF]]) {
        const r = [ax + mx * o0 * sa, az + mz * o0 * sa, bx + qx * o0 * sb, bz + qz * o0 * sb, bx + qx * o1 * sb, bz + qz * o1 * sb, ax + mx * o1 * sa, az + mz * o1 * sa];
        const rest: Float64Array[] = [];
        for (const p of level) {
          const inside = this.carve(p, r, rest);
          if (inside.length < 6 || Math.abs(signedArea(inside as unknown as Ring)) < 1e-3) continue;
          const m = inside.length / 2;
          const y = Array.from({ length: m }, (_, k) => terrainAt(h, inside[k * 2], inside[k * 2 + 1]) - ditchAt(g.list, g.start, g.items, inside[k * 2], inside[k * 2 + 1]));
          let [nx, ny, nz] = [0, 0, 0];
          for (let k = 0, j = m - 1; k < m; j = k++) {
            const [x0, z0, x1, z1] = [inside[j * 2], inside[j * 2 + 1], inside[k * 2], inside[k * 2 + 1]];
            nx += (y[j] - y[k]) * (z0 + z1);
            ny += (z0 - z1) * (x0 + x1);
            nz += (x0 - x1) * (y[j] + y[k]);
          }
          const l = Math.hypot(nx, ny, nz) || 1;
          // Damp and less open to the sky than the lawn around it
          const shade = o0 === -DITCH_BOTTOM ? 0.58 : 0.78;
          const first = this.n;
          for (let k = 0; k < m; k++) this.vert(inside[k * 2], y[k], inside[k * 2 + 1], nx / l, ny / l, nz / l, color, shade);
          for (let k = 2; k < m; k++) this.index.push(first, first + k - 1, first + k);
        }
        level = rest;
      }
    }
    for (const p of level) { this.b.set(p); this.fan(p.length / 2, color); }
  }

  /** Hem hanging from the edges of the tile: a neighbour with another grid step leaves slits a few millimetres wide */
  skirt(c: RGB): void {
    const n = gridSize(this.heights);
    for (const s of [-HALF, HALF]) {
      for (const alongX of [true, false]) {
        let last = -1;
        for (let i = 0; i < n; i++) {
          const v = (i * TILE_SIZE) / (n - 1) - HALF;
          const [x, z] = alongX ? [v, s] : [s, v];
          const y = terrainAt(this.heights, x, z);
          const top = this.vert(x, y, z, 0, 1, 0, c, 1);
          const low = this.vert(x, y - 0.6, z, 0, 1, 0, c, 1);
          if (last >= 0) { this.quad(last, last + 1, low, top); this.quad(last, top, low, last + 1); }
          last = top;
        }
      }
    }
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  build(): MeshArrays | null {
    if (!this.index.length) return null;
    const pos = this.pos.slice(0, this.n * 4);
    let [x0, y0, z0, x1, y1, z1] = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = 0; i < pos.length; i += 4) {
      x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]);
      y0 = Math.min(y0, pos[i + 1]); y1 = Math.max(y1, pos[i + 1]);
      z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]);
    }
    return {
      pos,
      norm: this.norm.slice(0, this.n * 4),
      color: this.color.slice(0, this.n * 4),
      uv: this.uv.slice(0, this.n * 2),
      index: this.n > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index),
      sphere: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2],
    };
  }
}

/** Part of a convex polygon with a x + b z + c >= 0 */
function clip(src: ArrayLike<number>, n: number, a: number, b: number, c: number, out: Float64Array): number {
  let m = 0;
  if (n < 3) return 0;
  let px = src[n * 2 - 2];
  let pz = src[n * 2 - 1];
  let pd = a * px + b * pz + c;
  for (let i = 0; i < n; i++) {
    const x = src[i * 2];
    const z = src[i * 2 + 1];
    const d = a * x + b * z + c;
    if (d >= 0 !== pd >= 0) { const t = pd / (pd - d); out[m * 2] = px + (x - px) * t; out[m * 2 + 1] = pz + (z - pz) * t; m++; }
    if (d >= 0) { out[m * 2] = x; out[m * 2 + 1] = z; m++; }
    px = x; pz = z; pd = d;
  }
  return m;
}

function signedArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

function inRing(x: number, z: number, r: Ring): boolean {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
}

/** Polygon with holes, facing up: level at height y, or lying on the terrain (null). `along`: which way its texture runs */
function flat(b: Builder, rings: Ring[], y: number | null, c: RGB, along?: readonly [number, number], under = false): void {
  let pts = rings[0];
  let holes: number[] | undefined;
  if (rings.length > 1) {
    holes = [];
    pts = pts.slice();
    for (let i = 1; i < rings.length; i++) { holes.push(pts.length / 2); for (const v of rings[i]) pts.push(v); }
  }
  const tri = Earcut.triangulate(pts, holes as number[], 2);
  if (y === null) {
    b.surface();
    for (let i = 0; i < tri.length; i += 3) b.drape(pts[tri[i] * 2], pts[tri[i] * 2 + 1], pts[tri[i + 1] * 2], pts[tri[i + 1] * 2 + 1], pts[tri[i + 2] * 2], pts[tri[i + 2] * 2 + 1], c);
    return;
  }
  const at = b.n;
  for (let i = 0; i < pts.length; i += 2) {
    const [x, z] = [pts[i], pts[i + 1]];
    b.vert(x, y, z, 0, under ? -1 : 1, 0, c, under ? 0.6 : 1, along ? x * along[0] + z * along[1] : 0, along ? z * along[0] - x * along[1] : 0);
  }
  for (let i = 0; i < tri.length; i += 3) {
    const [p, q, r] = [tri[i], tri[i + 1], tri[i + 2]];
    const cross = (pts[q * 2] - pts[p * 2]) * (pts[r * 2 + 1] - pts[p * 2 + 1]) - (pts[q * 2 + 1] - pts[p * 2 + 1]) * (pts[r * 2] - pts[p * 2]);
    if (cross > 0 !== under) b.index.push(at + p, at + r, at + q); else b.index.push(at + p, at + q, at + r);
  }
}

/** Width of a street as `edges` takes it: per point where its lanes change. Lines cut by hand-made sites fall back to one */
const widthOf = (l: TileLine): number | number[] => (l.widths && l.widths.length * 2 === l.pts.length ? l.widths : l.width);
/** Half of the width over the piece that ends at point `i` */
const widened = (l: TileLine, by: number): number | number[] => { const w = widthOf(l); return typeof w === 'number' ? w + by : w.map((v) => v + by); };
const halfOf = (l: TileLine, i: number): number => { const w = widthOf(l); return typeof w === 'number' ? w / 2 : Math.max(w[i - 1], w[i]) / 2; };
/** Both edges of a strip along a line, with mitred joints: ax, az, bx, bz, dx, dz per point */
function edges(p: Ring, widths: number | number[], offsets: number | number[]): number[] {
  const n = p.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = p[i * 2];
    const z = p[i * 2 + 1];
    let [ix, iz, ox, oz] = [0, 0, 0, 0];
    if (i > 0) { ix = x - p[i * 2 - 2]; iz = z - p[i * 2 - 1]; const l = Math.hypot(ix, iz) || 1; ix /= l; iz /= l; }
    if (i < n - 1) { ox = p[i * 2 + 2] - x; oz = p[i * 2 + 3] - z; const l = Math.hypot(ox, oz) || 1; ox /= l; oz /= l; }
    if (i === 0) { ix = ox; iz = oz; }
    if (i === n - 1) { ox = ix; oz = iz; }
    let dx = ix + ox;
    let dz = iz + oz;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = ix; dz = iz; } else { dx /= l; dz /= l; }
    const k = 1 / Math.max(0.5, dx * ix + dz * iz);
    const half = (typeof widths === 'number' ? widths : widths[i]) / 2;
    const offset = typeof offsets === 'number' ? offsets : offsets[i];
    out.push(x - dz * (offset - half) * k, z + dx * (offset - half) * k, x - dz * (offset + half) * k, z + dx * (offset + half) * k, dx, dz);
  }
  return out;
}

/** Strip along a line, lying on the terrain, with rounded ends. `axis`: see Builder.axis, 0 = none */
function ribbon(b: Builder, p: Ring, width: number | number[], c: RGB, caps: boolean, offset: number | number[] = 0, axis = 0): void {
  const e = edges(p, width, offset);
  const last = e.length - 6;
  b.surface();
  for (let i = 0; i <= last; i += 6) {
    if (axis) {
      const k = Math.max(0, i / 3 - 2);
      const [dx, dz] = [p[k + 2] - p[k], p[k + 3] - p[k + 1]];
      const l = Math.hypot(dx, dz) || 1;
      b.axis = [p[k], p[k + 1], dx / l, dz / l, axis];
      if (axis < 0) b.surface(); // the distance along jumps from piece to piece
    }
    if (i > 0) {
      b.drape(e[i - 6], e[i - 5], e[i - 4], e[i - 3], e[i + 2], e[i + 3], c);
      b.drape(e[i - 6], e[i - 5], e[i + 2], e[i + 3], e[i], e[i + 1], c);
    }
    if (caps && (i === 0 || i === last)) {
      const [dx, dz] = i === 0 ? [-e[4], -e[5]] : [e[i + 4], e[i + 5]]; // half octagon beyond the end closes the notches at junctions
      const [x, z] = [p[i / 3], p[i / 3 + 1]];
      const half = (typeof width === 'number' ? width : width[i / 6]) / 2;
      const r = half * 0.71;
      const q = [e[i], e[i + 1], x + dx * r, z + dz * r, x + dx * half, z + dz * half, x + dx * r, z + dz * r, e[i + 2], e[i + 3]];
      const [sx, sz] = [((e[i] - x) / half) * r, ((e[i + 1] - z) / half) * r];
      q[2] += sx; q[3] += sz; q[6] -= sx; q[7] -= sz;
      for (let k = 2; k < 8; k += 2) b.drape(q[0], q[1], q[k], q[k + 1], q[k + 2], q[k + 3], c);
    }
  }
  b.axis = null;
}

// --- raster -----------------------------------------------------------------
const N = TILE_SIZE;

function fillPolygon(out: Uint8Array | Int16Array, rings: Ring[], value: number, or = false): void {
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 1; i < rings[0].length; i += 2) { z0 = Math.min(z0, rings[0][i]); z1 = Math.max(z1, rings[0][i]); }
  const from = Math.max(0, Math.floor(z0 + HALF));
  const to = Math.min(N - 1, Math.floor(z1 + HALF));
  const cuts: number[] = [];
  for (let iz = from; iz <= to; iz++) {
    const z = iz + 0.5 - HALF;
    cuts.length = 0;
    for (const r of rings) {
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        if (r[i + 1] > z !== r[j + 1] > z) cuts.push(((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const a = Math.max(0, Math.ceil(cuts[k] + HALF - 0.5));
      const b = Math.min(N - 1, Math.floor(cuts[k + 1] + HALF - 0.5));
      if (b < a) continue;
      if (or) for (let ix = a; ix <= b; ix++) out[iz * N + ix] |= value;
      else out.fill(value, iz * N + a, iz * N + b + 1);
    }
  }
}

function paintLine(out: Uint8Array, p: Ring, half: number, value: number, mode: 'set' | 'or' | 'clear' = 'set'): void {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1e-9;
    const ix0 = Math.max(0, Math.floor(Math.min(ax, bx) - half + HALF));
    const ix1 = Math.min(N - 1, Math.floor(Math.max(ax, bx) + half + HALF));
    const iz0 = Math.max(0, Math.floor(Math.min(az, bz) - half + HALF));
    const iz1 = Math.min(N - 1, Math.floor(Math.max(az, bz) + half + HALF));
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = iz + 0.5 - HALF - az;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = ix + 0.5 - HALF - ax;
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / l2));
        if ((x - t * dx) ** 2 + (z - t * dz) ** 2 > half * half) continue;
        if (mode === 'clear') out[iz * N + ix] &= ~value;
        else if (mode === 'or') out[iz * N + ix] |= value;
        else out[iz * N + ix] = value;
      }
    }
  }
}

/** Reach of the shallows from the bank, and of the mud from the water (m) */
/** A street as wide as it is in every place, and `more` to each side */
function paintStreet(out: Uint8Array, l: TileLine, more: number, value: number, mode: 'set' | 'or' | 'clear' = 'set'): void {
  if (typeof widthOf(l) === 'number') return paintLine(out, l.pts, Math.max(0.75, l.width / 2 + more), value, mode);
  for (let i = 1; i * 2 < l.pts.length; i++) paintLine(out, l.pts.slice(i * 2 - 2, i * 2 + 2), halfOf(l, i) + more, value, mode);
}

const FORD = 4;
const WET_BANK = 2;

/**
 * Last of all, once houses, trees and posts stand where they did: what is grass or gravel for all of them is field,
 * marsh, sand, a bank or a stream for the wheels. Keeps the flags of the raster
 */
function paintWild(raster: Uint8Array, areas: CityTile['areas'], topArea: Int16Array, lines: TileLine[]): void {
  const streams = new Uint8Array(N * N);
  for (const l of lines) if (l.kind === LINE.stream) paintLine(streams, l.pts, Math.max(0.75, l.width / 2), 1);
  const isWater = (i: number) => { const s = raster[i] & R_SURFACE; return s === R_WATER || s === R_FORD; };
  /** Is there water (or dry land) within `reach` along the axes? What lies in the next tile does not count */
  const near = (i: number, reach: number, water: boolean) => {
    const [x, z] = [i % N, Math.floor(i / N)];
    return (x >= reach && isWater(i - reach) === water) || (x < N - reach && isWater(i + reach) === water) ||
      (z >= reach && isWater(i - reach * N) === water) || (z < N - reach && isWater(i + reach * N) === water);
  };
  for (let i = 0; i < raster.length; i++) {
    const s = raster[i] & R_SURFACE;
    const kind = topArea[i] < 0 ? -1 : areas[topArea[i]].kind;
    let to = s;
    if (s === R_WATER) { if (near(i, FORD, false)) to = R_FORD; }
    else if (BARE.has(s)) { if (streams[i]) to = R_STREAM; } // a trail
    else if (s === R_GRASS) {
      if (streams[i]) to = R_STREAM;
      else if (kind === AREA.wetland || near(i, WET_BANK, true)) to = R_MUD;
      else if (kind === AREA.farmland) to = R_DIRT;
    } else if (s === R_GRAVEL && kind === AREA.sand) to = R_SAND;
    if (to !== s) raster[i] = (raster[i] & ~R_SURFACE) | to;
  }
}

const BARE = new Set([R_DIRT, R_MUD]);
/** Around a trail no tree stands this close (m) */
const TRAIL_ROOM = 1.5;

/** Treads the trails into the ground: 2 = the trail itself, 1 = the room beside it */
function layTrails(b: Builder, raster: Uint8Array, { lines, mud }: TrailGround): Uint8Array {
  const trodden = new Uint8Array(N * N);
  b.style = PLAIN - LAYER.earth;
  for (const p of lines) {
    ribbon(b, p, TRAIL_HALF * 2, TRAIL_EARTH, true);
    paintLine(trodden, p, TRAIL_HALF + TRAIL_ROOM, 1);
  }
  for (const p of lines) paintLine(trodden, p, TRAIL_HALF, 2);
  for (const p of mud) ribbon(b, p, TRAIL_HALF * 2 + 1.6, TRAIL_MUD, true);
  b.style = PLAIN;
  const wet = new Uint8Array(N * N);
  for (const p of mud) paintLine(wet, p, TRAIL_HALF + 0.8, 1);
  for (let i = 0; i < raster.length; i++) {
    if (wet[i]) trodden[i] = 2;
    if (trodden[i] === 2 && raster[i] !== R_WATER) raster[i] = wet[i] ? R_MUD : raster[i] === R_GRAVEL ? R_GRAVEL : R_DIRT;
  }
  return trodden;
}

// --- buildings --------------------------------------------------------------
/** Openings of archways in the wall a-b: [from, to] in metres along the wall, sorted */
function openings(tile: CityTile, ax: number, az: number, bx: number, bz: number, len: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const { half, pts } of tile.passages) {
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const [cx, cz, dx, dz] = [pts[i], pts[i + 1], pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]];
      const [ex, ez] = [bx - ax, bz - az];
      const det = ex * dz - ez * dx;
      if (Math.abs(det) < 1e-6) continue;
      const t = ((cx - ax) * dz - (cz - az) * dx) / det;
      const s = ((cx - ax) * ez - (cz - az) * ex) / det;
      const l = Math.hypot(dx, dz) || 1;
      const sin = Math.max(0.35, Math.abs(det) / (len * l));
      const w = half / sin;
      const over = half / l;
      if (s < -over || s > 1 + over || t * len < -w || t * len > len + w) continue;
      out.push([Math.max(0, t * len - w), Math.min(len, t * len + w)]);
    }
  }
  out.sort((p, q) => p[0] - q[0]);
  const merged: Array<[number, number]> = [];
  for (const o of out) {
    const last = merged[merged.length - 1];
    if (last && o[0] <= last[1] + 0.3) last[1] = Math.max(last[1], o[1]);
    else merged.push(o);
  }
  return merged;
}

/** What lies outside a wall: another building right behind it, a street or square within a few metres, or neither */
const enum Side { yard, street, party }
function sideOf(raster: Uint8Array, x: number, z: number, nx: number, nz: number): Side {
  for (const d of [1.3, 3, 5, 7.5, 10]) {
    const ix = Math.floor(x + nx * d + HALF);
    const iz = Math.floor(z + nz * d + HALF);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return Side.street;
    const v = raster[iz * N + ix];
    if (v & R_BUILDING) return d < 2 ? Side.party : Side.yard;
    if (STREETS.has(v & R_SURFACE)) return Side.street;
  }
  return Side.yard;
}

interface Look { floor: number; ground: number; backFloor: number; backGround: number; w: number; h: number }
/** Facade by type of building: towards the street, and towards the yard */
function lookOf(kind: number, variant: number): Look | null {
  const same = (floor: number, ground: number, w = MODULE_W, h = MODULE_H): Look => ({ floor, ground, backFloor: floor, backGround: ground, w, h });
  switch (kind) {
    case BUILDING.tenement: return { floor: variant % 5 < 3 ? FLOOR.tenement : FLOOR.ornate, ground: variant % 7 < 5 ? GROUND.shops : GROUND.tenement, backFloor: FLOOR.back, backGround: GROUND.back, w: 2.7, h: 3.3 };
    case BUILDING.block: return same(FLOOR.panel, GROUND.block, 3.2, 2.8);
    case BUILDING.house: return same(FLOOR.house, GROUND.house);
    case BUILDING.industrial: return same(FLOOR.hall, GROUND.hall, 5.5, 4.6);
    case BUILDING.garage: return { ...same(FLOOR.hall, GROUND.garage, 3, 3), backFloor: FLOOR.back, backGround: GROUND.back };
    case BUILDING.public: return same(FLOOR.public, GROUND.public, 3.2, 3.6);
    case BUILDING.office: return same(variant % 2 ? FLOOR.strip : FLOOR.curtain, GROUND.lobby, 3.2, 3.6);
    case BUILDING.church: return same(FLOOR.church, GROUND.back, 5, 9);
    case BUILDING.workshop: return same(FLOOR.hall, GROUND.workshop, 4.4, 1e3);
    default: return null;
  }
}

const isRed = (c: RGB) => c[0] > c[2] * 1.3 && c[0] > c[1] * 1.15;
const ringSize = (r: Ring) => { let l = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) l = Math.max(l, Math.hypot(r[i] - r[j], r[i + 1] - r[j + 1])); return l; };
const BALCONIES: RGB[] = ['d9d5cb', 'b9c4c6', 'd8c08c', 'c08a70', '9fb09a'].map(hex);
/** Balconies per tile: enough for an estate, a bound for the worst case */
const MAX_BALCONIES = 900;
let balconies = 0;

/**
 * Steep roof with a flat top on any outline: walls lean in by `run` over `rise`, but the ones shared with a
 * neighbour stay upright. False (and nothing drawn) where the outline is too narrow or winding for it.
 */
function steepRoof(b: Builder, ring: Ring, flip: boolean, party: boolean[], y: number, run: number, rise: number, roof: RGB, wall: RGB, cover: number): boolean {
  const n = ring.length / 2;
  const at = (i: number) => { const k = ((flip ? n - 1 - i : i) % n + n) % n; return [ring[k * 2], ring[k * 2 + 1]]; };
  const e = Array.from({ length: n }, (_, i) => {
    const [[ax, az], [bx, bz]] = [at(i), at(i + 1)];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // Wall i of the ring runs from its point i - 1 to i
    const wallIndex = (((flip ? n - 1 - i : i + 1) % n) + n) % n;
    return { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, off: party[wallIndex] ? 0 : run };
  });
  const top: Ring = [];
  for (let i = 0; i < n; i++) {
    const [p, q] = [e[(i + n - 1) % n], e[i]];
    const [px, pz, qx, qz] = [p.dz, -p.dx, q.dz, -q.dx]; // outward normals
    const det = px * qz - pz * qx;
    if (Math.abs(det) < 0.17) {
      if (px * qx + pz * qz < 0) return false;
      const o = Math.max(p.off, q.off);
      p.off = q.off = o;
      top.push(q.ax - qx * o, q.az - qz * o);
    } else top.push(q.ax + (-p.off * qz + q.off * pz) / det, q.az + (-px * q.off + qx * p.off) / det);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if ((top[j * 2] - top[i * 2]) * e[i].dx + (top[j * 2 + 1] - top[i * 2 + 1]) * e[i].dz < Math.min(0.1, e[i].len * 0.1)) return false;
  }
  if (Math.abs(signedArea(top)) < Math.abs(signedArea(ring)) * 0.12) return false;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const w = e[i];
    const [bx, bz] = at(i + 1);
    const l = Math.hypot(rise, w.off);
    const [nx, ny, nz] = [(w.dz * rise) / l, w.off / l, (-w.dx * rise) / l];
    const c = w.off ? roof : wall;
    // Rows of tiles run along the eaves
    const s = (k: number) => (top[k * 2] - w.ax) * w.dx + (top[k * 2 + 1] - w.az) * w.dz;
    b.style = w.off ? cover : PLAIN;
    const v = b.vert(bx, y, bz, nx, ny, nz, c, 1, w.len, 0);
    b.vert(w.ax, y, w.az, nx, ny, nz, c, 1, 0, 0);
    b.vert(top[i * 2], y + rise, top[i * 2 + 1], nx, ny, nz, c, 1, s(i), l);
    b.vert(top[j * 2], y + rise, top[j * 2 + 1], nx, ny, nz, c, 1, s(j), l);
    b.quad(v, v + 1, v + 2, v + 3);
  }
  b.style = PLAIN - LAYER.felt;
  flat(b, [top], y + rise, roof, [e[0].dx, e[0].dz]);
  b.style = PLAIN;
  return true;
}

/** Slopes to try on a building the map gives no roof shape for: run and rise (m), the first that fits is taken */
function slopesOf(kind: number, h: TileBuilding, roof: RGB, party: boolean[]): ReadonlyArray<readonly [number, number]> {
  const red = isRed(roof);
  if (kind === BUILDING.tenement) return red ? [[2.6, 3.4], [1.3, 1.9]] : [];
  if (kind === BUILDING.block) return red ? [[4.5, 2.6], [2.2, 1.4]] : [];
  // Light grey on the photo: a flat roof under roofing felt or gravel; dark grey: tiles
  if (kind === BUILDING.house) return red || !h.photo || Math.max(...roof) < 135 ? [[4.4, 3.1], [3, 2.2], [1.7, 1.3]] : [];
  // Sheds on allotments; garages in rows stay flat
  if (kind === BUILDING.garage && h.height < 4.5 && ringSize(h.rings[0]) < 9 && !party.includes(true)) return [[1.7, 0.9], [1, 0.6]];
  return [];
}

/** How high the ceiling of the ways through a building is: over the highest point of the street in them */
const archOf = (h: TileBuilding, tunnel: Tunnel | undefined, street: (x: number, z: number) => number): number => {
  if (!tunnel) return h.ground + ARCH;
  let top = -Infinity;
  for (let i = 0; i < tunnel.middle.length; i += 2) top = Math.max(top, street(tunnel.middle[i], tunnel.middle[i + 1]));
  return top + ARCH;
};

function drawBuilding(b: Builder, tile: CityTile, h: TileBuilding, raster: Uint8Array, tunnel: Tunnel | undefined, arch: number): void {
  let kind = h.kind;
  const photo = h.photo ? photo565(h.photo) : null;
  const whole = h.part?.of ?? h;
  const outline = whole.rings[0];
  // Long, thin and mapped in one piece, not under red tiles: a post-war block between the old houses
  if (kind === BUILDING.tenement && whole.height > 12 && outline.length <= 20 && !(photo && isRed(photo))) {
    const long = ringSize(outline);
    if (long > 34 && Math.abs(signedArea(outline)) / long < 15.5) kind = BUILDING.block;
  }
  const wallSet = WALLS[kind] ?? WALLS[BUILDING.plain];
  const roofSet = ROOFS[kind] ?? ROOFS[BUILDING.plain];
  const wall = h.wall ? rgb565(h.wall) : wallSet[h.variant % wallSet.length];
  const roof = photo ?? (h.roof ? rgb565(h.roof) : roofSet[(h.variant >> 2) % roofSet.length]);
  const look = h.flags & B_RAISED ? null : lookOf(kind, h.variant);
  const y0 = h.minHeight > 0 ? h.ground + h.minHeight : h.ground - h.drop;
  const y1 = h.ground + h.height;
  // Whole storeys; a part that starts higher up has no ground floor
  const foot = h.ground + h.minHeight;
  const storeys = look ? Math.max(1, Math.round((y1 - foot) / look.h)) : 1;
  const storey = (y1 - foot) / storeys;
  const v0 = h.minHeight > 2 ? 1 : 0;
  const party: boolean[] = [];
  /** Outer walls with nothing right behind them: ax, az, dx, dz, length, and whether a street is there */
  const eaves: Array<[number, number, number, number, number, boolean]> = [];
  const wallQuad = (ax: number, az: number, dx: number, dz: number, s0: number, s1: number, lo: number, hi: number, modules: number, len: number, shift: number) => {
    if (s1 - s0 < 0.02 || hi - lo < 0.02) return;
    const [nx, nz] = [dz, -dx];
    const u0 = shift + (s0 / len) * modules;
    const u1 = shift + (s1 / len) * modules;
    const v = (y: number) => (y - foot) / storey + v0;
    const i = b.vert(ax + dx * s1, lo, az + dz * s1, nx, 0, nz, wall, 0.92, u1, v(lo));
    b.vert(ax + dx * s0, lo, az + dz * s0, nx, 0, nz, wall, 0.92, u0, v(lo));
    b.vert(ax + dx * s0, hi, az + dz * s0, nx, 0, nz, wall, 1, u0, v(hi));
    b.vert(ax + dx * s1, hi, az + dz * s1, nx, 0, nz, wall, 1, u1, v(hi));
    b.quad(i, i + 1, i + 2, i + 3);
  };
  /** Box in front of a wall, from s0 to s1 along it: front, underside, and ends or top */
  const ledge = (ax: number, az: number, dx: number, dz: number, s0: number, s1: number, lo: number, hi: number, depth: number, c: RGB, ends: boolean) => {
    const [nx, nz] = [dz, -dx];
    const p = (s: number, o: number) => [ax + dx * s + nx * o, az + dz * s + nz * o];
    const [a, q, a2, q2] = [p(s0, 0), p(s1, 0), p(s0, depth), p(s1, depth)];
    const quad = (k: number[][], x: number, y: number, z: number, shade: number) => {
      const i = b.n;
      for (const t of k) b.vert(t[0], t[1], t[2], x, y, z, c, shade);
      b.quad(i, i + 1, i + 2, i + 3);
    };
    quad([[q2[0], lo, q2[1]], [a2[0], lo, a2[1]], [a2[0], hi, a2[1]], [q2[0], hi, q2[1]]], nx, 0, nz, 1);
    quad([[q[0], lo, q[1]], [a[0], lo, a[1]], [a2[0], lo, a2[1]], [q2[0], lo, q2[1]]], 0, -1, 0, 0.7);
    if (ends) {
      quad([[a2[0], lo, a2[1]], [a[0], lo, a[1]], [a[0], hi, a[1]], [a2[0], hi, a2[1]]], -dx, 0, -dz, 0.9);
      quad([[q[0], lo, q[1]], [q2[0], lo, q2[1]], [q2[0], hi, q2[1]], [q[0], hi, q[1]]], dx, 0, dz, 0.9);
    } else quad([[q2[0], hi, q2[1]], [a2[0], hi, a2[1]], [a[0], hi, a[1]], [q[0], hi, q[1]]], 0, 1, 0, 1);
  };
  h.rings.forEach((ring, k) => {
    // Outlines run so that the outside is on the right: outer rings one way, courtyards the other
    const flip = signedArea(ring) > 0 !== (k === 0);
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, az, bx, bz] = flip ? [ring[i], ring[i + 1], ring[j], ring[j + 1]] : [ring[j], ring[j + 1], ring[i], ring[i + 1]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const dx = (bx - ax) / len;
      const dz = (bz - az) / len;
      let side = look ? sideOf(raster, (ax + bx) / 2, (az + bz) / 2, dz, -dx) : Side.yard;
      // Parts of a building stand inside its outline, which says nothing about them
      if (h.flags & B_SHELL && side === Side.party) side = Side.street;
      if (k > 0 && side === Side.street) side = Side.yard;
      if (k === 0) party[i / 2] = side === Side.party;
      if (k === 0 && side !== Side.party) eaves.push([ax, az, dx, dz, len, side === Side.street]);
      const modules = Math.round(len / (look?.w ?? MODULE_W)) || (len > 1.8 ? 1 : 0);
      const front = side === Side.street;
      const [floor, ground] = look ? (front ? [look.floor, look.ground] : [look.backFloor, look.backGround]) : [-1, 0];
      b.style = side === Side.party || !modules || floor < 0 ? PLAIN : facade(floor, ground);
      const shift = ((h.variant + i * 7) % 60) * 4 + (kind === BUILDING.garage && !front ? i / 2 : 0); // which windows are lit, and what is in them
      const gaps = y0 < arch && (tunnel || !(h.flags & B_SHELL)) ? openings(tile, ax, az, bx, bz, len) : [];
      let s = 0;
      for (const [g0, g1] of gaps) {
        wallQuad(ax, az, dx, dz, s, g0, y0, y1, modules, len, shift);
        wallQuad(ax, az, dx, dz, g0, g1, Math.min(arch, y1 - 0.4), y1, modules, len, shift);
        s = g1;
      }
      wallQuad(ax, az, dx, dz, s, len, y0, y1, modules, len, shift);
      b.style = PLAIN;
      if (front && len > 3 && h.height > 8 && (kind === BUILDING.tenement || kind === BUILDING.public)) ledge(ax, az, dx, dz, 0, len, y1 - 0.4, y1 + 0.05, 0.35, wall, false);
      // Edge of the roof: along the eaves only under a gable, all around a flat one
      if (kind === BUILDING.workshop && k === 0 && side !== Side.party && len > 1 && !(h.flags & B_GABLE && len < ringSize(ring) * 0.8)) ledge(ax, az, dx, dz, 0, len, y1 - 0.16, y1 + 0.02, 0.3, roof, true);
      // Balconies on the sunny side (+x is south), where the texture has their doors
      if (kind === BUILDING.block && k === 0 && side !== Side.party && len > 14 && dz - dx * 0.6 > 0 && storeys > 2) {
        const m = len / modules;
        for (let q = 1; q < modules; q += 4) for (let f = 1; f < storeys && balconies < MAX_BALCONIES; f++, balconies++) {
          ledge(ax, az, dx, dz, (q + 0.06) * m, (q + 0.94) * m, foot + f * storey - 0.12, foot + f * storey + 0.95, 1.1, BALCONIES[h.variant % BALCONIES.length], true);
        }
      }
    }
  });
  if (tunnel && y0 < arch) {
    // Little light gets in: darker than the front
    const top = Math.min(arch, y1 - 0.4);
    for (const [ax, az, bx, bz] of tunnel.sides) {
      const len = Math.hypot(bx - ax, bz - az);
      const [nx, nz] = [(bz - az) / len, (ax - bx) / len];
      const i = b.vert(bx, y0, bz, nx, 0, nz, wall, 0.6);
      b.vert(ax, y0, az, nx, 0, nz, wall, 0.6);
      b.vert(ax, top, az, nx, 0, nz, wall, 0.75);
      b.vert(bx, top, bz, nx, 0, nz, wall, 0.75);
      b.quad(i, i + 1, i + 2, i + 3);
    }
    for (const rings of tunnel.covers) flat(b, rings, top, wall, undefined, true);
  }
  if (h.part?.upper) flat(b, h.rings, y0, wall, undefined, true);
  if (h.part && !h.part.roof) return;
  const r = h.rings[0];
  // Tiles on slopes, unless the building is a shed or a hall
  const cover = PLAIN - (kind === BUILDING.garage || kind === BUILDING.industrial || kind === BUILDING.workshop ? LAYER.felt : LAYER.tiles);
  const things = !(h.flags & (B_RAISED | B_PYRAMID)) && (!(h.flags & B_SHELL) || Math.abs(signedArea(r)) > 80);
  if (h.flags & B_GABLE && r.length === 8) {
    const long = Math.hypot(r[2] - r[0], r[3] - r[1]) >= Math.hypot(r[4] - r[2], r[5] - r[3]);
    const p = long ? r : [r[2], r[3], r[4], r[5], r[6], r[7], r[0], r[1]];
    // Ridge between the middles of the two short sides: p1-p2 and p3-p0
    const m = [(p[6] + p[0]) / 2, (p[7] + p[1]) / 2, (p[2] + p[4]) / 2, (p[3] + p[5]) / 2];
    const top = y1 + h.roofHeight;
    const face = (pts: number[], c: RGB, shade: number, style = PLAIN) => {
      // pts: x, y, z ...; orient outwards, away from the middle of the house
      const [ux, uy, uz] = [pts[3] - pts[0], pts[4] - pts[1], pts[5] - pts[2]];
      const [vx, vy, vz] = [pts[6] - pts[0], pts[7] - pts[1], pts[8] - pts[2]];
      let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const out = nx * (pts[0] - (m[0] + m[2]) / 2) + ny * 1 + nz * (pts[2] - (m[1] + m[3]) / 2) > 0;
      const s = out ? 1 : -1;
      const at = b.n;
      const run = Math.hypot(ux, uz) || 1;
      b.style = style;
      for (let i = 0; i < pts.length; i += 3) {
        const u = ((pts[i] - pts[0]) * ux + (pts[i + 2] - pts[2]) * uz) / run;
        b.vert(pts[i], pts[i + 1], pts[i + 2], nx * s, ny * s, nz * s, c, shade, u, Math.sqrt(Math.max(0, (pts[i] - pts[0]) ** 2 + (pts[i + 1] - pts[1]) ** 2 + (pts[i + 2] - pts[2]) ** 2 - u * u)));
      }
      b.style = PLAIN;
      for (let i = 1; i < pts.length / 3 - 1; i++) if (out) b.index.push(at, at + i, at + i + 1); else b.index.push(at, at + i + 1, at + i);
    };
    face([p[0], y1, p[1], p[2], y1, p[3], m[2], top, m[3], m[0], top, m[1]], roof, 1, cover);
    face([p[4], y1, p[5], p[6], y1, p[7], m[0], top, m[1], m[2], top, m[3]], roof, 1, cover);
    face([p[2], y1, p[3], p[4], y1, p[5], m[2], top, m[3]], wall, 1);
    face([p[6], y1, p[7], p[0], y1, p[1], m[0], top, m[1]], wall, 1);
    if (things) drawRoofThings(b, kind, h.rings, y1, top, h.height, h.variant);
  } else if (h.flags & B_PYRAMID) {
    let [cx, cz] = [0, 0];
    for (let i = 0; i < r.length; i += 2) { cx += (r[i] * 2) / r.length; cz += (r[i + 1] * 2) / r.length; }
    const flip = signedArea(r) < 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [ax, az, bx, bz] = flip ? [r[i], r[i + 1], r[j], r[j + 1]] : [r[j], r[j + 1], r[i], r[i + 1]];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const [ox, oz] = [(bz - az) / len, -(bx - ax) / len];
      const run = Math.abs((cx - ax) * ox + (cz - az) * oz) || 0.1;
      const l = Math.hypot(run, h.roofHeight);
      const [nx, ny, nz] = [(ox * h.roofHeight) / l, run / l, (oz * h.roofHeight) / l];
      const at = b.vert(bx, y1, bz, nx, ny, nz, roof, 1);
      b.vert(ax, y1, az, nx, ny, nz, roof, 1);
      b.vert(cx, y1 + h.roofHeight, cz, nx, ny, nz, roof, 1);
      b.index.push(at, at + 1, at + 2);
    }
  } else {
    const turn = signedArea(r) <= 0;
    const slopes = h.rings.length === 1 && !(h.flags & (B_RAISED | B_SHELL)) ? slopesOf(kind, h, roof, party) : [];
    for (const [run, rise] of slopes) {
      if (!steepRoof(b, r, turn, party, y1, run, rise, roof, wall, cover)) continue;
      drawRoofThings(b, kind, h.rings, y1, y1 + rise, h.height, h.variant);
      if (kind === BUILDING.tenement && run > 2) for (const [ax, az, dx, dz, len, street] of eaves) if (street) drawDormers(b, ax, az, dx, dz, len, y1, rise / run, look!.w, wall, roof, facade(FLOOR.house, GROUND.house), PLAIN, PLAIN - LAYER.felt);
      return;
    }
    const long = eaves.reduce((a, e) => (e[4] > a[4] ? e : a), [0, 0, 1, 0, 0, false] as (typeof eaves)[number]);
    b.style = PLAIN - LAYER.felt;
    flat(b, h.rings, y1, roof, [long[2], long[3]]);
    b.style = PLAIN;
    if (!things) return;
    // Sheet metal around the edge
    if (kind !== BUILDING.workshop && h.height > 5) for (const [ax, az, dx, dz, len] of eaves) if (len > 2) ledge(ax, az, dx, dz, 0, len, y1 - 0.2, y1 + 0.02, 0.08, FLASHING, false);
    drawRoofThings(b, kind, h.rings, y1, y1, h.height, h.variant);
  }
}

// --- bridges and embankments --------------------------------------------------
const CONCRETE = hex('9a978f');
const PARAPET = hex('8d9094');
const STEEL = hex('c4c6c5');
const STEEL_DARK = hex('949796');
/** Steel W-beam of a road barrier: [m in from the edge of the deck, height] */
const BEAM = [[0, 0.44], [0.08, 0.5], [0, 0.6], [0.08, 0.7], [0, 0.76]] as const;
/** Distance between the posts of road barriers and of footbridge railings (m) */
const POST_GAP = 4;
const RAILING_GAP = 2;
const BANK = hex('66713f');
/** Slopes of embankments: metres out for each metre down, and at most */
const BANK_RUN = 1.3, BANK_FAR = 7;
const SLAB = 0.9;
/** A drop higher than this off the edge of a deck gets a barrier (m) */
const DROP = 0.4;

/** Pavement of blocks; older tiles do not tell concrete ones from stone */
const isSidewalk = (l: TileLine): boolean => l.kind === LINE.footway && (l.pave === PAVE.pavers || l.pave === PAVE.setts);

/** Colour and texture of a line */
function lineLook(l: TileLine): [RGB, number] {
  if (l.kind === LINE.rail) return [BALLAST, LAYER.track];
  if (l.kind === LINE.tram) return [MAIN_ROAD, LAYER.none];
  if (l.kind === LINE.cycleway) return [CYCLEWAY, LAYER.grain];
  if (isSidewalk(l)) return [FOOTWAY, LAYER.walk];
  if (l.kind === LINE.footway && l.pave !== PAVE.gravel) return [FOOTWAY, LAYER.grain];
  if (l.fresh) return [FRESH_ROAD, LAYER.fresh];
  if (l.kind >= LINE.tertiary && l.pave === PAVE.asphalt) return [MAIN_ROAD, LAYER.asphalt];
  return [PAVE_COLOR[l.pave] ?? PAVE_COLOR[PAVE.asphalt], PAVE_LAYER[l.pave] ?? LAYER.none];
}

/** Raster value of a line: what the wheels feel */
const lineSurface = (l: TileLine): number =>
  l.kind === LINE.rail ? R_GRAVEL : l.kind === LINE.cycleway ? R_CYCLE_PATH : isSidewalk(l) ? R_SIDEWALK : PAVE_RASTER[l.pave] ?? R_ASPHALT;

/** How far off its axis the last `deckHeight` hit was, 0..1 of the half width */
export let deckOffset = 0;
/** How far beyond the end of the stretch it was, 0..1 of the half width; 0 = beside it */
export let deckPast = 0;
/** Added to the surface of a deck people walk or cycle on, and of a railway: the street wins where they touch */
export const DECK_FOOT = 16;
/** The same for an embankment over a hole in its own street: its edges stay up */
export const DECK_BANK = 32;

/** Height of the deck stretch at `i` under a point widened by `pad`, or NaN if the point is not on it */
export function deckHeight(d: Float32Array, i: number, x: number, z: number, pad: number): number {
  const ax = d[i];
  const az = d[i + 1];
  const dx = d[i + 2] - ax;
  const dz = d[i + 3] - az;
  const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9);
  const t = Math.max(0, Math.min(1, along));
  const ex = x - ax - t * dx;
  const ez = z - az - t * dz;
  const r = d[i + 6] + pad;
  const e2 = ex * ex + ez * ez;
  if (e2 > r * r) return NaN;
  deckOffset = Math.sqrt(e2) / r;
  deckPast = Math.min(1, (Math.abs(along - t) * Math.hypot(dx, dz)) / r);
  const y = d[i + 4] + (d[i + 5] - d[i + 4]) * t;
  const tilt = d[i + 8] + (d[i + 9] - d[i + 8]) * t;
  if (!tilt) return y;
  const across = ((z - az) * dx - (x - ax) * dz) / (Math.hypot(dx, dz) || 1);
  return y + tilt * Math.max(-d[i + 6], Math.min(d[i + 6], across));
}

/** Rises over `ramp` metres from both ends of 0..length */
const ramps = (t: number, length: number, ramp: number): number => {
  const k = Math.max(0, Math.min(1, Math.min(t, length - t) / ramp));
  return k * k * (3 - 2 * k);
};

/** Height of a speed bump (m) at a place along and across the street, from its centre */
function bumpProfile(kind: number, half: number, length: number, along: number, across: number): number {
  const a = along + length / 2;
  const c = Math.abs(across);
  if (a <= 0 || a >= length || c >= half) return 0;
  switch (kind) {
    case BUMP.bump: return 0.055 * ramps(a, length, length / 2) * Math.min(1, (half - c) / 0.15);
    case BUMP.hump: return 0.08 * ramps(a, length, length / 2) * Math.min(1, (half - c) / 0.3);
    case BUMP.table: return 0.09 * ramps(a, length, 1.2) * Math.min(1, (half - c) / 0.3);
    // One pillow in every lane, narrow enough for a bus to straddle
    case BUMP.cushion: { const o = half < 2.4 ? c : Math.abs(c - half / 2); return o < CUSHION_HALF ? 0.065 * ramps(a, length, 0.6) * Math.min(1, (CUSHION_HALF - o) / 0.3) : 0; }
    case BUMP.wave: return WAVE_HEIGHT * ramps(a, length, length / 2) * Math.min(1, (half - c) / 0.8);
    default: return 0.012 * Math.sin((a / length) * 3 * Math.PI) ** 2;
  }
}
const CUSHION_HALF = 0.9;
const WAVE_HEIGHT = 0.3;

/** What the speed bump at `i` adds to the street at a point (m) */
export function bumpHeight(b: Float32Array, i: number, x: number, z: number): number {
  const [rx, rz] = [x - b[i], z - b[i + 1]];
  return bumpProfile(b[i + 6], b[i + 4], b[i + 5], rx * b[i + 2] + rz * b[i + 3], rz * b[i + 2] - rx * b[i + 3]);
}

/** Speed bump as a solid body, in bands of two colours across the street */
function drawBump(b: Builder, bumps: Float32Array, i: number, base: (x: number, z: number) => number, zebra: boolean): void {
  const [x, z, dx, dz, half, length, kind] = bumps.subarray(i, i + BUMP_SIZE);
  const wave = kind === BUMP.wave;
  const bands = Math.max(2, Math.round((half * 2) / 0.5));
  // Where the height bends: along the street
  const cuts = kind === BUMP.table ? [0, 0.4, 0.8, 1.2, length - 1.2, length - 0.8, length - 0.4, length] : Array.from({ length: 9 }, (_, k) => (k * length) / 8);
  const at = (a: number, c: number): [number, number, number] => {
    const [px, pz] = [x + dx * a - dz * c, z + dz * a + dx * c];
    return [px, base(px, pz) + bumpProfile(kind, half, length, a, c) + MESH_STEP, pz];
  };
  const corner = (a: number, c: number, color: RGB) => {
    const h = (p: number, q: number) => bumpProfile(kind, half, length, p, q);
    // Shaded twice as steep as it is: it has to be seen from a distance
    const steep = wave ? 10 : 20;
    const [sa, sc] = [(h(a + 0.05, c) - h(a - 0.05, c)) * steep, (h(a, c + 0.05) - h(a, c - 0.05)) * steep];
    const l = Math.hypot(sa, 1, sc);
    const [px, py, pz] = at(a, c);
    return b.vert(px, py, pz, (-sa * dx + sc * dz) / l, 1 / l, (-sa * dz - sc * dx) / l, color, 1);
  };
  const strip = (c0: number, c1: number, color: (k: number) => RGB | null) => {
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [a0, a1, paint] = [cuts[k] - length / 2, cuts[k + 1] - length / 2, color(k)];
      if (paint) b.quad(corner(a0, c0, paint), corner(a0, c1, paint), corner(a1, c1, paint), corner(a1, c0, paint));
    }
  };
  b.style = PLAIN - (wave ? LAYER.earth : kind === BUMP.table ? LAYER.pavers : LAYER.grain);
  if (kind === BUMP.cushion) {
    for (const o of half < 2.4 ? [0] : [-half / 2, half / 2]) for (const [c0, c1] of [[-CUSHION_HALF, -0.6], [-0.6, 0], [0, 0.6], [0.6, CUSHION_HALF]]) strip(o + c0, o + c1, (k) => (k === 1 || k === 6 ? PAINT : BUMP_RED));
  } else {
    for (let n = 0; n < bands; n++) {
      const [c0, c1, even] = [(n / bands) * half * 2 - half, ((n + 1) / bands) * half * 2 - half, n % 2 === 0];
      strip(c0, c1, (k) => {
        if (wave) return TRAIL_EARTH;
        if (kind === BUMP.bump) return even ? BUMP_YELLOW : BUMP_BLACK;
        if (kind === BUMP.hump) return even ? BUMP_RED : PAINT;
        if (kind === BUMP.rumble) return k % 3 === 1 ? PAINT : null;
        // Ramps marked, the top paved, with the stripes of a zebra where people cross
        return k === 3 ? (even && zebra ? PAINT : BUMP_PAVED) : even ? PAINT : BUMP_PAVED;
      });
    }
  }
  b.style = PLAIN;
}

/** Lists boxes (4 numbers of every `size`) in the cells of a grid they touch */
function bucket(items: ArrayLike<number>, size: number, pad: (i: number) => number, side = WALL_CELLS): { start: Uint32Array; items: Uint16Array } {
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  const at = (v: number) => Math.max(0, Math.min(side - 1, Math.floor(((v + HALF) * side) / TILE_SIZE)));
  for (let i = 0; i < items.length / size; i++) {
    const o = i * size;
    const r = pad(o);
    const [x0, x1] = [Math.min(items[o], items[o + 2]) - r, Math.max(items[o], items[o + 2]) + r];
    const [z0, z1] = [Math.min(items[o + 1], items[o + 3]) - r, Math.max(items[o + 1], items[o + 3]) + r];
    if (x1 < -HALF || x0 > HALF || z1 < -HALF || z0 > HALF) continue;
    for (let cz = at(z0); cz <= at(z1); cz++) for (let cx = at(x0); cx <= at(x1); cx++) cells[cz * side + cx].push(i);
  }
  const start = new Uint32Array(cells.length + 1);
  cells.forEach((c, i) => (start[i + 1] = start[i] + c.length));
  return { start, items: Uint16Array.from(cells.flat()) };
}

/** `footing`: is there room for a pillar at a point, along a direction, this far to both sides, under a bridge of that height? */
function drawDeck(b: Builder, d: MendedDeck, heights: Float32Array, footing: (x: number, z: number, dx: number, dz: number, reach: number, top: number) => boolean, open: (x: number, z: number, y: number, ex: number, ez: number) => boolean, wall: (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => void, spans: readonly Span[], room: (x: number, z: number, dx: number, dz: number, far: number) => number, abuts: (x: number, z: number) => boolean, paint: (b: Builder, d: MendedDeck, lift: number) => void): void {
  const e = edges(d.pts, widthOf(d), 0);
  const bridge = (d.flags & L_BRIDGE) !== 0;
  // How far out the foot of an embankment lies at each point, left and right: as far as nothing stands in its way
  const feet = bridge ? null : [0, 2].map((side) => {
    const out = (k: number) => { const [x, z] = [e[k * 6 + side] - d.pts[k * 2], e[k * 6 + side + 1] - d.pts[k * 2 + 1]]; const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
    const run = d.y.map((y, k) => { const h = y - terrainAt(heights, e[k * 6 + side], e[k * 6 + side + 1]); return h > 0.5 ? Math.min(BANK_FAR, h * BANK_RUN) : 0; });
    const most = [...run];
    for (let i = 1; i < run.length; i++) {
      const far = Math.max(run[i - 1], run[i]);
      if (!far) continue;
      const [[ux, uz], [vx, vz]] = [out(i - 1), out(i)];
      const [ax, az, bx, bz] = [e[i * 6 - 6 + side], e[i * 6 - 5 + side], e[i * 6 + side], e[i * 6 + side + 1]];
      let free = far;
      for (let t = 0, n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2) || 1; t <= n; t++) { const f = t / n; free = Math.min(free, room(ax + (bx - ax) * f, az + (bz - az) * f, ux + (vx - ux) * f, uz + (vz - uz) * f, free)); }
      most[i - 1] = Math.min(most[i - 1], free);
      most[i] = Math.min(most[i], free);
    }
    return most.map((r, k) => { const [x, z] = out(k); return r > 0.4 ? [x * r, z * r] : [0, 0]; });
  });
  const [color, layer] = lineLook(d);
  const w = d.width / 2;
  const lift = d.kind * 0.003; // crossing decks: the bigger road on top
  const quad = (p: number[], nx: number, ny: number, nz: number, c: RGB, shade: number, uv?: number[]) => {
    const i = b.n;
    for (let k = 0; k < 4; k++) b.vert(p[k * 3], p[k * 3 + 1], p[k * 3 + 2], nx, ny, nz, c, shade, uv?.[k * 2], uv?.[k * 2 + 1]);
    b.quad(i, i + 1, i + 2, i + 3);
  };
  let sincePillar = 12;
  const sincePost = [1, 1, 1];
  for (let i = 1; i < d.y.length; i++) {
    const [o, q] = [(i - 1) * 6, i * 6];
    const [mx, mz] = [(d.pts[i * 2 - 2] + d.pts[i * 2]) / 2, (d.pts[i * 2 - 1] + d.pts[i * 2 + 1]) / 2];
    const [dx, dz] = [d.pts[i * 2] - d.pts[i * 2 - 2], d.pts[i * 2 + 1] - d.pts[i * 2 - 1]];
    const len = Math.hypot(dx, dz);
    if (len < 0.05 || mx < -HALF || mx >= HALF || mz < -HALF || mz >= HALF) continue; // the neighbour's
    const [y0, y1] = [d.y[i - 1] + lift, d.y[i] + lift];
    /** The same at an edge: `k` = its place in `e` */
    const edge = (n: number, k: number) => (d.tilt ? d.tilt[n * 2] * (e[k] - d.pts[n * 2]) + d.tilt[n * 2 + 1] * (e[k + 1] - d.pts[n * 2 + 1]) : 0);
    const [l0, r0, l1, r1] = [y0 + edge(i - 1, o), y0 + edge(i - 1, o + 2), y1 + edge(i, q), y1 + edge(i, q + 2)];
    b.style = PLAIN - layer;
    quad([e[o], l0, e[o + 1], e[o + 2], r0, e[o + 3], e[q + 2], r1, e[q + 3], e[q], l1, e[q + 1]], 0, 1, 0, color, 1, d.kind > LINE.track ? [-w, w, w, w, w, w, -w, w] : [-w, 0, w, 0, w, len, -w, len]);
    b.style = PLAIN;
    if (bridge) quad([e[o + 2], r0 - SLAB, e[o + 3], e[o], l0 - SLAB, e[o + 1], e[q], l1 - SLAB, e[q + 1], e[q + 2], r1 - SLAB, e[q + 3]], 0, -1, 0, CONCRETE, 0.7);
    // The end of an embankment under the first span of a bridge
    if (!bridge) for (const [k, o2, l, r, s] of [[i - 1, o, l0, r0, -1], [i, q, l1, r1, 1]] as const) {
      if ((s < 0 ? k !== 0 : k !== d.y.length - 1) || !abuts(d.pts[k * 2], d.pts[k * 2 + 1])) continue;
      const [ax, az, bx, bz] = [e[o2], e[o2 + 1], e[o2 + 2], e[o2 + 3]];
      const [ga, gb] = [terrainAt(heights, ax, az), terrainAt(heights, bx, bz)];
      if ((l + r - ga - gb) / 2 < 1.5) continue;
      const [la, lb] = [Math.min(l, ga) - 0.3, Math.min(r, gb) - 0.3];
      quad(s > 0 ? [ax, la, az, ax, l, az, bx, r, bz, bx, lb, bz] : [bx, lb, bz, bx, r, bz, ax, l, az, ax, la, az], (dx / len) * s, 0, (dz / len) * s, CONCRETE, 0.85);
      wall(ax, az, bx, bz, -1000, Math.min(l, r) - 0.9);
    }
    for (const side of [0, 2]) {
      const s = side ? 1 : -1;
      const [nx, nz] = [(-dz / len) * s, (dx / len) * s];
      const [ax, az, cx, cz] = [e[o + side], e[o + side + 1], e[q + side], e[q + side + 1]];
      const [s0, s1] = side ? [r0, r1] : [l0, l1];
      // Seen from outside, whichever side it is
      const face = (loA: number, hiA: number, loB: number, hiB: number, c: RGB, shade: number, inward = false) => {
        const f = inward ? -1 : 1;
        const p = side === 0 !== inward ? [ax, loA, az, ax, hiA, az, cx, hiB, cz, cx, loB, cz] : [cx, loB, cz, cx, hiB, cz, ax, hiA, az, ax, loA, az];
        quad(p, nx * f, 0, nz * f, c, shade);
      };
      if (bridge) face(s0 - SLAB, s0, s1 - SLAB, s1, CONCRETE, 0.95);
      else {
        const [fa, fb] = [feet![side / 2][i - 1], feet![side / 2][i]];
        const run = (Math.hypot(...fa) + Math.hypot(...fb)) / 2;
        const foot = (x: number, z: number, top: number) => Math.min(top, terrainAt(heights, x, z)) - 0.3;
        const [px, pz, qx, qz] = [ax + fa[0], az + fa[1], cx + fb[0], cz + fb[1]];
        const [la, lb] = [foot(px, pz, s0), foot(qx, qz, s1)];
        const high = (s0 + s1 - la - lb) / 2;
        const l = Math.hypot(run, high) || 1;
        quad(side === 0 ? [px, la, pz, ax, s0, az, cx, s1, cz, qx, lb, qz] : [qx, lb, qz, cx, s1, cz, ax, s0, az, px, la, pz], (nx * high) / l, run / l, (nz * high) / l, BANK, 1);
        // Where the slope of the next stretch starts from another foot
        for (const [at, x, z, top, f] of [[0, ax, az, s0, fa], [d.y.length - 1, cx, cz, s1, fb]] as const) {
          if ((at ? i !== at : i !== 1) || !(f[0] || f[1])) continue;
          const [low, lo2] = [foot(x, z, top), foot(x + f[0], z + f[1], top)];
          const [ex, ez] = at ? [dx / len, dz / len] : [-dx / len, -dz / len];
          const p = [x, low, z, x, top, z, x + f[0], lo2, z + f[1], x + f[0], lo2, z + f[1]];
          quad((side === 0) === !at ? [...p.slice(6, 9), ...p.slice(3, 6), ...p.slice(0, 3), ...p.slice(0, 3)] : p, ex, 0, ez, abuts(x - (e[at * 6 + side] - d.pts[at * 2]), z - (e[at * 6 + side + 1] - d.pts[at * 2 + 1])) ? CONCRETE : BANK, 0.9);
        }
      }
      // Barriers where there is something to fall off and nothing joins from the side
      const n = Math.max(1, Math.round(len)); // coarser steps leave ends of barriers standing in the street that joins
      let run = -1;
      for (let k = 0; k <= n; k++) {
        const t = (k + 0.5) / n;
        const [x, z, y] = [ax + (cx - ax) * t + nx * 0.6, az + (cz - az) * t + nz * 0.6, s0 + (s1 - s0) * t];
        const guard = k < n && y - terrainAt(heights, x, z) > DROP && !open(x, z, y, x - nx * 0.6, z - nz * 0.6);
        if (guard && run < 0) run = k;
        if (guard || run < 0) continue;
        const [t0, t1] = [run / n, k / n];
        const [ya, yb] = [s0 + (s1 - s0) * t0, s0 + (s1 - s0) * t1];
        const w = [ax + (cx - ax) * t0, az + (cz - az) * t0, ax + (cx - ax) * t1, az + (cz - az) * t1];
        wall(w[0], w[1], w[2], w[3], bridge ? Math.min(ya, yb) - SLAB : -1000, Math.max(ya, yb) + 1);
        const l = len * (t1 - t0);
        const [tx, tz] = [dx / len, dz / len];
        /** Point `m` metres along the stretch, `u` in from the edge, `h` above the deck */
        const at = (m: number, u: number, h: number) => [w[0] + tx * m - nx * u, ya + ((yb - ya) * m) / l + h, w[1] + tz * m - nz * u];
        /** Face from m0 to m1 between two points of a cross-section, seen from the road or from outside */
        const band = (m0: number, m1: number, u0: number, h0: number, u1: number, h1: number, c: RGB, inward: boolean) => {
          const f = inward ? -1 : 1;
          const k = Math.hypot(u1 - u0, h1 - h0) * f;
          const p = [at(m0, u0, h0), at(m0, u1, h1), at(m1, u1, h1), at(m1, u0, h0)];
          quad((side === 0 !== inward ? p : p.reverse()).flat(), (nx * (h1 - h0)) / k, (u1 - u0) / k, (nz * (h1 - h0)) / k, c, 1);
        };
        const posts = (gap: number, half: number, u0: number, u1: number, lo: number, hi: number) => {
          let m = gap - sincePost[side];
          for (; m < l; m += gap) {
            const [m0, m1] = [m - half, m + half];
            band(m0, m1, u0, lo, u0, hi, STEEL_DARK, false);
            band(m0, m1, u1, lo, u1, hi, STEEL_DARK, true);
            for (const s2 of [1, -1]) {
              const e2 = s2 > 0 ? m1 : m0;
              const p = [at(e2, u0, lo), at(e2, u0, hi), at(e2, u1, hi), at(e2, u1, lo)];
              quad(((side === 0) !== (s2 > 0) ? p.reverse() : p).flat(), tx * s2, 0, tz * s2, STEEL_DARK, 0.85);
            }
          }
          sincePost[side] = l - (m - gap);
        };
        if (d.kind >= LINE.track) {
          for (let j = 1; j < BEAM.length; j++) {
            const [[u0, h0], [u1, h1]] = [BEAM[j - 1], BEAM[j]];
            band(0, l, u0, h0, u1, h1, STEEL, true);
            band(0, l, u0, h0, u1, h1, STEEL_DARK, false);
          }
          posts(POST_GAP, 0.05, -0.1, 0, -0.3, 0.72);
        } else if (d.kind !== LINE.rail && d.kind !== LINE.tram) {
          for (const h of [0.2, 0.62, 1.06]) for (const inward of [true, false]) band(0, l, inward ? 0.02 : -0.04, h, inward ? 0.02 : -0.04, h + 0.06, STEEL, inward);
          band(0, l, 0.02, 1.12, -0.04, 1.12, STEEL, true);
          posts(RAILING_GAP, 0.03, -0.04, 0.02, -0.3, 1.1);
        } else if (d.kind === LINE.rail) {
          const [lo, hi] = [0, 0.4];
          for (const f of [1, -1]) {
            const p = side === 0 === (f > 0) ? [w[0], ya + lo, w[1], w[0], ya + hi, w[1], w[2], yb + hi, w[3], w[2], yb + lo, w[3]] : [w[2], yb + lo, w[3], w[2], yb + hi, w[3], w[0], ya + hi, w[1], w[0], ya + lo, w[1]];
            quad(p, nx * f, 0, nz * f, PARAPET, 1);
          }
        }
        run = -1;
      }
    }
    // Pillars where nothing runs below: no street, track or lower bridge under any part of them
    const span = spans.find((q) => inRing(mx, mz, q.within));
    if (span) {
      // One of its own is due, or still waiting for room
      const [s0, s1] = [i - 1, i].map((k) => (d.pts[k * 2] - span.x) * span.ux + (d.pts[k * 2 + 1] - span.z) * span.uz);
      sincePillar = sincePillar > 24 || span.at.some((s) => s >= Math.min(s0, s1) && s < Math.max(s0, s1)) ? 99 : 0;
    } else sincePillar += len;
    if (!bridge || sincePillar < 24) continue;
    const reach = d.width * 0.32;
    for (const t of [0.5, 0.25, 0.75]) {
      const [px, pz, top] = [d.pts[i * 2 - 2] + dx * t, d.pts[i * 2 - 1] + dz * t, y0 + (y1 - y0) * t];
      const g = terrainAt(heights, px, pz);
      if (top - g < 3.5 || !footing(px, pz, dx / len, dz / len, reach, top)) continue;
      sincePillar = len * (1 - t);
      const [ux, uz] = [(dx / len) * 0.5, (dz / len) * 0.5];
      const [vx, vz] = [(-dz / len) * reach, (dx / len) * reach];
      const c = [[px - ux - vx, pz - uz - vz], [px + ux - vx, pz + uz - vz], [px + ux + vx, pz + uz + vz], [px - ux + vx, pz - uz + vz]];
      for (let k = 0; k < 4; k++) {
        const [p, r] = [c[k], c[(k + 1) % 4]];
        const l = Math.hypot(r[0] - p[0], r[1] - p[1]);
        quad([p[0], g - 0.5, p[1], p[0], top - 0.5, p[1], r[0], top - 0.5, r[1], r[0], g - 0.5, r[1]], (r[1] - p[1]) / l, 0, -(r[0] - p[0]) / l, CONCRETE, 0.9);
      }
      break;
    }
  }
  // Rails and lines just above the deck
  const strip = (from: number, to: number, w: number, off: number, c: RGB) => {
    const y = (k: number) => d.y[k] + lift + 0.02;
    for (let i = from; i < to; i++) {
      const [ax, az, bx, bz] = d.pts.slice(i * 2, i * 2 + 4);
      const l = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (l < 0.05 || mx < -HALF || mx >= HALF || mz < -HALF || mz >= HALF) continue;
      const [px, pz] = [-(bz - az) / l, (bx - ax) / l];
      const [a, z] = [off - w / 2, off + w / 2];
      quad([ax + px * a, y(i), az + pz * a, ax + px * z, y(i), az + pz * z, bx + px * z, y(i + 1), bz + pz * z, bx + px * a, y(i + 1), bz + pz * a], 0, 1, 0, c, 1);
    }
  };
  if (d.kind === LINE.rail || d.kind === LINE.tram) for (const off of [-0.72, 0.72]) strip(0, d.y.length - 1, 0.12, off, RAIL);
  else paint(b, d, lift);
}

// --- underpasses ----------------------------------------------------------------
const TUNNEL_LIGHT = hex('fff3d0');
/** Parapet along the ramps and over the mouth: height, thickness (m) */
const PARAPET_H = 0.85;
const PARAPET_W = 0.25;

/** Floor, walls, ceiling and parapets of the pieces whose middle is in this tile */
function drawUnderpass(b: Builder, pieces: UnderPiece[], heights: Float32Array, wall: (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => void): void {
  type P = readonly [x: number, y: number, z: number];
  const quad = (p: readonly P[], nx: number, ny: number, nz: number, c: RGB, shade: number, uv?: number[]) => {
    const i = b.n;
    // Turned so that it is seen from where its normal points
    const [e, f] = [[p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]];
    const front = (e[1] * f[2] - e[2] * f[1]) * nx + (e[2] * f[0] - e[0] * f[2]) * ny + (e[0] * f[1] - e[1] * f[0]) * nz > 0;
    for (let k = 0; k < 4; k++) b.vert(p[k][0], p[k][1], p[k][2], nx, ny, nz, c, shade, uv?.[k * 2], uv?.[k * 2 + 1]);
    if (front) b.quad(i, i + 1, i + 2, i + 3); else b.quad(i, i + 3, i + 2, i + 1);
  };
  for (const u of pieces) {
    const [mx, mz] = [(u.ax + u.bx) / 2, (u.az + u.bz) / 2];
    if (mx < -HALF || mx >= HALF || mz < -HALF || mz >= HALF) continue;
    const [lax, laz, lbx, lbz, rbx, rbz, rax, raz] = u.ring;
    const { ya, yb, half } = u;
    const len = Math.hypot(u.bx - u.ax, u.bz - u.az);
    const [dx, dz] = [(u.bx - u.ax) / len, (u.bz - u.az) / len];
    const dim = u.covered ? 0.8 : 1;
    b.style = PLAIN - LAYER.asphalt;
    quad([[lax, ya, laz], [rax, ya, raz], [rbx, yb, rbz], [lbx, yb, lbz]], 0, 1, 0, MAIN_ROAD, dim, [-half, half, half, half, half, half, -half, half]);
    b.style = PLAIN;
    /** Paint along the piece, `t0`..`t1` from the axis to the left */
    const paint = (t0: number, t1: number) => {
      const at = (end: 0 | 1, t: number): P => { const k = (t / half + 1) / 2; return end ? [rbx + (lbx - rbx) * k, yb + 0.02, rbz + (lbz - rbz) * k] : [rax + (lax - rax) * k, ya + 0.02, raz + (laz - raz) * k]; };
      quad([at(0, t0), at(0, t1), at(1, t1), at(1, t0)], 0, 1, 0, PAINT, dim);
    };
    if (Math.floor(u.s / 4) % 2) paint(-0.08, 0.08);
    for (const t of [-half + 0.3, half - 0.42]) paint(t, t + 0.12);
    for (const side of [1, -1]) {
      const [p, q] = side > 0 ? [[lax, laz], [lbx, lbz]] : [[rax, raz], [rbx, rbz]];
      // Outwards
      const [nx, nz] = [dz * side, -dx * side];
      if (u.covered) {
        const [ta, tb] = [ya + UNDER_CLEAR, yb + UNDER_CLEAR];
        quad([[p[0], ya, p[1]], [p[0], ta, p[1]], [q[0], tb, q[1]], [q[0], yb, q[1]]], -nx, 0, -nz, CONCRETE, 0.8);
        // Lamps under the ceiling
        const at = (e: readonly number[], y: number): P => [e[0] - nx * 0.05, y, e[1] - nz * 0.05];
        quad([at(p, ta - 0.55), at(p, ta - 0.3), at(q, tb - 0.3), at(q, tb - 0.55)], -nx, 0, -nz, TUNNEL_LIGHT, 1);
        wall(p[0], p[1], q[0], q[1], -1000, Math.min(ya, yb) + UNDER_CLEAR);
        continue;
      }
      const [ga, gb] = [terrainAt(heights, p[0], p[1]), terrainAt(heights, q[0], q[1])];
      const deep = Math.max(ga - ya, gb - yb) > 0.35;
      const rise = deep ? PARAPET_H : 0;
      const [ta, tb] = [ga + rise, gb + rise];
      quad([[p[0], ya, p[1]], [p[0], ta, p[1]], [q[0], tb, q[1]], [q[0], yb, q[1]]], -nx, 0, -nz, CONCRETE, 0.95);
      if (!deep) { quad([[p[0], ya, p[1]], [p[0], ta, p[1]], [q[0], tb, q[1]], [q[0], yb, q[1]]], nx, 0, nz, CONCRETE, 0.95); continue; }
      const out = (e: readonly number[], y: number): P => [e[0] + nx * PARAPET_W, y, e[1] + nz * PARAPET_W];
      quad([out(p, ga - 0.3), out(p, ta), out(q, tb), out(q, gb - 0.3)], nx, 0, nz, CONCRETE, 0.95);
      quad([[p[0], ta, p[1]], out(p, ta), out(q, tb), [q[0], tb, q[1]]], 0, 1, 0, PARAPET, 1);
      wall(p[0], p[1], q[0], q[1], -1000, Math.max(ta, tb));
    }
    if (u.covered) quad([[lax, ya + UNDER_CLEAR, laz], [rax, ya + UNDER_CLEAR, raz], [rbx, yb + UNDER_CLEAR, rbz], [lbx, yb + UNDER_CLEAR, lbz]], 0, -1, 0, CONCRETE, 0.6);
    if (!u.mouth) continue;
    // Wall over the mouth, with a parapet for the street on top
    const s = u.mouth === 'a' ? -1 : 1;
    const [l, r, y] = u.mouth === 'a' ? [[lax, laz], [rax, raz], ya] : [[lbx, lbz], [rbx, rbz], yb];
    const [tl, tr] = [terrainAt(heights, l[0], l[1]) + PARAPET_H, terrainAt(heights, r[0], r[1]) + PARAPET_H];
    // Under a building, high enough to be its gate
    if (y + UNDER_CLEAR > Math.max(tl, tr)) continue;
    const back = (e: readonly number[], t: number): P => [e[0] - dx * s * PARAPET_W, t, e[1] - dz * s * PARAPET_W];
    quad([[l[0], y + UNDER_CLEAR, l[1]], [l[0], tl, l[1]], [r[0], tr, r[1]], [r[0], y + UNDER_CLEAR, r[1]]], dx * s, 0, dz * s, CONCRETE, 1);
    quad([back(l, tl - PARAPET_H - 0.3), back(l, tl), back(r, tr), back(r, tr - PARAPET_H - 0.3)], -dx * s, 0, -dz * s, CONCRETE, 0.95);
    quad([[l[0], tl, l[1]], back(l, tl), back(r, tr), [r[0], tr, r[1]]], 0, 1, 0, PARAPET, 1);
    wall(l[0], l[1], r[0], r[1], y + UNDER_CLEAR, Math.max(tl, tr));
  }
}

// --- raised pavements ---------------------------------------------------------
/** How far a raised pavement lifts a point of the tile off the terrain (m) */
export function liftAt(kerbs: Float32Array, start: Uint32Array, items: Uint16Array, x: number, z: number): number {
  if (!kerbs.length) return 0;
  const cell = (v: number) => Math.max(0, Math.min(KERB_CELLS - 1, Math.floor(((v + HALF) * KERB_CELLS) / TILE_SIZE)));
  const c = cell(z) * KERB_CELLS + cell(x);
  let up = 0;
  for (let i = start[c]; i < start[c + 1]; i++) up = Math.max(up, kerbLift(kerbs, items[i] * KERB_SIZE, x, z));
  return up;
}

const FACE = hex('a8a49b');
/** Width of the kerbstone (m) */
const STONE = 0.2;

/** Lays the ground beside the streets once more, higher: verges, the pavements on them, the kerbstones */
function drawRaised(b: Builder, tile: CityTile, kerbs: Float32Array, grid: { start: Uint32Array; items: Uint16Array }, areaAt: (x: number, z: number) => number, meadow: RGB): void {
  if (!kerbs.length) return;
  b.raise = (x, z) => liftAt(kerbs, grid.start, grid.items, x, z);
  const [p, q] = [new Float64Array(32), new Float64Array(32)];
  /** The four-cornered part of a piece between two distances from the road; clockwise or not, it is convex */
  const part = (i: number, a0: number, a1: number, b0: number, b1: number): number[] => {
    const [ax, az, bx, bz, mx, mz, nx, nz] = kerbs.subarray(i, i + 8);
    return [ax + mx * a0, az + mz * a0, bx + nx * b0, bz + nz * b0, bx + nx * b1, bz + nz * b1, ax + mx * a1, az + mz * a1];
  };
  const lay = (r: number[], c: RGB) => b.drapePolygon(r, 4, c);
  const parts: number[][] = [];
  b.surface();
  for (let i = 0; i < kerbs.length; i += KERB_SIZE) {
    const [wa, wb] = [kerbs[i + 8], kerbs[i + 9]];
    for (const [a0, a1, b0, b1, probe] of [[0, wa, 0, wb, 0.4], [wa, wa + KERB_BACK, wb, wb + KERB_BACK, (wa + wb) / 2 + 0.5]]) {
      const r = part(i, a0, a1, b0, b1);
      parts.push(r);
      const [mx, mz] = [(kerbs[i + 4] + kerbs[i + 6]) / 2, (kerbs[i + 5] + kerbs[i + 7]) / 2];
      const id = areaAt((kerbs[i] + kerbs[i + 2]) / 2 + mx * probe, (kerbs[i + 1] + kerbs[i + 3]) / 2 + mz * probe);
      const a = id < 0 ? null : tile.areas[id];
      b.style = PLAIN - (a ? AREA_LAYER[a.kind] ?? LAYER.none : LAYER.grass);
      lay(r, !a ? meadow : a.photo && a.kind !== AREA.wood ? photo565(a.photo) : AREA_COLOR[a.kind]);
    }
  }
  // Pavements and paths, cut to those parts
  const boxes = new Float32Array(parts.length * 4);
  parts.forEach((r, i) => boxes.set([Math.min(r[0], r[2], r[4], r[6]), Math.min(r[1], r[3], r[5], r[7]), Math.max(r[0], r[2], r[4], r[6]), Math.max(r[1], r[3], r[5], r[7])], i * 4));
  const near = bucket(boxes, 4, () => 0, KERB_CELLS);
  const cell = (v: number) => Math.max(0, Math.min(KERB_CELLS - 1, Math.floor(((v + HALF) * KERB_CELLS) / TILE_SIZE)));
  const done = new Int32Array(parts.length).fill(-1);
  let turn = 0;
  for (const l of tile.lines) {
    if (l.kind < LINE.path || l.kind > LINE.cycleway) continue;
    const [color, layer] = lineLook(l);
    const e = edges(l.pts, l.width, 0);
    b.style = PLAIN - layer;
    for (let i = 6; i < e.length; i += 6) {
      const s = [e[i - 6], e[i - 5], e[i - 4], e[i - 3], e[i + 2], e[i + 3], e[i], e[i + 1]];
      const [x0, z0, x1, z1] = [Math.min(s[0], s[2], s[4], s[6]), Math.min(s[1], s[3], s[5], s[7]), Math.max(s[0], s[2], s[4], s[6]), Math.max(s[1], s[3], s[5], s[7])];
      if (x1 < -HALF || x0 > HALF || z1 < -HALF || z0 > HALF) continue;
      turn++;
      const k = i / 3 - 2;
      const [dx, dz] = [l.pts[k + 2] - l.pts[k], l.pts[k + 3] - l.pts[k + 1]];
      const len = Math.hypot(dx, dz) || 1;
      b.axis = layer === LAYER.walk ? [l.pts[k], l.pts[k + 1], dx / len, dz / len, -1] : null;
      b.surface();
      for (let cz = cell(z0); cz <= cell(z1); cz++) for (let cx = cell(x0); cx <= cell(x1); cx++) {
        const c = cz * KERB_CELLS + cx;
        for (let n = near.start[c]; n < near.start[c + 1]; n++) {
          const o = near.items[n];
          if (done[o] === turn || boxes[o * 4] > x1 || boxes[o * 4 + 2] < x0 || boxes[o * 4 + 1] > z1 || boxes[o * 4 + 3] < z0) continue;
          done[o] = turn;
          let [from, to] = [p, q];
          from.set(s);
          let m = 4;
          const r = parts[o];
          for (let v = 0; v < 8 && m > 2; v += 2) {
            const w = (v + 2) % 8;
            const [ex, ez] = [r[w] - r[v], r[w + 1] - r[v + 1]];
            if (ex * ex + ez * ez < 1e-6) continue;
            m = clip(from, m, -ez, ex, ez * r[v] - ex * r[v + 1], to);
            [from, to] = [to, from];
          }
          if (m > 2) b.drapePolygon(from, m, color);
        }
      }
    }
  }
  // Kerbstones last: the top, then the face towards the street
  b.style = PLAIN - LAYER.kerb;
  for (let i = 0; i < kerbs.length; i += KERB_SIZE) {
    const [ax, az, bx, bz] = kerbs.subarray(i, i + 4);
    const len = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
    b.axis = [ax + dz * 0.5, az - dx * 0.5, dx, dz, 0.3]; // reads as a place well on the stone, see paveTexture.ts
    b.surface();
    lay(part(i, 0, STONE, 0, STONE), KERB);
  }
  b.axis = null;
  for (let i = 0; i < kerbs.length; i += KERB_SIZE) {
    const [ax, az, bx, bz] = kerbs.subarray(i, i + 4);
    const len = Math.hypot(bx - ax, bz - az);
    const [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
    // Along the folds of the terrain
    const n = Math.max(1, Math.ceil(len / 6));
    let last = -1;
    for (let k = 0; k <= n; k++) {
      const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) { last = -1; continue; }
      const y = terrainAt(b.heights, x, z);
      const low = b.vert(x, y, z, nx, 0, nz, FACE, 1, 0.5, 0.3);
      b.vert(x, y + b.raise(x, z), z, nx, 0, nz, FACE, 1, 0.5, 0.3);
      if (last >= 0) b.quad(last, last + 1, low + 1, low);
      last = low;
    }
  }
  b.style = PLAIN;
  b.raise = null;
}

// --- streets next to bridges --------------------------------------------------
/** A street behind a bridge may lean this much on the terrain: its edge below its axis (m) */
const LEAN = 0.3;
/** How far behind the bridge that is looked at, in what steps, and how fast it may climb there (m, m, m per m) */
const BANK_REACH = 48;
const BANK_STEP = 4;
const BANK_CLIMB = 0.05;
/** How fast a street that comes from leaning terrain turns level on its deck (slope across per m) */
const UNTWIST = 0.004;
/** More than this is a bank the street runs along (slope across) */
const STEEP = 0.14;
/** `tilt`: which way and how much the deck leans at each point, as the slope along x and z */
type MendedDeck = TileDeck & { tilt?: number[]; bank?: boolean };
/**
 * The decks of a tile, mended where the map data leaves holes in the street:
 *  - behind a bridge the street lies on the terrain, which falls to the river across its width: it gets an embankment;
 *  - where that would not come out level, and on every other ramp, the deck starts as crooked as the terrain and turns level;
 *  - a path that crosses a street on a bridge has heights of its own and stood in the way like a wall.
 */
function mendDecks(tile: CityTile): MendedDeck[] {
  const isStreet = (l: TileLine) => l.kind >= LINE.service;
  const keyOf = (x: number, z: number) => Math.round(x * 5) * 65536 + Math.round(z * 5);
  const ends = new Map<number, number>();
  const streets = tile.decks.filter(isStreet);
  for (const d of streets) {
    const n = d.y.length - 1;
    ends.set(keyOf(d.pts[0], d.pts[1]), d.y[0]);
    ends.set(keyOf(d.pts[n * 2], d.pts[n * 2 + 1]), d.y[n]);
  }
  const inside = (x: number, z: number) => Math.abs(x) <= HALF && Math.abs(z) <= HALF;
  const banks: MendedDeck[] = [];
  const level = new Set<number>();
  for (const l of tile.lines) {
    if (!isStreet(l)) continue;
    const m = l.pts.length;
    const both = [l.pts, l.pts.map((_, i) => l.pts[m - 2 - i + (i % 2) * 2])];
    for (const line of both) {
      const start = ends.get(keyOf(line[0], line[1]));
      if (start === undefined || !inside(line[0], line[1])) continue;
      // Along the street: points, the height there and what the whole width needs
      const pts = [line[0], line[1]];
      const base = [start];
      const need = [start];
      const wide = widthOf(line === l.pts ? l : { ...l, widths: l.widths && [...l.widths].reverse() });
      const widths = [typeof wide === 'number' ? wide : wide[0]];
      let last = 0;
      for (let i = 2; i < m && (pts.length / 2 - 1) * BANK_STEP < BANK_REACH; i += 2) {
        const [dx, dz] = [line[i] - line[i - 2], line[i + 1] - line[i - 1]];
        const len = Math.hypot(dx, dz);
        const n = Math.ceil(len / BANK_STEP);
        for (let k = 1; k <= n; k++) {
          const [x, z] = [line[i - 2] + (dx * k) / n, line[i - 1] + (dz * k) / n];
          if (!inside(x, z)) { i = m; break; }
          const [sx, sz] = [(-dz / len) * l.width * 0.45, (dx / len) * l.width * 0.45];
          const [g, a, b] = [terrainAt(tile.heights, x, z), terrainAt(tile.heights, x + sx, z + sz), terrainAt(tile.heights, x - sx, z - sz)];
          if (k === 1 && i === 2 && Math.min(terrainAt(tile.heights, line[0] + sx, line[1] + sz), terrainAt(tile.heights, line[0] - sx, line[1] - sz)) < start - LEAN) last = 1;
          pts.push(x, z);
          widths.push(typeof wide === 'number' ? wide : wide[i / 2 - 1] + ((wide[i / 2] - wide[i / 2 - 1]) * k) / n);
          base.push(g + 0.02);
          need.push(Math.max(g, a, b) + 0.02);
          if (g - Math.min(a, b) > LEAN) last = base.length - 1;
        }
      }
      // It has to come out where the terrain is level again, or the hole would only move there
      if (!last || last >= base.length - 1) continue;
      const count = Math.min(base.length, last + 3);
      const away = (i: number) => Math.min(i, count - 1 - i) * BANK_STEP * BANK_CLIMB;
      const y = base.slice(0, count).map((v, i) => Math.min(need[i], v + away(i)));
      if (y.some((v, i) => need[i] - v > LEAN)) continue; // the slope above would stick out of it
      level.add(keyOf(line[0], line[1]));
      banks.push({ ...l, bank: true, flags: l.flags & ~L_BRIDGE, pts: pts.slice(0, count * 2), y, widths: typeof wide === 'number' ? undefined : widths.slice(0, count), bounds: undefined });
    }
  }

  // Ends on the terrain take its lean along
  const decks: MendedDeck[] = [...tile.decks, ...banks];
  const next = new Map<number, [number, number][]>();
  const lean = new Map<number, { x: number; z: number; left: number }>();
  const queue: number[] = [];
  for (const d of decks) {
    if (d.kind === LINE.rail) continue;
    const n = d.y.length - 1;
    const keys = d.y.map((_, i) => keyOf(d.pts[i * 2], d.pts[i * 2 + 1]));
    for (let i = 1; i <= n; i++) {
      const len = Math.hypot(d.pts[i * 2] - d.pts[i * 2 - 2], d.pts[i * 2 + 1] - d.pts[i * 2 - 1]);
      for (const [a, b] of [[i - 1, i], [i, i - 1]]) { const list = next.get(keys[a]); if (list) list.push([keys[b], len]); else next.set(keys[a], [[keys[b], len]]); }
    }
    for (const [i, j] of [[0, 1], [n, n - 1]]) {
      const [x, z] = [d.pts[i * 2], d.pts[i * 2 + 1]];
      if (!inside(x, z) || level.has(keys[i]) || Math.abs(d.y[i] - terrainAt(tile.heights, x, z)) > 0.15) continue;
      const [dx, dz] = [d.pts[j * 2] - x, d.pts[j * 2 + 1] - z];
      const len = Math.hypot(dx, dz) || 1;
      const [nx, nz] = [-dz / len, dx / len];
      const w = d.width / 2;
      const [here, one, two] = [terrainAt(tile.heights, x, z), terrainAt(tile.heights, x + nx * w, z + nz * w), terrainAt(tile.heights, x - nx * w, z - nz * w)];
      const slope = (one - two) / d.width;
      if (Math.abs(slope) > STEEP || Math.abs(one + two - here * 2) > 0.3) continue; // the edge of a bank, not a lean
      // The neighbour knows nothing of it: level again at the edge of the tile
      const left = Math.min(Math.abs(slope), (HALF - Math.max(Math.abs(x), Math.abs(z))) * UNTWIST);
      if (left < 0.01 || left <= (lean.get(keys[i])?.left ?? 0)) continue;
      lean.set(keys[i], { x: nx * Math.sign(slope), z: nz * Math.sign(slope), left });
      queue.push(keys[i]);
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const from = lean.get(queue[k])!;
    for (const [to, len] of next.get(queue[k])!) {
      const left = from.left - len * UNTWIST;
      if (left > (lean.get(to)?.left ?? 0) + 1e-4) { lean.set(to, { ...from, left }); queue.push(to); }
    }
  }
  if (lean.size) for (const [k, d] of decks.entries()) {
    if (d.kind === LINE.rail) continue;
    const tilt = d.y.flatMap((_, i) => { const [x, z] = [d.pts[i * 2], d.pts[i * 2 + 1]]; const q = inside(x, z) ? lean.get(keyOf(x, z)) : undefined; return q ? [q.x * q.left, q.z * q.left] : [0, 0]; });
    if (tilt.some((v) => v)) decks[k] = { ...d, tilt };
  }
  if (!streets.length) return decks;
  const top = new Float32Array(streets.flatMap((d) => d.y.slice(1).flatMap((y, i) => [d.pts[i * 2], d.pts[i * 2 + 1], d.pts[i * 2 + 2], d.pts[i * 2 + 3], d.y[i], y, d.width / 2, 0, 0, 0])));
  return decks.map((d) => {
    if (d.kind < LINE.path || d.kind > LINE.cycleway) return d;
    return { ...d, y: d.y.map((y, i) => {
      for (let o = 0; o < top.length; o += DECK_SIZE) { const h = deckHeight(top, o, d.pts[i * 2], d.pts[i * 2 + 1], 0.5); if (y > h && y < h + 2) return h; }
      return y;
    }) };
  });
}

/** The lowest ground within 20 m of each node of a terrain grid */
function lowest(h: Float32Array): Float32Array {
  const n = gridSize(h);
  const reach = Math.max(1, Math.round((n - 1) / (HEIGHT_N - 1)));
  let from = h;
  for (const [step, across] of [[1, n], [n, 1]]) {
    const to = new Float32Array(h.length);
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      let v = Infinity;
      for (let q = Math.max(0, i - reach); q <= Math.min(n - 1, i + reach); q++) v = Math.min(v, from[k * across + q * step]);
      to[k * across + i * step] = v;
    }
    from = to;
  }
  return from;
}

/**
 * Beside banks of finer ground the water stands a little above its bed, so that its edge is where the bank dips into it
 * and not along the grid
 */
function fillUp(level: Float32Array, h: Float32Array, uneven: Uint8Array): void {
  const n = gridSize(h);
  const per = (n - 1) / (HEIGHT_N - 1);
  const up = new Float32Array(h.length);
  const coarse = (i: number, j: number) => i >= 0 && j >= 0 && i < HEIGHT_N - 1 && j < HEIGHT_N - 1 && !uneven[i * (HEIGHT_N - 1) + j];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const [a, b, c, d] = [Math.ceil(i / per) - 1, Math.floor(i / per), Math.ceil(j / per) - 1, Math.floor(j / per)];
    if (coarse(a, c) || coarse(a, d) || coarse(b, c) || coarse(b, d)) continue;
    let top = -Infinity;
    for (let p = Math.max(0, i - 4); p <= Math.min(n - 1, i + 4); p += 2) for (let q = Math.max(0, j - 4); q <= Math.min(n - 1, j + 4); q += 2) top = Math.max(top, h[p * n + q]);
    up[i * n + j] = Math.max(0, Math.min(WATER_UP, (top - level[i * n + j]) * 0.3));
  }
  for (let i = 0; i < level.length; i++) level[i] += up[i];
}
const WATER_UP = 0.3;

/**
 * Heights to draw the ground with: on the grid a bank would meet the water in teeth, so below the surface it goes on as
 * steeply as it comes down to the outline of the water, and crosses it right there. Nobody sees or walks on that part
 */
function sinkBanks(tile: CityTile, h: Float32Array, level: Float32Array, uneven: Uint8Array): Float32Array {
  const n = gridSize(h);
  const S = TILE_SIZE / (n - 1);
  const far = S * 1.5;
  const wet = new Uint8Array(n * n);
  const near = new Float32Array(n * n).fill(far);
  for (const a of tile.areas) if (a.kind === AREA.water) for (const r of a.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [ax, az, dx, dz] = [r[j], r[j + 1], r[i] - r[j], r[i + 1] - r[j + 1]];
    const l = dx * dx + dz * dz || 1;
    const range = (p: number, d: number) => [Math.max(0, Math.ceil((Math.min(p, p + d) - far + HALF) / S)), Math.min(n - 1, Math.floor((Math.max(p, p + d) + far + HALF) / S))];
    const [[i0, i1], [j0, j1]] = [range(ax, dx), range(az, dz)];
    for (let u = i0; u <= i1; u++) for (let v = j0; v <= j1; v++) {
      const [x, z] = [u * S - HALF - ax, v * S - HALF - az];
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / l));
      near[u * n + v] = Math.min(near[u * n + v], Math.hypot(x - dx * t, z - dz * t));
    }
  }
  for (const a of tile.areas) if (a.kind === AREA.water) for (let u = 0; u < n; u++) {
    // Inside or not along a whole row of nodes at once
    const x = Math.min(HALF - 0.01, Math.max(0.01 - HALF, u * S - HALF));
    const cuts: number[] = [];
    for (const r of a.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i] > x !== r[j] > x) cuts.push(r[j + 1] + ((r[i + 1] - r[j + 1]) * (x - r[j])) / (r[i] - r[j]));
    cuts.sort((p, q) => p - q);
    for (let c = 0; c + 1 < cuts.length; c += 2) for (let v = Math.max(0, Math.ceil((cuts[c] + HALF) / S)); v <= Math.min(n - 1, Math.floor((cuts[c + 1] + HALF) / S)); v++) wet[u * n + v] = 1;
  }
  const out = h.slice();
  for (let u = 0; u < n; u++) for (let v = 0; v < n; v++) {
    const at = u * n + v;
    if (!wet[at] || near[at] >= far || !uneven[cellAt(u * S - HALF, HEIGHT_N - 1) * (HEIGHT_N - 1) + cellAt(v * S - HALF, HEIGHT_N - 1)]) continue;
    // The gentlest way down around: any steeper, and the ground would dip before the water begins
    let slope = Infinity;
    for (let p = Math.max(0, u - 1); p <= Math.min(n - 1, u + 1); p++) for (let q = Math.max(0, v - 1); q <= Math.min(n - 1, v + 1); q++) {
      const k = p * n + q;
      if (wet[k] || h[k] <= level[at]) continue;
      slope = Math.min(slope, (h[k] - level[at]) / Math.max(0.3, near[k]));
    }
    if (slope < Infinity) out[at] = Math.min(h[at], level[at] - Math.min(4, slope * near[at]));
  }
  return out;
}

/** Is there water within a few metres of a point? */
function besideWater(tile: CityTile): (x: number, z: number) => boolean {
  const wet = new Uint8Array(N * N);
  for (const a of tile.areas) if (a.kind === AREA.water) fillPolygon(wet, a.rings, 1);
  const C = TILE_SIZE / 4;
  const near = new Uint8Array(C * C);
  for (let i = 0; i < wet.length; i++) if (wet[i]) near[Math.floor(Math.floor(i / N) / 4) * C + Math.floor((i % N) / 4)] = 1;
  return (x, z) => near[cellAt(z, C) * C + cellAt(x, C)] === 1;
}

// --- the whole tile ---------------------------------------------------------
/** `ditches`: pieces in this tile (ditches.ts) */
/** `bare`: no trees may be added there, seen from the tile centre */
export function buildTile(tile: CityTile, ditches: number[] = [], ix = 0, iz = 0, bare: (x: number, z: number) => boolean = () => false, stops: readonly number[] = [], green: Greenery | null = null, trails: TrailGround | null = null, buses: readonly number[] = []): TileResult {
  const { heights } = tile;
  if (green) layFields(tile, green);
  const tileDecks = mendDecks(tile);
  const raster = new Uint8Array(N * N).fill(R_GRASS);
  const base = new Builder();
  const over = new Builder();
  // Water stays level: it lies on the lowest ground around, and banks rise out of it
  const level = lowest(heights);
  if (tile.uneven) fillUp(level, heights, tile.uneven);
  const drawn = tile.uneven ? sinkBanks(tile, heights, level, tile.uneven) : heights;
  base.heights = over.heights = drawn;
  if (tile.uneven) {
    base.uneven = over.uneven = tile.uneven;
    base.quay = over.quay = besideWater(tile);
  }
  const ditchList = Float32Array.from(ditches);
  const ditchGrid = bucket(ditchList, DITCH_SIZE, () => DITCH_HALF * 1.5, DITCH_CELLS);
  if (ditchList.length) base.ditches = over.ditches = { list: ditchList, ...ditchGrid };
  const under = underpassesOf(ix, iz);
  base.holes = over.holes = under.filter((u) => u.hole).map((u) => u.ring);
  base.style = PLAIN - LAYER.grass;
  const ground = hex(MEADOW);
  for (const [x0, z0, x1, z1] of tile.cells) {
    base.surface();
    base.drape(x0, z0, x0, z1, x1, z1, ground);
    base.drape(x0, z0, x1, z1, x1, z0, ground);
  }
  if (tile.base) base.skirt(ground);
  // Which ground area is on top, for what is laid over it once more
  const topArea = new Int16Array(N * N).fill(-1);
  // Paved from wall to wall under a house
  const tunnels = tunnelsOf(tile);
  for (const { covers } of tunnels.values()) for (const rings of covers) {
    const [outer, ...yards] = rings.map((r) => cropRing(r, HALF)).filter((r) => r.length >= 6);
    if (outer) tile.areas.push({ kind: AREA.built, rings: [outer, ...yards] });
  }
  for (const [k, a] of tile.areas.entries()) {
    const water = a.kind === AREA.water;
    if (water) over.heights = level;
    over.style = PLAIN - (a.fresh ? LAYER.fresh : AREA_LAYER[a.kind] ?? LAYER.none);
    over.quay = water ? null : base.quay;
    flat(over, a.rings, null, a.fresh ? FRESH_LOT : a.photo && a.kind !== AREA.wood ? photo565(a.photo) : AREA_COLOR[a.kind]);
    // It reaches a little under its banks, and lower: where one dips too early there would be a hole between the two
    if (water) over.raise = () => -0.3;
    if (water && tile.uneven) for (const r of a.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [x, z] = [(r[i] + r[j]) / 2, (r[i + 1] + r[j + 1]) / 2];
      if (tile.uneven[cellAt(x, HEIGHT_N - 1) * (HEIGHT_N - 1) + cellAt(z, HEIGHT_N - 1)]) ribbon(over, [r[j], r[j + 1], r[i], r[i + 1]], 0.8, AREA_COLOR[a.kind], false);
    }
    over.raise = null;
    over.style = PLAIN;
    over.heights = drawn;
    fillPolygon(raster, a.rings, AREA_RASTER[a.kind] ?? R_GRASS);
    fillPolygon(topArea, a.rings, k);
  }
  for (let i = 0; i < raster.length; i++) {
    if (raster[i] !== R_WATER) continue;
    const [x, z] = [(i % N) + 0.5 - HALF, Math.floor(i / N) + 0.5 - HALF];
    if (terrainAt(heights, x, z) - terrainAt(level, x, z) > 0.4) raster[i] = R_GRASS;
  }
  over.quay = null;
  // Trails lie on the fields; streams and streets cross them on top
  const trodden = trails && layTrails(over, raster, trails);
  // Kerbs go over the pavements and under all streets, so that side streets stay open. Where the pavement is raised (`drawRaised`), it hides them
  let painted = false;
  const drawKerbs = () => {
    painted = true;
    over.style = PLAIN - LAYER.kerb;
    for (const l of tile.lines) if (l.flags & L_KERB) ribbon(over, l.pts, widened(l, 0.5), KERB, false, 0, l.width / 2);
  };
  for (const l of tile.lines) {
    if (!painted && l.kind > LINE.cycleway) drawKerbs();
    if (l.kind === LINE.stream) { over.style = PLAIN - LAYER.water; ribbon(over, l.pts, l.width, AREA_COLOR[AREA.water], false); over.style = PLAIN; continue; }
    if (l.kind === LINE.rail || l.kind === LINE.tram) {
      if (l.kind === LINE.rail) { over.style = PLAIN - LAYER.track; ribbon(over, l.pts, l.width, BALLAST, false, 0, -1); over.style = PLAIN; paintLine(raster, l.pts, l.width / 2, R_GRAVEL); }
      continue; // the rails themselves go on top of the streets
    }
    const [color, layer] = lineLook(l);
    over.style = PLAIN - layer;
    ribbon(over, l.pts, widthOf(l), color, l.kind > LINE.cycleway, 0, layer === LAYER.walk ? -1 : l.kind > LINE.track ? l.width / 2 : 0);
    over.style = PLAIN;
    paintStreet(raster, l, 0, lineSurface(l));
  }
  for (const l of tile.lines) {
    if (l.kind === LINE.rail || l.kind === LINE.tram) for (const s of [-0.72, 0.72]) ribbon(over, l.pts, 0.12, RAIL, false, s);
  }
  over.style = PLAIN - LAYER.grain;
  const { zebras, deck: paintDeck } = paintMarkings(over, tile.lines, tileDecks, { edges, ribbon, ground: (x, z) => terrainAt(heights, x, z), paint: PAINT, iron: IRON, rim: IRON_RIM, stops, buses });
  over.style = PLAIN;

  const solid = new Builder();
  const walls: number[] = [];
  const wallY: number[] = [];
  const wall = (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => { walls.push(ax, az, bx, bz); wallY.push(lo, hi); };

  const deckList: number[] = [];
  /** Slope to the left of a stretch at a point of its deck */
  const across = (d: MendedDeck, i: number, at: number) => {
    if (!d.tilt) return 0;
    const [dx, dz] = [d.pts[i * 2] - d.pts[i * 2 - 2], d.pts[i * 2 + 1] - d.pts[i * 2 - 1]];
    return (d.tilt[at * 2 + 1] * dx - d.tilt[at * 2] * dz) / (Math.hypot(dx, dz) || 1);
  };
  for (const d of tileDecks) {
    for (let i = 1; i < d.y.length; i++) deckList.push(d.pts[i * 2 - 2], d.pts[i * 2 - 1], d.pts[i * 2], d.pts[i * 2 + 1], d.y[i - 1], d.y[i], halfOf(d, i), lineSurface(d) + (d.kind === LINE.rail || (d.kind >= LINE.path && d.kind <= LINE.cycleway) ? DECK_FOOT : 0) + (d.bank ? DECK_BANK : 0), across(d, i, i - 1), across(d, i, i));
    paintStreet(raster, d, 1, R_DECK, 'or');
  }
  // Floors of car parks: their model draws them
  for (const p of tile.plates ?? []) {
    deckList.push(p.ax, p.az, p.bx, p.bz, p.ya, p.yb, p.half, R_ASPHALT, 0, 0);
    paintLine(raster, [p.ax, p.az, p.bx, p.bz], p.half + 1, R_DECK, 'or');
  }
  drawUnderpass(solid, under, heights, wall);
  // As on a bridge: physics knows best what is there
  for (const u of under) if (!u.covered) fillPolygon(raster, [u.ring], R_ASPHALT | R_DECK);
  for (const r of tile.rails ?? []) wall(r.ax, r.az, r.bx, r.bz, r.lo, r.hi);
  const decks = new Float32Array(deckList);
  const deckGrid = bucket(decks, DECK_SIZE, (i) => decks[i + 6] + 1);
  const cellOf = (v: number) => Math.max(0, Math.min(WALL_CELLS - 1, Math.floor((v + HALF) / WALL_CELL)));
  const joins = (x: number, z: number, y: number) => {
    const c = cellOf(z) * WALL_CELLS + cellOf(x);
    for (let i = deckGrid.start[c]; i < deckGrid.start[c + 1]; i++) if (Math.abs(deckHeight(decks, deckGrid.items[i] * DECK_SIZE, x, z, 0.3) - y) < 0.9) return true;
    return false;
  };
  // Streets on the ground that run into an embankment, or along it at next to its height: no barrier across them
  const roads = tileDecks.length ? new Uint8Array(N * N) : null;
  if (roads) for (const l of tile.lines) if (l.kind >= LINE.service) paintStreet(roads, l, -0.3, 1);
  const open = (x: number, z: number, y: number, ex: number, ez: number) => {
    if (joins(x, z, y)) return true;
    for (const [px, pz] of [[x, z], [ex, ez]]) {
      if (Math.abs(px) < HALF && Math.abs(pz) < HALF && roads![Math.floor(pz + HALF) * N + Math.floor(px + HALF)] && y - terrainAt(heights, px, pz) < 1.3) return true;
    }
    return false;
  };
  // Streets and tracks: no bridge pillars on them
  const taken = tileDecks.some((d) => d.flags & L_BRIDGE) ? new Uint8Array(N * N) : null;
  if (taken) for (const l of tile.lines) if (l.kind >= LINE.service || l.kind === LINE.rail || l.kind === LINE.tram) paintLine(taken, l.pts, l.width / 2 + 0.5, 1);
  const footing = (x: number, z: number, dx: number, dz: number, reach: number, top: number): boolean => {
    for (let a = -1.5; a <= 1.5; a += 1.5) for (let k = 0, n = Math.ceil(reach + 1); k <= n * 2; k++) {
      const c = ((k - n) / n) * (reach + 1);
      const [px, pz] = [x + dx * a - dz * c, z + dz * a + dx * c];
      if (Math.abs(px) >= HALF || Math.abs(pz) >= HALF) return false; // the neighbour knows what is there
      const at = Math.floor(pz + HALF) * N + Math.floor(px + HALF);
      if (taken![at]) return false;
      if (!(raster[at] & R_DECK)) continue;
      const g = cellOf(pz) * WALL_CELLS + cellOf(px);
      for (let i = deckGrid.start[g]; i < deckGrid.start[g + 1]; i++) if (deckHeight(decks, deckGrid.items[i] * DECK_SIZE, px, pz, 0.5) < top - 1.5) return false;
    }
    return true;
  };
  // Streets, tracks, houses and water: no foot of an embankment on them
  const busy = tileDecks.some((d) => !(d.flags & L_BRIDGE)) ? new Uint8Array(N * N) : null;
  if (busy) {
    for (const a of tile.areas) if (a.kind === AREA.water) fillPolygon(busy, a.rings, 1);
    for (const h of tile.buildings) if (h.minHeight < 3) fillPolygon(busy, h.rings, 1);
    for (const l of [...tile.lines, ...tileDecks]) if (l.kind !== LINE.stream && !(l.flags & L_BRIDGE)) paintLine(busy, l.pts, l.width / 2, 1);
    for (const u of under) fillPolygon(busy, [u.ring], 1);
    for (const p of tile.plates ?? []) paintLine(busy, [p.ax, p.az, p.bx, p.bz], p.half, 1);
  }
  const room = (x: number, z: number, dx: number, dz: number, far: number): number => {
    for (let r = 1; r < far + 0.5; r += 0.5) {
      const [px, pz] = [x + dx * r, z + dz * r];
      if (Math.abs(px) < HALF && Math.abs(pz) < HALF && busy![Math.floor(pz + HALF) * N + Math.floor(px + HALF)]) return Math.max(0, r - 1);
    }
    return far;
  };
  const endKey = (x: number, z: number) => Math.round(x * 5) * 65536 + Math.round(z * 5);
  const ends = new Set(tileDecks.filter((d) => d.flags & L_BRIDGE).flatMap((d) => [endKey(d.pts[0], d.pts[1]), endKey(d.pts[d.pts.length - 2], d.pts[d.pts.length - 1])]));
  for (const d of tileDecks) drawDeck(solid, d, heights, footing, open, wall, tile.spans ?? [], room, (x, z) => ends.has(endKey(x, z)), paintDeck);

  // The street may run on an embankment there, never on a bridge
  const street = (x: number, z: number) => {
    const ground = terrainAt(heights, x, z);
    let y = ground;
    const c = cellOf(z) * WALL_CELLS + cellOf(x);
    for (let i = deckGrid.start[c]; i < deckGrid.start[c + 1]; i++) { const h = deckHeight(decks, deckGrid.items[i] * DECK_SIZE, x, z, 0.3); if (h > y && h < ground + 2.5) y = h; }
    return y;
  };
  const tileBumps = trails ? [...tile.bumps, ...trails.waves] : tile.bumps;
  const bumps = new Float32Array(tileBumps.length * BUMP_SIZE);
  tileBumps.forEach((q, k) => {
    bumps.set([q.x, q.z, Math.cos(q.dir), Math.sin(q.dir), q.half, q.length, q.kind, street(q.x, q.z)], k * BUMP_SIZE);
    const reach = Math.ceil(Math.hypot(q.half, q.length / 2)) + 1;
    for (let v = Math.max(0, Math.floor(q.z + HALF) - reach); v <= Math.min(N - 1, Math.floor(q.z + HALF) + reach); v++) {
      for (let u = Math.max(0, Math.floor(q.x + HALF) - reach); u <= Math.min(N - 1, Math.floor(q.x + HALF) + reach); u++) raster[v * N + u] |= R_BUMP;
    }
    if (Math.abs(q.x) > HALF || Math.abs(q.z) > HALF) return; // the neighbour's
    let zebra = false;
    for (let m = 0; m < zebras.length; m += 2) if (Math.hypot(zebras[m] - q.x, zebras[m + 1] - q.z) < 4) zebra = true;
    drawBump(solid, bumps, k * BUMP_SIZE, street, zebra);
  });

  // Raised pavements lie over everything painted so far. Bridges and the hall's own map stay as they are
  const areaAt = (x: number, z: number) => (Math.abs(x) < HALF && Math.abs(z) < HALF ? topArea[Math.floor(z + HALF) * N + Math.floor(x + HALF)] : -1);
  const kerbs = raisePavements(tile, edges, (x, z) => {
    if (Math.abs(x) >= HALF || Math.abs(z) >= HALF) return false;
    return (raster[Math.floor(z + HALF) * N + Math.floor(x + HALF)] & R_DECK) !== 0 || !tile.cells.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  }, areaAt);
  const kerbGrid = bucket(kerbs, KERB_SIZE, (i) => Math.max(kerbs[i + 8], kerbs[i + 9]) + KERB_BACK + 0.5, KERB_CELLS);
  drawRaised(over, tile, kerbs, kerbGrid, areaAt, ground);

  for (const h of tile.buildings) {
    if (h.flags & (B_RAISED | B_SHELL) || h.part?.upper) continue;
    fillPolygon(raster, h.rings, R_BUILDING, true);
    for (const ring of h.rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        let s = 0;
        const add = (a: number, b: number) => {
          if (b - a > 0.05) wall(ax + ((bx - ax) * a) / len, az + ((bz - az) * a) / len, ax + ((bx - ax) * b) / len, az + ((bz - az) * b) / len, -1000, h.ground + h.height);
        };
        for (const [g0, g1] of openings(tile, ax, az, bx, bz, len)) { add(s, g0); s = g1; }
        add(s, len);
      }
    }
    for (const [ax, az, bx, bz] of tunnels.get(h)?.sides ?? []) wall(ax, az, bx, bz, -1000, h.ground + h.height);
  }
  // Drawn once all outlines are in the raster: facades depend on what is next to them
  let count = 0;
  balconies = 0;
  resetRoofs();
  const outlines = tile.buildings.filter((h) => h.flags & B_HIDDEN);
  for (const h of tile.buildings) {
    if (h.flags & B_HIDDEN) continue;
    count++;
    const r = h.rings[0];
    // A sizeable part without a type of its own looks like the building it belongs to
    const whole = h.kind === BUILDING.plain && h.flags & B_SHELL && !(h.flags & B_PYRAMID) && h.height - h.minHeight > 5 && Math.abs(signedArea(r)) > 50
      ? outlines.find((o) => inRing((r[0] + r[2] + r[4]) / 3, (r[1] + r[3] + r[5]) / 3, o.rings[0])) : undefined;
    // Towers and halls of a town hall or a station are no office floors: they stay plain
    drawBuilding(solid, tile, whole && whole.kind !== BUILDING.public ? { ...h, kind: whole.kind, variant: whole.variant } : h, raster, tunnels.get(h), archOf(h, tunnels.get(h), street));
  }
  for (const p of tile.passages) paintLine(raster, p.pts, p.half + 0.5, R_BUILDING, 'clear');

  const surfaceAt = (x: number, z: number) => raster[Math.max(0, Math.min(N - 1, Math.floor(z + HALF))) * N + Math.max(0, Math.min(N - 1, Math.floor(x + HALF)))];
  /** Level of the lowest deck that passes over a point at height y */
  const above = (x: number, z: number, y: number) => {
    let best = Infinity;
    if (!(surfaceAt(x, z) & R_DECK)) return best;
    const c = cellOf(z) * WALL_CELLS + cellOf(x);
    for (let i = deckGrid.start[c]; i < deckGrid.start[c + 1]; i++) { const h = deckHeight(decks, deckGrid.items[i] * DECK_SIZE, x, z, 0.5); if (h > y + 2.5) best = Math.min(best, h - SLAB); }
    return best;
  };
  if (tile.lines.some((l) => l.kind === LINE.tram) || tile.decks.some((d) => d.kind === LINE.tram)) {
    // On lawns and pavements, off the zebras. The tracks themselves leave no trace in the raster
    const off = new Uint8Array(N * N);
    for (const l of tile.lines) if (l.kind === LINE.tram || l.kind === LINE.rail || l.kind >= LINE.track || l.flags & L_CROSSING) paintLine(off, l.pts, l.kind === LINE.tram ? 1.9 : l.width / 2 + 0.4, 1);
    const stands = new Set([R_GRASS, R_CONCRETE, R_PAVING, R_SIDEWALK, R_GRAVEL]);
    drawCatenary(solid, tile, {
      at: (x, z) => terrainAt(heights, x, z) + liftAt(kerbs, kerbGrid.start, kerbGrid.items, x, z),
      free: (x, z) => {
        for (const [a, b] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) {
          if (Math.abs(x + a) >= HALF || Math.abs(z + b) >= HALF) return false;
          const v = surfaceAt(x + a, z + b);
          if (v & (R_BUILDING | R_DECK | R_BUMP) || !stands.has(v & R_SURFACE) || off[Math.floor(z + b + HALF) * N + Math.floor(x + a + HALF)]) return false;
        }
        return !bare(x, z);
      },
      above, wall,
    });
  }

  // Grass alone: no path, house, bridge or raised pavement
  const lawn = (x: number, z: number) => surfaceAt(x, z) === R_GRASS && !bare(x, z) && !trodden?.[Math.floor(z + HALF) * N + Math.floor(x + HALF)] && ditchAt(ditchList, ditchGrid.start, ditchGrid.items, x, z) === 0;
  const kindAt = (x: number, z: number) => { const a = areaAt(x, z); return a < 0 ? -1 : tile.areas[a].kind; };
  // Squares and yards, but no street, car park or house
  const paved = (x: number, z: number) => {
    const [s, k] = [surfaceAt(x, z), kindAt(x, z)];
    return (s === R_PAVING || s === R_CONCRETE) && (k === AREA.plaza || k === AREA.built) && !bare(x, z);
  };
  const site = { tile, ix, iz, green, mountains: isInMountains((ix + 0.5) * TILE_SIZE, (iz + 0.5) * TILE_SIZE), lawn, paved, areaAt: kindAt };
  const spots = plantTrees(site, () => [...tile.trees, ...gardenTrees(tile, ix, iz, kindAt, lawn)]);
  const grown: number[] = [];
  for (let i = 0; i < spots.length; i += 4) {
    const [x, z, tall, kind] = [spots[i], spots[i + 1], spots[i + 2], spots[i + 3]];
    if (under.length && isUnderpassRamp(x + (ix + 0.5) * TILE_SIZE, z + (iz + 0.5) * TILE_SIZE, 1)) continue;
    // The ones the map has one by one are planted whatever lies there
    if (trodden && Math.abs(x) < HALF && Math.abs(z) < HALF && trodden[Math.floor(z + HALF) * N + Math.floor(x + HALF)]) continue;
    const y = terrainAt(heights, x, z) + liftAt(kerbs, kerbGrid.start, kerbGrid.items, x, z) - ditchAt(ditchList, ditchGrid.start, ditchGrid.items, x, z);
    grown.push(x, y, z, tall, kind);
    if (kind === TREE.bush) continue;
    const r = Math.min(0.4, 0.1 + tall * 0.013);
    wall(x - r, z, x + r, z, y - 1, y + 3);
    wall(x, z - r, x, z + r, y - 1, y + 3);
  }
  for (let i = 0; i < kerbs.length; i += KERB_SIZE) {
    const w = Math.max(kerbs[i + 8], kerbs[i + 9]) + KERB_BACK;
    const [mx, mz] = [((kerbs[i + 4] + kerbs[i + 6]) * w) / 4, ((kerbs[i + 5] + kerbs[i + 7]) * w) / 4];
    paintLine(raster, [kerbs[i] + mx, kerbs[i + 1] + mz, kerbs[i + 2] + mx, kerbs[i + 3] + mz], w / 2 + 1.1, R_KERB, 'or');
  }
  for (const u of under) paintLine(raster, [u.ax, u.az, u.bx, u.bz], u.half + 1, R_DECK, 'or');
  // Bare asphalt only: no building, bridge, kerb or bump about
  const parked = parkCars(tile, ix, iz, (x, z) => raster[Math.floor(z + HALF) * N + Math.floor(x + HALF)] === R_ASPHALT);
  paintWild(raster, tile.areas, topArea, tile.lines);
  // Neither grass nor crops on the trail itself: cityGrassAt
  if (trodden) for (let i = 0; i < raster.length; i++) if (trodden[i] === 2 && BARE.has(raster[i] & R_SURFACE)) raster[i] |= R_KERB;
  const wallGrid = bucket(walls, 4, () => 0);
  // Meshes are done; physics works with heights above the hall
  const lift = tile.base ?? 0;
  if (lift) {
    for (let i = 0; i < heights.length; i++) heights[i] += lift;
    for (let i = 0; i < wallY.length; i++) wallY[i] += lift;
    for (let i = 0; i < decks.length; i += DECK_SIZE) { decks[i + 4] += lift; decks[i + 5] += lift; }
    for (let i = 0; i < bumps.length; i += BUMP_SIZE) bumps[i + 7] += lift;
  }
  return {
    base: base.build()!, overlay: over.build(), buildings: solid.build(), trees: new Float32Array(grown), cover: coverOf(site, areaAt), raster, heights, lift,
    walls: new Float32Array(walls), wallY: new Float32Array(wallY), wallStart: wallGrid.start, wallItems: wallGrid.items,
    decks, deckStart: deckGrid.start, deckItems: deckGrid.items, bumps, kerbs, kerbStart: kerbGrid.start, kerbItems: kerbGrid.items, ditches: ditchList, ditchStart: ditchGrid.start, ditchItems: ditchGrid.items, buildingCount: count, parked,
    walks: site.mountains ? new Float32Array(0) : walksOf(tile, (x, z) => terrainAt(heights, x, z), lift),
  };
}
