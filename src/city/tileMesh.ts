import { Earcut } from 'three/src/extras/Earcut.js';
import {
  AREA, B_GABLE, B_HIDDEN, B_PYRAMID, B_RAISED, B_SHELL, BUILDING, HEIGHT_N, HEIGHT_STEP, L_BRIDGE, L_MARKED, L_ONEWAY, LINE, PAVE, TILE_SIZE,
  type CityTile, type Ring, type TileBuilding, type TileDeck, type TileLine,
} from './tileFormat';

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
export const GROUND = { shops: 0, tenement: 1, block: 2, lobby: 3, public: 4, house: 5, hall: 6, garage: 7, back: 8 } as const;
export const FLOOR_LAYERS = Object.keys(FLOOR).length;
/** Alpha of the vertex colour names the facade: floor layer * 16 + ground layer, or this for none */
export const PLAIN = 255;
const facade = (floor: number, ground: number) => floor * 16 + ground;
/** Clear height of archways */
const ARCH = 4;

/** Raster values: 0..6 = Surface enum of surfaces.ts, then water; the top bits mark buildings and decks above */
export const R_GRASS = 5;
export const R_WATER = 7;
export const R_BUILDING = 0x80;
export const R_DECK = 0x40;
const [R_CONCRETE, R_ASPHALT, R_PAVING, R_GRAVEL] = [1, 2, 3, 4];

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
  /** x, y, z, size per tree (m from the tile centre) */
  trees: Float32Array;
  raster: Uint8Array;
  /** ax, az, bx, bz per wall (m from the tile centre) */
  walls: Float32Array;
  /** Lowest and highest point per wall (m) */
  wallY: Float32Array;
  /** CSR grid over the walls: WALL_CELLS² cells */
  wallStart: Uint32Array;
  wallItems: Uint16Array;
  /** DECK_SIZE numbers per stretch of bridge or embankment: ax, az, bx, bz, ya, yb, half width, surface */
  decks: Float32Array;
  deckStart: Uint32Array;
  deckItems: Uint16Array;
  /** Terrain grid, see tileFormat.ts */
  heights: Float32Array;
  buildingCount: number;
}

export const DECK_SIZE = 8;
export const WALL_CELLS = 20;
export const WALL_CELL = TILE_SIZE / WALL_CELLS;
const HALF = TILE_SIZE / 2;

/** Height of the terrain grid at a point (m from the tile centre); outside the tile: of its edge */
export function terrainAt(h: Float32Array, x: number, z: number): number {
  const u = Math.max(0, Math.min(HEIGHT_N - 1, (x + HALF) / HEIGHT_STEP));
  const v = Math.max(0, Math.min(HEIGHT_N - 1, (z + HALF) / HEIGHT_STEP));
  const i = Math.min(HEIGHT_N - 2, Math.floor(u));
  const j = Math.min(HEIGHT_N - 2, Math.floor(v));
  const fu = u - i;
  const fv = v - j;
  const at = i * HEIGHT_N + j;
  const p = h[at];
  const s = h[at + HEIGHT_N + 1];
  if (fu > fv) { const q = h[at + HEIGHT_N]; return p + (q - p) * fu + (s - q) * fv; }
  const r = h[at + 1];
  return p + (r - p) * fv + (s - r) * fu;
}

type RGB = readonly [number, number, number];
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
  [AREA.park]: hex('62753f'), [AREA.grass]: hex('6b7d45'), [AREA.scrub]: hex('55683a'), [AREA.wood]: hex('43572f'),
  [AREA.sand]: hex('b0a27f'), [AREA.pitch]: hex('5f8a4a'), [AREA.parking]: hex('77787a'), [AREA.plaza]: hex('a39d92'),
  [AREA.water]: hex('3f5a5e'), [AREA.bridge]: hex('96938c'),
};
const AREA_RASTER: Record<number, number> = {
  [AREA.built]: R_CONCRETE, [AREA.sand]: R_GRAVEL, [AREA.parking]: R_ASPHALT, [AREA.plaza]: R_PAVING,
  [AREA.water]: R_WATER, [AREA.bridge]: R_CONCRETE,
};
const PAVE_RASTER: Record<number, number> = {
  [PAVE.asphalt]: R_ASPHALT, [PAVE.concrete]: R_CONCRETE, [PAVE.setts]: R_PAVING, [PAVE.gravel]: R_GRAVEL,
};
const PAVE_COLOR: Record<number, RGB> = {
  [PAVE.asphalt]: hex('5d5e62'), [PAVE.concrete]: hex('8e8c87'), [PAVE.setts]: hex('86807a'), [PAVE.gravel]: hex('9a8c70'),
};
const MAIN_ROAD = hex('505156');
const FOOTWAY = hex('9d9890');
const CYCLEWAY = hex('8a5f55');
const BALLAST = hex('7a7067');
const RAIL = hex('4a4544');
const PAINT = hex('d8d8d4');

