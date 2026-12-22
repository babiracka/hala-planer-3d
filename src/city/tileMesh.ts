import { Earcut } from 'three/src/extras/Earcut.js';
import {
  AREA, B_GABLE, B_HIDDEN, B_PYRAMID, B_RAISED, B_SHELL, BUILDING, L_MARKED, L_ONEWAY, LINE, PAVE, TILE_SIZE,
  type CityTile, type Ring, type TileBuilding,
} from './tileFormat';

/**
 * City tile -> vertex arrays, 1 m surface raster and collision walls. Pure functions, run in the tile worker.
 *
 * Vertices are integers in steps of 2 cm from the tile centre (the meshes are scaled by MESH_STEP), so a tile
 * 20 km from the hall is as exact as one next to it: three.js combines tile and camera position in doubles.
 */
export const MESH_STEP = 0.02;
/** Texture coordinates are stored in 1/64 of a facade module */
export const UV_STEP = 1 / 64;
const MODULE_W = 3.2;
const MODULE_H = 3.1;
/** Clear height of archways */
const ARCH = 4;

/** Raster values: 0..6 = Surface enum of surfaces.ts, then water; the top bit marks buildings */
export const R_GRASS = 5;
export const R_WATER = 7;
export const R_BUILDING = 0x80;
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
  /** x, z, size per tree (m from the tile centre) */
  trees: Float32Array;
  raster: Uint8Array;
  /** ax, az, bx, bz per wall (m from the tile centre) */
  walls: Float32Array;
  /** CSR grid over the walls: WALL_CELLS² cells */
  wallStart: Uint32Array;
  wallItems: Uint16Array;
  buildingCount: number;
}

export const WALL_CELLS = 20;
export const WALL_CELL = TILE_SIZE / WALL_CELLS;
const HALF = TILE_SIZE / 2;

