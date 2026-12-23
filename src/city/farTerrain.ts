/**
 * The mountains in the distance: one light grid over a whole region, without collisions, seen beyond the tiles.
 * No dependencies and only erasable TypeScript: Node runs this file as is (scripts/city/far-terrain.mjs writes it).
 *
 * File: header, then per node int16 decimetres above `base`, then per node one byte of ground cover.
 */
export const COVER = { field: 0, meadow: 1, forest: 2, town: 3, water: 4 } as const;

export interface FarTerrain {
  /** Corner and spacing of the grid (hall coordinates, m), nodes along x and z */
  x0: number;
  z0: number;
  step: number;
  nx: number;
  nz: number;
  /** Metres above the yard of the hall, index ix * nz + iz */
  heights: Float32Array;
  cover: Uint8Array;
}

const MAGIC = 0x4654; // "TF"
const HEAD = 24;

export function encodeFar(t: FarTerrain): Uint8Array {
  const n = t.nx * t.nz;
  const out = new Uint8Array(HEAD + n * 3);
  const v = new DataView(out.buffer);
  let lo = Infinity;
  for (let i = 0; i < n; i++) lo = Math.min(lo, t.heights[i]);
  const base = Math.floor(lo);
  v.setUint16(0, MAGIC, true);
  v.setUint16(2, 1, true);
  v.setInt32(4, t.x0, true);
  v.setInt32(8, t.z0, true);
  v.setInt32(12, base, true);
  v.setUint16(16, t.step, true);
  v.setUint16(18, t.nx, true);
  v.setUint16(20, t.nz, true);
  for (let i = 0; i < n; i++) v.setInt16(HEAD + i * 2, Math.round((t.heights[i] - base) * 10), true);
  out.set(t.cover, HEAD + n * 2);
  return out;
}

export function decodeFar(data: ArrayBuffer): FarTerrain {
  const v = new DataView(data);
  if (v.getUint16(0, true) !== MAGIC || v.getUint16(2, true) !== 1) throw new Error('not a far terrain');
  const base = v.getInt32(12, true);
  const nx = v.getUint16(18, true);
  const nz = v.getUint16(20, true);
  const heights = new Float32Array(nx * nz);
  for (let i = 0; i < heights.length; i++) heights[i] = base + v.getInt16(HEAD + i * 2, true) / 10;
  return { x0: v.getInt32(4, true), z0: v.getInt32(8, true), step: v.getUint16(16, true), nx, nz, heights, cover: new Uint8Array(data, HEAD + nx * nz * 2, nx * nz) };
}

export interface FarMesh {
  /** Add to the vertices: the middle of the grid */
  origin: [number, number, number];
  pos: Float32Array;
  normal: Int8Array;
  /** Linear RGB, 0..255 */
  color: Uint8Array;
  index: Uint32Array;
}

/** Treetops: the forest stands this much above the ground (m) */
const CANOPY = 14;
const LINEAR = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (h: string) => [0, 2, 4].map((o) => LINEAR(parseInt(h.slice(o, o + 2), 16) / 255) * 255);
const COLORS: Record<number, number[]> = {
  [COVER.field]: rgb('8b8558'), [COVER.meadow]: rgb('6f7a4e'), [COVER.forest]: rgb('3c4f2c'), [COVER.town]: rgb('8a8278'), [COVER.water]: rgb('3f5a5e'),
};

export function farMesh(t: FarTerrain): FarMesh {
  const { nx, nz, step, heights, cover } = t;
  const n = nx * nz;
  const origin: [number, number, number] = [t.x0 + ((nx - 1) * step) / 2, 0, t.z0 + ((nz - 1) * step) / 2];
  const pos = new Float32Array(n * 3);
  const normal = new Int8Array(n * 4);
  const color = new Uint8Array(n * 4);
  const top = (i: number, j: number) => {
    const o = Math.max(0, Math.min(nx - 1, i)) * nz + Math.max(0, Math.min(nz - 1, j));
    return heights[o] + (cover[o] === COVER.forest ? CANOPY : 0);
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const o = i * nz + j;
      pos[o * 3] = t.x0 + i * step - origin[0];
      pos[o * 3 + 1] = top(i, j);
      pos[o * 3 + 2] = t.z0 + j * step - origin[2];
      const dx = top(i - 1, j) - top(i + 1, j);
      const dz = top(i, j - 1) - top(i, j + 1);
      const l = Math.hypot(dx, dz, step * 2);
      normal[o * 4] = (dx / l) * 127;
      normal[o * 4 + 1] = ((step * 2) / l) * 127;
      normal[o * 4 + 2] = (dz / l) * 127;
      // A little uneven, so large woods do not look like a sheet
      const shade = 0.86 + 0.28 * Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1);
      for (let k = 0; k < 3; k++) color[o * 4 + k] = Math.min(255, COLORS[cover[o]][k] * shade);
      color[o * 4 + 3] = 255;
    }
  }
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let q = 0;
  for (let i = 0; i < nx - 1; i++) {
    for (let j = 0; j < nz - 1; j++) {
      const a = i * nz + j;
      index.set([a, a + 1, a + nz + 1, a, a + nz + 1, a + nz], q);
      q += 6;
    }
  }
  return { origin, pos, normal, color, index };
}