const WALLS: Record<number, RGB[]> = {
  [BUILDING.block]: ['e6e0d2', 'd9d3c6', 'e8d9b8', 'd3dbd9', 'e3cfc0', 'dedede'].map(hex),
  [BUILDING.tenement]: ['d9c7a0', 'c9ab84', 'd8b9a0', 'c4b8a4', 'b98f74', 'dfd3b6', 'a9b3a2'].map(hex),
  [BUILDING.house]: ['ece6da', 'e2d6bd', 'd9d2c6', 'e9dcc4', 'cfc4b4'].map(hex),
  [BUILDING.industrial]: ['c3c8cc', 'b4bac0', 'd0cfc8', 'a8b0b4'].map(hex),
  [BUILDING.garage]: ['bdb6aa', 'a89f92', 'c9c3b6'].map(hex),
  [BUILDING.public]: ['d8cdb8', 'c98f6e', 'dcd6c8', 'c7bda9'].map(hex),
  [BUILDING.office]: ['8ea3ad', 'a9b5ba', 'c4c6c4', '7f939e'].map(hex),
  [BUILDING.church]: ['a3634a', 'b0775a', 'd6c8ac'].map(hex),
  [BUILDING.plain]: ['c9bfae'].map(hex),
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
/** Size of one repeat of the ground's noise texture (m) */
const GROUND_REPEAT = 10;

/** Growing vertex buffer */
class Builder {
  private cap = 4096;
  pos = new Int16Array(this.cap * 4);
  norm = new Int8Array(this.cap * 4);
  color = new Uint8Array(this.cap * 4);
  uv = new Int16Array(this.cap * 2);
  index: number[] = [];
  n = 0;
  /** Facade of the vertices to come */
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
  private seen = new Int32Array(8192).fill(-1);
  private from = 0;
  private a = new Float64Array(32);
  private b = new Float64Array(32);
  private c = new Float64Array(32);
  private d = new Float64Array(32);

  /** Starts a new surface: its pieces share vertices */
  surface(): void { this.from = this.n; }

  /** Vertex on the terrain, shared within the surface */
  private ground(x: number, z: number, c: RGB): number {
    const px = Math.round(x / MESH_STEP);
    const pz = Math.round(z / MESH_STEP);
    const slot = (Math.imul(px, 73856093) ^ Math.imul(pz, 19349663)) & 8191;
    const old = this.seen[slot];
    if (old >= this.from && old < this.n && this.pos[old * 4] === px && this.pos[old * 4 + 2] === pz) return old;
    const h = this.heights;
    const gx = (terrainAt(h, x + 10, z) - terrainAt(h, x - 10, z)) / 20;
    const gz = (terrainAt(h, x, z + 10) - terrainAt(h, x, z - 10)) / 20;
    const l = Math.hypot(gx, 1, gz);
    return (this.seen[slot] = this.vert(x, terrainAt(h, x, z), z, -gx / l, 1 / l, -gz / l, c, 1, x / GROUND_REPEAT, z / GROUND_REPEAT));
  }

  /** Triangle laid on the terrain: cut along the grid, and to the tile */
  drape(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, color: RGB): void {
    const turn = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(turn) < 1e-5) return;
    if (turn > 0) [bx, bz, cx, cz] = [cx, cz, bx, bz];
    const S = HEIGHT_STEP;
    const last = HEIGHT_N - 2;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + HALF) / S));
    const i1 = Math.min(last, Math.floor((Math.max(ax, bx, cx) + HALF - 1e-6) / S));
    const { a } = this;
    a[0] = ax; a[1] = az; a[2] = bx; a[3] = bz; a[4] = cx; a[5] = cz;
    for (let i = i0; i <= i1; i++) {
      const x0 = i * S - HALF;
      let n = clip(a, 3, 1, 0, -x0, this.b);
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
        this.fan(clip(this.d, m, 1, -1, z0 - x0, this.b), color);
        this.fan(clip(this.d, m, -1, 1, x0 - z0, this.b), color);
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
function clip(src: Float64Array, n: number, a: number, b: number, c: number, out: Float64Array): number {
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

/** Polygon with holes, facing up: level at height y, or lying on the terrain (null) */
function flat(b: Builder, rings: Ring[], y: number | null, c: RGB): void {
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
  for (let i = 0; i < pts.length; i += 2) b.vert(pts[i], y, pts[i + 1], 0, 1, 0, c, 1);
  for (let i = 0; i < tri.length; i += 3) {
    const [p, q, r] = [tri[i], tri[i + 1], tri[i + 2]];
    const cross = (pts[q * 2] - pts[p * 2]) * (pts[r * 2 + 1] - pts[p * 2 + 1]) - (pts[q * 2 + 1] - pts[p * 2 + 1]) * (pts[r * 2] - pts[p * 2]);
    if (cross > 0) b.index.push(at + p, at + r, at + q); else b.index.push(at + p, at + q, at + r);
  }
}

/** Both edges of a strip along a line, with mitred joints: ax, az, bx, bz, dx, dz per point */
function edges(p: Ring, width: number, offset: number): number[] {
  const n = p.length / 2;
  const half = width / 2;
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
    out.push(x - dz * (offset - half) * k, z + dx * (offset - half) * k, x - dz * (offset + half) * k, z + dx * (offset + half) * k, dx, dz);
  }
  return out;
}

/** Strip along a line, lying on the terrain, with rounded ends */
function ribbon(b: Builder, p: Ring, width: number, c: RGB, caps: boolean, offset = 0): void {
  const e = edges(p, width, offset);
  const last = e.length - 6;
  const half = width / 2;
  b.surface();
  for (let i = 0; i <= last; i += 6) {
    if (i > 0) {
      b.drape(e[i - 6], e[i - 5], e[i - 4], e[i - 3], e[i + 2], e[i + 3], c);
      b.drape(e[i - 6], e[i - 5], e[i + 2], e[i + 3], e[i], e[i + 1], c);
    }
    if (caps && (i === 0 || i === last)) {
      const [dx, dz] = i === 0 ? [-e[4], -e[5]] : [e[i + 4], e[i + 5]]; // half octagon beyond the end closes the notches at junctions
      const [x, z] = [p[i / 3], p[i / 3 + 1]];
      const r = half * 0.71;
      const q = [e[i], e[i + 1], x + dx * r, z + dz * r, x + dx * half, z + dz * half, x + dx * r, z + dz * r, e[i + 2], e[i + 3]];
      const [sx, sz] = [((e[i] - x) / half) * r, ((e[i + 1] - z) / half) * r];
      q[2] += sx; q[3] += sz; q[6] -= sx; q[7] -= sz;
      for (let k = 2; k < 8; k += 2) b.drape(q[0], q[1], q[k], q[k + 1], q[k + 2], q[k + 3], c);
    }
  }
}

/** Dashed line down the middle of a road; only dashes whose middle lies in this tile */
function dashes(b: Builder, p: Ring, on: number, gap: number, width: number): void {
  let left = gap;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    if (len < 0.01) continue;
    const dx = (p[i + 2] - p[i]) / len;
    const dz = (p[i + 3] - p[i + 1]) / len;
    let s = left;
    for (; s + on <= len; s += on + gap) {
      const x = p[i] + dx * (s + on / 2);
      const z = p[i + 1] + dz * (s + on / 2);
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
      ribbon(b, [x - (dx * on) / 2, z - (dz * on) / 2, x + (dx * on) / 2, z + (dz * on) / 2], width, PAINT, false);
    }
    left = Math.max(0, s - len);
  }
}