type RGB = readonly [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
const rgb565 = (v: number): RGB => [((v >> 11) & 31) * 8.2, ((v >> 5) & 63) * 4.05, (v & 31) * 8.2];

/** sRGB colours, matched by eye to aerial photos of Wrocław */
const GROUND = '6f7a4e';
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
/** Facades with windows; the rest is plain */
const GLAZED = new Set<number>([BUILDING.block, BUILDING.tenement, BUILDING.house, BUILDING.public, BUILDING.office]);

/** Growing vertex buffer */
class Builder {
  private cap = 4096;
  pos = new Int16Array(this.cap * 4);
  norm = new Int8Array(this.cap * 4);
  color = new Uint8Array(this.cap * 4);
  uv = new Int16Array(this.cap * 2);
  index: number[] = [];
  n = 0;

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
    this.color[i + 3] = 255;
    this.uv[this.n * 2] = u / UV_STEP;
    this.uv[this.n * 2 + 1] = v / UV_STEP;
    return this.n++;
  }

  ground(x: number, z: number, c: RGB): number {
    return this.vert(x, 0, z, 0, 1, 0, c, 1, x / GROUND_REPEAT, z / GROUND_REPEAT);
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

function signedArea(r: Ring): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}

/** Horizontal polygon with holes, facing up */
function flat(b: Builder, rings: Ring[], y: number, c: RGB): void {
  let pts = rings[0];
  let holes: number[] | undefined;
  if (rings.length > 1) {
    holes = [];
    pts = pts.slice();
    for (let i = 1; i < rings.length; i++) { holes.push(pts.length / 2); for (const v of rings[i]) pts.push(v); }
  }
  const tri = Earcut.triangulate(pts, holes as number[], 2);
  const at = b.n;
  for (let i = 0; i < pts.length; i += 2) { if (y === 0) b.ground(pts[i], pts[i + 1], c); else b.vert(pts[i], y, pts[i + 1], 0, 1, 0, c, 1); }
  for (let i = 0; i < tri.length; i += 3) {
    const [p, q, r] = [tri[i], tri[i + 1], tri[i + 2]];
    const cross = (pts[q * 2] - pts[p * 2]) * (pts[r * 2 + 1] - pts[p * 2 + 1]) - (pts[q * 2 + 1] - pts[p * 2 + 1]) * (pts[r * 2] - pts[p * 2]);
    if (cross > 0) b.index.push(at + p, at + r, at + q); else b.index.push(at + p, at + q, at + r);
  }
}

/** Strip along a line, with mitred joints and rounded ends */
function ribbon(b: Builder, p: Ring, width: number, c: RGB, caps: boolean, offset = 0): void {
  const n = p.length / 2;
  const half = width / 2;
  let prev = -1;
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
    const [ax, az] = [x - dz * (offset - half) * k, z + dx * (offset - half) * k];
    const [bx, bz] = [x - dz * (offset + half) * k, z + dx * (offset + half) * k];
    const at = b.ground(ax, az, c);
    b.ground(bx, bz, c);
    if (prev >= 0) b.quad(prev, prev + 1, at + 1, at);
    prev = at;
    if (caps && (i === 0 || i === n - 1)) {
      const s = i === 0 ? -1 : 1; // half octagon beyond the end closes the notches at junctions
      const m = b.ground(x + dx * s * half * 0.71 - dz * half * -0.71, z + dz * s * half * 0.71 + dx * half * -0.71, c);
      b.ground(x + dx * s * half, z + dz * s * half, c);
      b.ground(x + dx * s * half * 0.71 - dz * half * 0.71, z + dz * s * half * 0.71 + dx * half * 0.71, c);
      if (s > 0) b.index.push(at, at + 1, m + 2, at, m + 2, m + 1, at, m + 1, m);
      else b.index.push(at, m + 2, at + 1, at, m + 1, m + 2, at, m, m + 1);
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

function paintLine(out: Uint8Array, p: Ring, half: number, value: number, clear = false): void {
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
        if (clear) out[iz * N + ix] &= ~value;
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

function drawBuilding(b: Builder, tile: CityTile, h: TileBuilding): void {
  const wallSet = WALLS[h.kind] ?? WALLS[BUILDING.plain];
  const roofSet = ROOFS[h.kind] ?? ROOFS[BUILDING.plain];
  const wall = h.wall ? rgb565(h.wall) : wallSet[h.variant % wallSet.length];
  const roof = h.roof ? rgb565(h.roof) : roofSet[(h.variant >> 2) % roofSet.length];
  const glazed = GLAZED.has(h.kind);
  const y0 = h.minHeight;
  const y1 = h.height;
  const wallQuad = (ax: number, az: number, dx: number, dz: number, s0: number, s1: number, lo: number, hi: number, modules: number, len: number) => {
    if (s1 - s0 < 0.02 || hi - lo < 0.02) return;
    const [nx, nz] = [dz, -dx];
    const u0 = glazed ? (s0 / len) * modules : 0;
    const u1 = glazed ? (s1 / len) * modules : 0;
    const v = (y: number) => (glazed ? (y - y0) / MODULE_H : 0);
    const i = b.vert(ax + dx * s1, lo, az + dz * s1, nx, 0, nz, wall, 0.92, u1, v(lo));
    b.vert(ax + dx * s0, lo, az + dz * s0, nx, 0, nz, wall, 0.92, u0, v(lo));
    b.vert(ax + dx * s0, hi, az + dz * s0, nx, 0, nz, wall, 1, u0, v(hi));
    b.vert(ax + dx * s1, hi, az + dz * s1, nx, 0, nz, wall, 1, u1, v(hi));
    b.quad(i, i + 1, i + 2, i + 3);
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
      const modules = Math.max(len > 1.8 ? 1 : 0, Math.round(len / MODULE_W));
      const gaps = y0 < ARCH && !(h.flags & B_SHELL) ? openings(tile, ax, az, bx, bz, len) : [];
      let s = 0;
      for (const [g0, g1] of gaps) {
        wallQuad(ax, az, dx, dz, s, g0, y0, y1, modules, len);
        wallQuad(ax, az, dx, dz, g0, g1, Math.min(ARCH, y1 - 0.4), y1, modules, len);
        s = g1;
      }
      wallQuad(ax, az, dx, dz, s, len, y0, y1, modules, len);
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
    flat(b, h.rings, y1, roof);
  }
}

// --- the whole tile ---------------------------------------------------------
export function buildTile(tile: CityTile): TileResult {
  const raster = new Uint8Array(N * N).fill(R_GRASS);
  const base = new Builder();
  const over = new Builder();
  const ground = hex(GROUND);
  for (const [x0, z0, x1, z1] of tile.cells) {
    const i = base.ground(x0, z0, ground);
    base.ground(x0, z1, ground);
    base.ground(x1, z1, ground);
    base.ground(x1, z0, ground);
    base.quad(i, i + 1, i + 2, i + 3);
  }
  for (const a of tile.areas) {
    flat(over, a.rings, 0, AREA_COLOR[a.kind]);
    fillPolygon(raster, a.rings, AREA_RASTER[a.kind] ?? R_GRASS);
  }
  for (const l of tile.lines) {
    if (l.kind === LINE.stream) { ribbon(over, l.pts, l.width, AREA_COLOR[AREA.water], false); continue; }
    if (l.kind === LINE.rail || l.kind === LINE.tram) {
      if (l.kind === LINE.rail) { ribbon(over, l.pts, l.width, BALLAST, false); paintLine(raster, l.pts, l.width / 2, R_GRAVEL); }
      continue; // the rails themselves go on top of the streets
    }
    const narrow = l.kind <= LINE.cycleway;
    const color = l.kind === LINE.cycleway ? CYCLEWAY : l.kind === LINE.footway ? FOOTWAY : l.kind >= LINE.tertiary && l.pave === PAVE.asphalt ? MAIN_ROAD : PAVE_COLOR[l.pave];
    ribbon(over, l.pts, l.width, color, !narrow);
    paintLine(raster, l.pts, Math.max(0.75, l.width / 2), PAVE_RASTER[l.pave]);
  }
  for (const l of tile.lines) {
    if (l.kind === LINE.rail || l.kind === LINE.tram) for (const s of [-0.72, 0.72]) ribbon(over, l.pts, 0.12, RAIL, false, s);
    else if (l.flags & L_MARKED) dashes(over, l.pts, l.flags & L_ONEWAY ? 2 : 4, l.flags & L_ONEWAY ? 6 : 8, 0.16);
  }

  const solid = new Builder();
  const walls: number[] = [];
  let count = 0;
  for (const h of tile.buildings) {
    if (!(h.flags & B_HIDDEN)) { drawBuilding(solid, tile, h); count++; }
    if (h.flags & (B_RAISED | B_SHELL)) continue;
    fillPolygon(raster, h.rings, R_BUILDING, true);
    for (const ring of h.rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ax, az, bx, bz] = [ring[j], ring[j + 1], ring[i], ring[i + 1]];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        let s = 0;
        const add = (a: number, b: number) => {
          if (b - a > 0.05) walls.push(ax + ((bx - ax) * a) / len, az + ((bz - az) * a) / len, ax + ((bx - ax) * b) / len, az + ((bz - az) * b) / len);
        };
        for (const [g0, g1] of openings(tile, ax, az, bx, bz, len)) { add(s, g0); s = g1; }
        add(s, len);
      }
    }
  }
  for (const p of tile.passages) paintLine(raster, p.pts, p.half + 0.5, R_BUILDING, true);

  const trees = new Float32Array((tile.trees.length / 2) * 3);
  for (let i = 0; i < tile.trees.length; i += 2) {
    const [x, z] = [tile.trees[i], tile.trees[i + 1]];
    trees.set([x, z, 0.75 + (Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 0.6], (i / 2) * 3);
    walls.push(x - 0.22, z, x + 0.22, z, x, z - 0.22, x, z + 0.22);
  }

  // Wall grid: every wall is listed in all cells its box touches
  const cells: number[][] = Array.from({ length: WALL_CELLS * WALL_CELLS }, () => []);
  const at = (v: number) => Math.max(0, Math.min(WALL_CELLS - 1, Math.floor((v + HALF) / WALL_CELL)));
  for (let i = 0; i < walls.length / 4; i++) {
    const [ax, az, bx, bz] = [walls[i * 4], walls[i * 4 + 1], walls[i * 4 + 2], walls[i * 4 + 3]];
    if (Math.max(ax, bx) < -HALF || Math.min(ax, bx) > HALF || Math.max(az, bz) < -HALF || Math.min(az, bz) > HALF) continue;
    for (let cz = at(Math.min(az, bz)); cz <= at(Math.max(az, bz)); cz++) for (let cx = at(Math.min(ax, bx)); cx <= at(Math.max(ax, bx)); cx++) cells[cz * WALL_CELLS + cx].push(i);
  }
  const wallStart = new Uint32Array(cells.length + 1);
  cells.forEach((c, i) => (wallStart[i + 1] = wallStart[i] + c.length));
  return {
    base: base.build()!, overlay: over.build(), buildings: solid.build(), trees, raster,
    walls: new Float32Array(walls), wallStart, wallItems: Uint16Array.from(cells.flat()), buildingCount: count,
  };
}