// --- raster -----------------------------------------------------------------
const N = TILE_SIZE;

function fillPolygon(out: Uint8Array, rings: Ring[], value: number, or = false): void {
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
    if ((v & 7) === R_ASPHALT || (v & 7) === R_PAVING) return Side.street;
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
    case BUILDING.garage: return { ...same(FLOOR.hall, GROUND.garage, 3, 3), backFloor: -1 };
    case BUILDING.public: return same(FLOOR.public, GROUND.public, 3.2, 3.6);
    case BUILDING.office: return same(variant % 2 ? FLOOR.strip : FLOOR.curtain, GROUND.lobby, 3.2, 3.6);
    case BUILDING.church: return same(FLOOR.church, GROUND.back, 5, 9);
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
function steepRoof(b: Builder, ring: Ring, flip: boolean, party: boolean[], y: number, run: number, rise: number, roof: RGB, wall: RGB): boolean {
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
    const v = b.vert(bx, y, bz, nx, ny, nz, c, 1);
    b.vert(w.ax, y, w.az, nx, ny, nz, c, 1);
    b.vert(top[i * 2], y + rise, top[i * 2 + 1], nx, ny, nz, c, 1);
    b.vert(top[j * 2], y + rise, top[j * 2 + 1], nx, ny, nz, c, 1);
    b.quad(v, v + 1, v + 2, v + 3);
  }
  flat(b, [top], y + rise, roof);
  return true;
}

function drawBuilding(b: Builder, tile: CityTile, h: TileBuilding, raster: Uint8Array): void {
  let kind = h.kind;
  const photo = h.photo ? photo565(h.photo) : null;
  const outline = h.rings[0];
  // Long, thin and mapped in one piece, not under red tiles: a post-war block between the old houses
  if (kind === BUILDING.tenement && h.height > 12 && outline.length <= 20 && !(photo && isRed(photo))) {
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
  const arch = h.ground + ARCH;
  // Whole storeys; a part that starts higher up has no ground floor
  const foot = h.ground + h.minHeight;
  const storeys = look ? Math.max(1, Math.round((y1 - foot) / look.h)) : 1;
  const storey = (y1 - foot) / storeys;
  const v0 = h.minHeight > 2 ? 1 : 0;
  const party: boolean[] = [];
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
      const modules = Math.round(len / (look?.w ?? MODULE_W)) || (len > 1.8 ? 1 : 0);
      const front = side === Side.street;
      const [floor, ground] = look ? (front ? [look.floor, look.ground] : [look.backFloor, look.backGround]) : [-1, 0];
      b.style = side === Side.party || !modules || floor < 0 ? PLAIN : facade(floor, ground);
      const shift = ((h.variant + i * 7) % 60) * 4; // which windows are lit, and what is in them
      const gaps = y0 < arch && !(h.flags & B_SHELL) ? openings(tile, ax, az, bx, bz, len) : [];
      let s = 0;
      for (const [g0, g1] of gaps) {
        wallQuad(ax, az, dx, dz, s, g0, y0, y1, modules, len, shift);
        wallQuad(ax, az, dx, dz, g0, g1, Math.min(arch, y1 - 0.4), y1, modules, len, shift);
        s = g1;
      }
      wallQuad(ax, az, dx, dz, s, len, y0, y1, modules, len, shift);
      b.style = PLAIN;
      if (front && len > 3 && h.height > 8 && (kind === BUILDING.tenement || kind === BUILDING.public)) ledge(ax, az, dx, dz, 0, len, y1 - 0.4, y1 + 0.05, 0.35, wall, false);
      // Balconies on the sunny side (+x is south), where the texture has their doors
      if (kind === BUILDING.block && k === 0 && side !== Side.party && len > 14 && dz - dx * 0.6 > 0 && storeys > 2) {
        const m = len / modules;
        for (let q = 1; q < modules; q += 4) for (let f = 1; f < storeys && balconies < MAX_BALCONIES; f++, balconies++) {
          ledge(ax, az, dx, dz, (q + 0.06) * m, (q + 0.94) * m, foot + f * storey - 0.12, foot + f * storey + 0.95, 1.1, BALCONIES[h.variant % BALCONIES.length], true);
        }
      }
    }
  });
  const r = h.rings[0];
  if (h.flags & B_GABLE && r.length === 8) {
    const long = Math.hypot(r[2] - r[0], r[3] - r[1]) >= Math.hypot(r[4] - r[2], r[5] - r[3]);
    const p = long ? r : [r[2], r[3], r[4], r[5], r[6], r[7], r[0], r[1]];
    // Ridge between the middles of the two short sides: p1-p2 and p3-p0
    const m = [(p[6] + p[0]) / 2, (p[7] + p[1]) / 2, (p[2] + p[4]) / 2, (p[3] + p[5]) / 2];
    const top = y1 + h.roofHeight;
    const face = (pts: number[], c: RGB, shade: number) => {
      // pts: x, y, z ...; orient outwards, away from the middle of the house
      const [ux, uy, uz] = [pts[3] - pts[0], pts[4] - pts[1], pts[5] - pts[2]];
      const [vx, vy, vz] = [pts[6] - pts[0], pts[7] - pts[1], pts[8] - pts[2]];
      let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const out = nx * (pts[0] - (m[0] + m[2]) / 2) + ny * 1 + nz * (pts[2] - (m[1] + m[3]) / 2) > 0;
      const s = out ? 1 : -1;
      const at = b.n;
      for (let i = 0; i < pts.length; i += 3) b.vert(pts[i], pts[i + 1], pts[i + 2], nx * s, ny * s, nz * s, c, shade);
      for (let i = 1; i < pts.length / 3 - 1; i++) if (out) b.index.push(at, at + i, at + i + 1); else b.index.push(at, at + i + 1, at + i);
    };
    face([p[0], y1, p[1], p[2], y1, p[3], m[2], top, m[3], m[0], top, m[1]], roof, 1);
    face([p[4], y1, p[5], p[6], y1, p[7], m[0], top, m[1], m[2], top, m[3]], roof, 1);
    face([p[2], y1, p[3], p[4], y1, p[5], m[2], top, m[3]], wall, 1);
    face([p[6], y1, p[7], p[0], y1, p[1], m[0], top, m[1]], wall, 1);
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
    const steep = kind === BUILDING.tenement && isRed(roof) && h.rings.length === 1 && !(h.flags & (B_RAISED | B_SHELL));
    const turn = signedArea(r) <= 0;
    if (steep) for (const [run, rise] of [[2.6, 3.4], [1.3, 1.9]]) if (steepRoof(b, r, turn, party, y1, run, rise, roof, wall)) return;
    flat(b, h.rings, y1, roof);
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
const SLAB = 0.9;
/** A drop higher than this off the edge of a deck gets a barrier (m) */
const DROP = 0.4;

const lineColor = (l: TileLine): RGB =>
  l.kind === LINE.rail ? BALLAST : l.kind === LINE.tram ? MAIN_ROAD
    : l.kind === LINE.cycleway ? CYCLEWAY : l.kind === LINE.footway ? FOOTWAY : l.kind >= LINE.tertiary && l.pave === PAVE.asphalt ? MAIN_ROAD : PAVE_COLOR[l.pave];

/** How far off its axis the last `deckHeight` hit was, 0..1 of the half width */
export let deckOffset = 0;

/** Height of the deck stretch at `i` under a point widened by `pad`, or NaN if the point is not on it */
export function deckHeight(d: Float32Array, i: number, x: number, z: number, pad: number): number {
  const ax = d[i];
  const az = d[i + 1];
  const dx = d[i + 2] - ax;
  const dz = d[i + 3] - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
  const ex = x - ax - t * dx;
  const ez = z - az - t * dz;
  const r = d[i + 6] + pad;
  const e2 = ex * ex + ez * ez;
  if (e2 > r * r) return NaN;
  deckOffset = Math.sqrt(e2) / r;
  return d[i + 4] + (d[i + 5] - d[i + 4]) * t;
}

/** Lists boxes (4 numbers of every `size`) in the cells of a WALL_CELLS grid they touch */
function bucket(items: ArrayLike<number>, size: number, pad: (i: number) => number): { start: Uint32Array; items: Uint16Array } {
  const cells: number[][] = Array.from({ length: WALL_CELLS * WALL_CELLS }, () => []);
  const at = (v: number) => Math.max(0, Math.min(WALL_CELLS - 1, Math.floor((v + HALF) / WALL_CELL)));
  for (let i = 0; i < items.length / size; i++) {
    const o = i * size;
    const r = pad(o);
    const [x0, x1] = [Math.min(items[o], items[o + 2]) - r, Math.max(items[o], items[o + 2]) + r];
    const [z0, z1] = [Math.min(items[o + 1], items[o + 3]) - r, Math.max(items[o + 1], items[o + 3]) + r];
    if (x1 < -HALF || x0 > HALF || z1 < -HALF || z0 > HALF) continue;
    for (let cz = at(z0); cz <= at(z1); cz++) for (let cx = at(x0); cx <= at(x1); cx++) cells[cz * WALL_CELLS + cx].push(i);
  }
  const start = new Uint32Array(cells.length + 1);
  cells.forEach((c, i) => (start[i + 1] = start[i] + c.length));
  return { start, items: Uint16Array.from(cells.flat()) };
}

function drawDeck(b: Builder, d: TileDeck, heights: Float32Array, raster: Uint8Array, open: (x: number, z: number, y: number) => boolean, wall: (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => void): void {
  const e = edges(d.pts, d.width, 0);
  const bridge = (d.flags & L_BRIDGE) !== 0;
  const color = lineColor(d);
  const lift = d.kind * 0.003; // crossing decks: the bigger road on top
  const quad = (p: number[], nx: number, ny: number, nz: number, c: RGB, shade: number) => {
    const i = b.n;
    for (let k = 0; k < 12; k += 3) b.vert(p[k], p[k + 1], p[k + 2], nx, ny, nz, c, shade);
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
    quad([e[o], y0, e[o + 1], e[o + 2], y0, e[o + 3], e[q + 2], y1, e[q + 3], e[q], y1, e[q + 1]], 0, 1, 0, color, 1);
    if (bridge) quad([e[o + 2], y0 - SLAB, e[o + 3], e[o], y0 - SLAB, e[o + 1], e[q], y1 - SLAB, e[q + 1], e[q + 2], y1 - SLAB, e[q + 3]], 0, -1, 0, CONCRETE, 0.7);
    for (const side of [0, 2]) {
      const s = side ? 1 : -1;
      const [nx, nz] = [(-dz / len) * s, (dx / len) * s];
      const [ax, az, cx, cz] = [e[o + side], e[o + side + 1], e[q + side], e[q + side + 1]];
      // Seen from outside, whichever side it is
      const face = (loA: number, hiA: number, loB: number, hiB: number, c: RGB, shade: number, inward = false) => {
        const f = inward ? -1 : 1;
        const p = side === 0 !== inward ? [ax, loA, az, ax, hiA, az, cx, hiB, cz, cx, loB, cz] : [cx, loB, cz, cx, hiB, cz, ax, hiA, az, ax, loA, az];
        quad(p, nx * f, 0, nz * f, c, shade);
      };
      if (bridge) face(y0 - SLAB, y0, y1 - SLAB, y1, CONCRETE, 0.95);
      else face(Math.min(y0, terrainAt(heights, ax, az)) - 0.3, y0, Math.min(y1, terrainAt(heights, cx, cz)) - 0.3, y1, BANK, 0.95);
      // Barriers where there is something to fall off and nothing joins from the side
      const n = Math.max(1, Math.round(len / 3));
      let run = -1;
      for (let k = 0; k <= n; k++) {
        const t = (k + 0.5) / n;
        const [x, z, y] = [ax + (cx - ax) * t + nx * 0.6, az + (cz - az) * t + nz * 0.6, y0 + (y1 - y0) * t];
        const guard = k < n && y - terrainAt(heights, x, z) > DROP && !open(x, z, y);
        if (guard && run < 0) run = k;
        if (guard || run < 0) continue;
        const [t0, t1] = [run / n, k / n];
        const [ya, yb] = [y0 + (y1 - y0) * t0, y0 + (y1 - y0) * t1];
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
    // Pillars, off the streets and the water below
    sincePillar += len;
    const g = terrainAt(heights, mx, mz);
    if (!bridge || sincePillar < 24 || (y0 + y1) / 2 - g < 3.5) continue;
    const under = raster[Math.min(N - 1, Math.floor(mz + HALF)) * N + Math.min(N - 1, Math.floor(mx + HALF))] & 7;
    if (under === R_ASPHALT || under === R_PAVING) continue;
    sincePillar = 0;
    const [ux, uz] = [(dx / len) * 0.5, (dz / len) * 0.5];
    const [vx, vz] = [(-dz / len) * d.width * 0.32, (dx / len) * d.width * 0.32];
    const c = [[mx - ux - vx, mz - uz - vz], [mx + ux - vx, mz + uz - vz], [mx + ux + vx, mz + uz + vz], [mx - ux + vx, mz - uz + vz]];
    for (let k = 0; k < 4; k++) {
      const [p, r] = [c[k], c[(k + 1) % 4]];
      const l = Math.hypot(r[0] - p[0], r[1] - p[1]);
      quad([p[0], g - 0.5, p[1], p[0], (y0 + y1) / 2 - 0.5, p[1], r[0], (y0 + y1) / 2 - 0.5, r[1], r[0], g - 0.5, r[1]], (r[1] - p[1]) / l, 0, -(r[0] - p[0]) / l, CONCRETE, 0.9);
    }
  }
  // Rails and lane marks just above the deck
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
  else if (d.flags & L_MARKED) for (let i = 0; i < d.y.length - 1; i += 2) strip(i, i + 1, 0.16, 0, PAINT);
}

// --- the whole tile ---------------------------------------------------------
export function buildTile(tile: CityTile): TileResult {
  const { heights } = tile;
  const raster = new Uint8Array(N * N).fill(R_GRASS);
  const base = new Builder();
  const over = new Builder();
  base.heights = over.heights = heights;
  const ground = hex(MEADOW);
  for (const [x0, z0, x1, z1] of tile.cells) {
    base.surface();
    base.drape(x0, z0, x0, z1, x1, z1, ground);
    base.drape(x0, z0, x1, z1, x1, z0, ground);
  }
  // Water stays level: it lies on the lowest ground around, and banks rise out of it
  const level = heights.slice();
  for (let i = 0; i < HEIGHT_N; i++) {
    for (let j = 0; j < HEIGHT_N; j++) {
      let v = Infinity;
      for (let p = Math.max(0, i - 1); p <= Math.min(HEIGHT_N - 1, i + 1); p++) for (let q = Math.max(0, j - 1); q <= Math.min(HEIGHT_N - 1, j + 1); q++) v = Math.min(v, heights[p * HEIGHT_N + q]);
      level[i * HEIGHT_N + j] = v;
    }
  }
  for (const a of tile.areas) {
    const water = a.kind === AREA.water;
    if (water) over.heights = level;
    flat(over, a.rings, null, a.photo ? photo565(a.photo) : AREA_COLOR[a.kind]);
    over.heights = heights;
    fillPolygon(raster, a.rings, AREA_RASTER[a.kind] ?? R_GRASS);
  }
  for (let i = 0; i < raster.length; i++) {
    if (raster[i] !== R_WATER) continue;
    const [x, z] = [(i % N) + 0.5 - HALF, Math.floor(i / N) + 0.5 - HALF];
    if (terrainAt(heights, x, z) - terrainAt(level, x, z) > 0.4) raster[i] = R_GRASS;
  }
  for (const l of tile.lines) {
    if (l.kind === LINE.stream) { ribbon(over, l.pts, l.width, AREA_COLOR[AREA.water], false); continue; }
    if (l.kind === LINE.rail || l.kind === LINE.tram) {
      if (l.kind === LINE.rail) { ribbon(over, l.pts, l.width, BALLAST, false); paintLine(raster, l.pts, l.width / 2, R_GRAVEL); }
      continue; // the rails themselves go on top of the streets
    }
    ribbon(over, l.pts, l.width, lineColor(l), l.kind > LINE.cycleway);
    paintLine(raster, l.pts, Math.max(0.75, l.width / 2), PAVE_RASTER[l.pave]);
  }
  for (const l of tile.lines) {
    if (l.kind === LINE.rail || l.kind === LINE.tram) for (const s of [-0.72, 0.72]) ribbon(over, l.pts, 0.12, RAIL, false, s);
    else if (l.flags & L_MARKED) dashes(over, l.pts, l.flags & L_ONEWAY ? 2 : 4, l.flags & L_ONEWAY ? 6 : 8, 0.16);
  }

  const solid = new Builder();
  const walls: number[] = [];
  const wallY: number[] = [];
  const wall = (ax: number, az: number, bx: number, bz: number, lo: number, hi: number) => { walls.push(ax, az, bx, bz); wallY.push(lo, hi); };

  const deckList: number[] = [];
  for (const d of tile.decks) {
    for (let i = 1; i < d.y.length; i++) deckList.push(d.pts[i * 2 - 2], d.pts[i * 2 - 1], d.pts[i * 2], d.pts[i * 2 + 1], d.y[i - 1], d.y[i], d.width / 2, d.kind === LINE.rail ? R_GRAVEL : PAVE_RASTER[d.pave]);
    paintLine(raster, d.pts, d.width / 2 + 1, R_DECK, 'or');
  }
  const decks = new Float32Array(deckList);
  const deckGrid = bucket(decks, DECK_SIZE, (i) => decks[i + 6] + 1);
  const cellOf = (v: number) => Math.max(0, Math.min(WALL_CELLS - 1, Math.floor((v + HALF) / WALL_CELL)));
  const joins = (x: number, z: number, y: number) => {
    const c = cellOf(z) * WALL_CELLS + cellOf(x);
    for (let i = deckGrid.start[c]; i < deckGrid.start[c + 1]; i++) if (Math.abs(deckHeight(decks, deckGrid.items[i] * DECK_SIZE, x, z, 0.3) - y) < 0.9) return true;
    return false;
  };
  for (const d of tile.decks) drawDeck(solid, d, heights, raster, joins, wall);

  for (const h of tile.buildings) {
    if (h.flags & (B_RAISED | B_SHELL)) continue;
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
  }
  // Drawn once all outlines are in the raster: facades depend on what is next to them
  let count = 0;
  balconies = 0;
  const outlines = tile.buildings.filter((h) => h.flags & B_HIDDEN);
  for (const h of tile.buildings) {
    if (h.flags & B_HIDDEN) continue;
    count++;
    const r = h.rings[0];
    // A sizeable part without a type of its own looks like the building it belongs to
    const whole = h.kind === BUILDING.plain && h.flags & B_SHELL && !(h.flags & B_PYRAMID) && h.height - h.minHeight > 5 && Math.abs(signedArea(r)) > 50
      ? outlines.find((o) => inRing((r[0] + r[2] + r[4]) / 3, (r[1] + r[3] + r[5]) / 3, o.rings[0])) : undefined;
    // Towers and halls of a town hall or a station are no office floors: they stay plain
    drawBuilding(solid, tile, whole && whole.kind !== BUILDING.public ? { ...h, kind: whole.kind, variant: whole.variant } : h, raster);
  }
  for (const p of tile.passages) paintLine(raster, p.pts, p.half + 0.5, R_BUILDING, 'clear');

  const trees = new Float32Array(tile.trees.length * 2);
  for (let i = 0; i < tile.trees.length; i += 2) {
    const [x, z] = [tile.trees[i], tile.trees[i + 1]];
    const y = terrainAt(heights, x, z);
    trees.set([x, y, z, 0.75 + (Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 0.6], i * 2);
    wall(x - 0.22, z, x + 0.22, z, y - 1, y + 3);
    wall(x, z - 0.22, x, z + 0.22, y - 1, y + 3);
  }
  const wallGrid = bucket(walls, 4, () => 0);
  return {
    base: base.build()!, overlay: over.build(), buildings: solid.build(), trees, raster, heights,
    walls: new Float32Array(walls), wallY: new Float32Array(wallY), wallStart: wallGrid.start, wallItems: wallGrid.items,
    decks, deckStart: deckGrid.start, deckItems: deckGrid.items, buildingCount: count,
  };
}
