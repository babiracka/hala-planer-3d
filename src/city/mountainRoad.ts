/**
 * A road cut into a mountainside: one carriageway with banked bends, verges, ditches and slopes. Used by the
 * script that prepares it (scripts/city/mountain-road.mjs), by physics and by drawing, so all three share one
 * surface. No dependencies and only erasable TypeScript: Node runs this file as is.
 *
 * The road is a strip of cross-sections every ~3 m. Around it the terrain grid takes over: its nodes are moved by
 * `shape` (cutting, embankment) and its cells under the strip are sunk; the strip's outer edge lies on the grid.
 * Positions are hall coordinates in doubles, heights metres above the yard of the hall.
 */

/** Verge beside the asphalt (m) */
export const VERGE = 0.9;
/** Ditch, measured from the end of the verge: its bottom, its far lip, and its depth (m) */
export const DITCH = { bottom: 0.7, end: 1.5, depth: 0.4 } as const;
/** Rise per metre of cuttings and embankments */
export const CUT = 1 / 1.1;
export const FILL = 1 / 1.5;
/** How far the road reshapes the hillside (m from its axis) */
export const REACH = 32;

/** Surface of a stretch (numbers of the `Surface` enum in utils/surfaces.ts) */
export const ROAD_SURFACE = { asphalt: 2, setts: 7 } as const;

export const F_SETTS = 1;
/** Among houses: no ditch, narrow verge, level with the gardens */
export const F_VILLAGE = 2;
export const F_DITCH_L = 4;
export const F_DITCH_R = 8;
export const F_RAIL_L = 16;
export const F_RAIL_R = 32;
export const F_BRIDGE = 64;

export interface MountainRoad {
  n: number;
  /** Axis: x, z per section */
  xz: Float64Array;
  y: Float32Array;
  /** Rise to the right (seen along the road) per metre */
  bank: Float32Array;
  /** Half width of the asphalt */
  half: Float32Array;
  flags: Uint8Array;
  /** Outer edges per section, left then right: distance from the axis, height, and height half way up the slope */
  edge: Float32Array;
  edgeY: Float32Array;
  midY: Float32Array;
  /** Unit direction per section, and the way from the start (m) */
  dir: Float64Array;
  way: Float64Array;
}

const MAGIC = 0x4452; // "RD"
const HEAD = 24;
const ROW = 22;

/** Directions and distances, which follow from the axis */
export function finishRoad(r: Omit<MountainRoad, 'dir' | 'way'>): MountainRoad {
  const dir = new Float64Array(r.n * 2);
  const way = new Float64Array(r.n);
  for (let i = 0; i < r.n; i++) {
    const a = Math.max(0, i - 1) * 2;
    const b = Math.min(r.n - 1, i + 1) * 2;
    const dx = r.xz[b] - r.xz[a];
    const dz = r.xz[b + 1] - r.xz[a + 1];
    const l = Math.hypot(dx, dz) || 1;
    dir[i * 2] = dx / l;
    dir[i * 2 + 1] = dz / l;
    if (i) way[i] = way[i - 1] + Math.hypot(r.xz[i * 2] - r.xz[i * 2 - 2], r.xz[i * 2 + 1] - r.xz[i * 2 - 1]);
  }
  return { ...r, dir, way };
}

export function encodeRoad(r: MountainRoad): Uint8Array {
  const out = new Uint8Array(HEAD + r.n * ROW);
  const v = new DataView(out.buffer);
  const ox = Math.round(r.xz[0]);
  const oz = Math.round(r.xz[1]);
  let base = 0;
  for (let i = 0; i < r.n; i++) base += r.y[i] / r.n;
  base = Math.round(base);
  v.setUint16(0, MAGIC, true);
  v.setUint16(2, 1, true);
  v.setUint32(4, r.n, true);
  v.setInt32(8, ox, true);
  v.setInt32(12, oz, true);
  v.setInt32(16, base, true);
  const cm = (at: number, m: number) => {
    const q = Math.round(m * 100);
    if (Math.abs(q) > 32767) throw new Error('road height out of range');
    v.setInt16(at, q, true);
  };
  for (let i = 0, o = HEAD; i < r.n; i++, o += ROW) {
    v.setInt32(o, Math.round((r.xz[i * 2] - ox) * 1000), true);
    v.setInt32(o + 4, Math.round((r.xz[i * 2 + 1] - oz) * 1000), true);
    // Millimetres in three bytes: 2 cm steps and the rest
    const y = Math.round((r.y[i] - base) * 1000);
    v.setInt16(o + 8, Math.floor(y / 20), true);
    v.setUint8(o + 10, y - Math.floor(y / 20) * 20);
    v.setInt8(o + 11, Math.round(r.bank[i] * 1000));
    v.setUint8(o + 12, Math.round(r.half[i] * 20));
    v.setUint8(o + 13, r.flags[i]);
    for (let s = 0; s < 2; s++) {
      v.setUint8(o + 14 + s, Math.round(r.edge[i * 2 + s] * 10));
      cm(o + 16 + s * 2, r.edgeY[i * 2 + s] - r.y[i]);
      v.setInt8(o + 20 + s, Math.max(-127, Math.min(127, Math.round((r.midY[i * 2 + s] - r.y[i]) * 10))));
    }
  }
  return out;
}

export function decodeRoad(data: ArrayBuffer): MountainRoad {
  const v = new DataView(data);
  if (v.getUint16(0, true) !== MAGIC || v.getUint16(2, true) !== 1) throw new Error('not a mountain road');
  const n = v.getUint32(4, true);
  const ox = v.getInt32(8, true);
  const oz = v.getInt32(12, true);
  const base = v.getInt32(16, true);
  const r = {
    n, xz: new Float64Array(n * 2), y: new Float32Array(n), bank: new Float32Array(n), half: new Float32Array(n), flags: new Uint8Array(n),
    edge: new Float32Array(n * 2), edgeY: new Float32Array(n * 2), midY: new Float32Array(n * 2),
  };
  for (let i = 0, o = HEAD; i < n; i++, o += ROW) {
    r.xz[i * 2] = ox + v.getInt32(o, true) / 1000;
    r.xz[i * 2 + 1] = oz + v.getInt32(o + 4, true) / 1000;
    r.y[i] = base + (v.getInt16(o + 8, true) * 20 + v.getUint8(o + 10)) / 1000;
    r.bank[i] = v.getInt8(o + 11) / 1000;
    r.half[i] = v.getUint8(o + 12) / 20;
    r.flags[i] = v.getUint8(o + 13);
    for (let s = 0; s < 2; s++) {
      r.edge[i * 2 + s] = v.getUint8(o + 14 + s) / 10;
      r.edgeY[i * 2 + s] = r.y[i] + v.getInt16(o + 16 + s * 2, true) / 100;
      r.midY[i * 2 + s] = r.y[i] + v.getInt8(o + 20 + s) / 10;
    }
  }
  return finishRoad(r);
}

// ---------------------------------------------------------------------------
// Cross-section
// ---------------------------------------------------------------------------

/** Points of a cross-section on one side, from the axis outwards */
export const SIDE_POINTS = 7;

/** Fills `d` and `y` with side `s` (0 left, 1 right) of section `i`: axis, asphalt, verge, ditch, lip, slope, edge */
export function sectionSide(r: MountainRoad, i: number, s: 0 | 1, d: Float64Array, y: Float64Array): void {
  const half = r.half[i];
  const edge = r.edge[i * 2 + s];
  const verge = Math.min(half + VERGE, edge - 0.1);
  const lean = s ? r.bank[i] : -r.bank[i];
  const yv = r.y[i] + lean * half - 0.04 * (verge - half);
  const ditch = (r.flags[i] & (s ? F_DITCH_R : F_DITCH_L)) !== 0 && edge > verge + DITCH.end + 0.5;
  d[0] = 0;
  y[0] = r.y[i];
  d[1] = half;
  y[1] = r.y[i] + lean * half;
  d[2] = verge;
  y[2] = yv;
  d[6] = edge;
  y[6] = r.edgeY[i * 2 + s];
  if (ditch) {
    d[3] = verge + DITCH.bottom;
    y[3] = yv - DITCH.depth;
    d[4] = verge + DITCH.end;
    y[4] = yv + 0.05;
    d[5] = (d[4] + edge) / 2;
    y[5] = r.midY[i * 2 + s];
  } else {
    // The slope starts at the verge; the middle point is where `midY` was taken
    d[5] = (verge + edge) / 2;
    y[5] = r.midY[i * 2 + s];
    d[3] = verge + (d[5] - verge) / 3;
    y[3] = yv + (y[5] - yv) / 3;
    d[4] = verge + ((d[5] - verge) * 2) / 3;
    y[4] = yv + ((y[5] - yv) * 2) / 3;
  }
}

// ---------------------------------------------------------------------------
// Where on the road is a point
// ---------------------------------------------------------------------------

const CELL = 32;

export interface RoadSpot {
  /** Section before the point, -1 = not on the strip */
  i: number;
  /** Share of the way to the next one */
  t: number;
  /** Distance from the axis, right positive */
  d: number;
}

export class RoadIndex {
  readonly road: MountainRoad;
  private cells = new Map<number, number[]>();
  private spot: RoadSpot = { i: -1, t: 0, d: 0 };
  private da = new Float64Array(SIDE_POINTS);
  private ya = new Float64Array(SIDE_POINTS);
  private db = new Float64Array(SIDE_POINTS);
  private yb = new Float64Array(SIDE_POINTS);

  constructor(road: MountainRoad) {
    this.road = road;
    const { xz, n } = road;
    for (let i = 0; i < n - 1; i++) {
      const [ax, az, bx, bz] = [xz[i * 2], xz[i * 2 + 1], xz[i * 2 + 2], xz[i * 2 + 3]];
      for (let gx = Math.floor((Math.min(ax, bx) - REACH) / CELL); gx <= Math.floor((Math.max(ax, bx) + REACH) / CELL); gx++) {
        for (let gz = Math.floor((Math.min(az, bz) - REACH) / CELL); gz <= Math.floor((Math.max(az, bz) + REACH) / CELL); gz++) {
          const k = gx * 8192 + gz;
          const list = this.cells.get(k);
          if (list) list.push(i);
          else this.cells.set(k, [i]);
        }
      }
    }
  }

  private near(x: number, z: number): number[] | undefined {
    return this.cells.get(Math.floor(x / CELL) * 8192 + Math.floor(z / CELL));
  }

  /** The place on the strip under a point: between two neighbouring cross-sections, so there are no seams */
  locate(x: number, z: number): Readonly<RoadSpot> {
    const { xz, dir, edge } = this.road;
    const spot = this.spot;
    spot.i = -1;
    let best = Infinity;
    const list = this.near(x, z);
    if (!list) return spot;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const a = i * 2;
      const u = (x - xz[a]) * dir[a] + (z - xz[a + 1]) * dir[a + 1];
      const v = (xz[a + 2] - x) * dir[a + 2] + (xz[a + 3] - z) * dir[a + 3];
      if (u < -1e-6 || v < -1e-6 || u + v < 1e-9 || u + v > 40) continue;
      // The point lies on the line between equal offsets of both sections: solve for the share of the way
      let t = Math.max(0, Math.min(1, u / (u + v)));
      let d = 0;
      for (let q = 0; q < 2; q++) {
        const px = x - (xz[a] + (xz[a + 2] - xz[a]) * t);
        const pz = z - (xz[a + 1] + (xz[a + 3] - xz[a + 1]) * t);
        const nx = -(dir[a + 1] + (dir[a + 3] - dir[a + 1]) * t);
        const nz = dir[a] + (dir[a + 2] - dir[a]) * t;
        d = (px * nx + pz * nz) / (nx * nx + nz * nz);
        const ax = xz[a] - dir[a + 1] * d;
        const az = xz[a + 1] + dir[a] * d;
        const bx = xz[a + 2] - dir[a + 3] * d - ax;
        const bz = xz[a + 3] + dir[a + 2] * d - az;
        const l = bx * bx + bz * bz;
        if (l > 1e-6) t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l));
      }
      const s = d < 0 ? 0 : 1;
      const w = Math.abs(d);
      if (w > edge[a + s] + (edge[a + 2 + s] - edge[a + s]) * t || w >= best) continue;
      best = w;
      spot.i = i;
      spot.t = t;
      spot.d = d;
    }
    return spot;
  }

  /** Height of the strip under a point, NaN beside it. Afterwards `lastSpot` tells where that was */
  heightAt(x: number, z: number): number {
    const { i, t, d } = this.locate(x, z);
    if (i < 0) return NaN;
    const s = d < 0 ? 0 : 1;
    sectionSide(this.road, i, s, this.da, this.ya);
    sectionSide(this.road, i + 1, s, this.db, this.yb);
    const w = Math.abs(d);
    // Between two points of the section, whose offsets themselves change along the way
    let d0 = 0;
    for (let k = 1; k < SIDE_POINTS; k++) {
      const d1 = this.da[k] + (this.db[k] - this.da[k]) * t;
      if (w <= d1 || k === SIDE_POINTS - 1) {
        const f = d1 > d0 ? Math.min(1, (w - d0) / (d1 - d0)) : 1;
        const a = this.ya[k - 1] + (this.ya[k] - this.ya[k - 1]) * f;
        const b = this.yb[k - 1] + (this.yb[k] - this.yb[k - 1]) * f;
        return a + (b - a) * t;
      }
      d0 = d1;
    }
    return NaN;
  }

  /** Is the point in a ditch, at least `deep` metres below the verge? */
  isDitch(x: number, z: number, deep: number): boolean {
    const { i, t, d } = this.locate(x, z);
    if (i < 0) return false;
    const s = d < 0 ? 0 : 1;
    const { half, edge, flags } = this.road;
    // As in `sectionSide`: the ditch runs out towards a section without one
    const own = (k: number) => (flags[k] & (s ? F_DITCH_R : F_DITCH_L) && edge[k * 2 + s] > half[k] + VERGE + DITCH.end + 0.5 ? 1 : 0);
    const full = own(i) * (1 - t) + own(i + 1) * t;
    const w = Math.abs(d) - (half[i] + (half[i + 1] - half[i]) * t) - VERGE;
    if (!full || w <= 0 || w >= DITCH.end) return false;
    return full * DITCH.depth * (w < DITCH.bottom ? w / DITCH.bottom : (DITCH.end - w) / (DITCH.end - DITCH.bottom)) >= deep;
  }

  get lastSpot(): Readonly<RoadSpot> { return this.spot; }

  /** `Surface` of the asphalt or setts under a point, -1 beside the carriageway */
  surfaceAt(x: number, z: number): number {
    const { i, d } = this.locate(x, z);
    if (i < 0 || Math.abs(d) > this.road.half[i]) return -1;
    return this.road.flags[i] & F_SETTS ? ROAD_SURFACE.setts : ROAD_SURFACE.asphalt;
  }

  /** Between the verge and the far lip of a ditch */
  inDitch(x: number, z: number): boolean {
    const { i, d } = this.locate(x, z);
    if (i < 0) return false;
    const { half, edge, flags } = this.road;
    const s = d < 0 ? 0 : 1;
    const from = half[i] + VERGE;
    const w = Math.abs(d);
    return (flags[i] & (s ? F_DITCH_R : F_DITCH_L)) !== 0 && edge[i * 2 + s] > from + DITCH.end + 0.5 && w > from && w < from + DITCH.end;
  }

  /**
   * Hillside beside the road: `natural` cut back or filled up to every stretch within reach. Legs of a hairpin
   * too close for both slopes share the difference by distance (a steep bank or a wall).
   */
  shape(x: number, z: number, natural: number): number {
    const { xz, y, half, flags, bank } = this.road;
    const list = this.near(x, z);
    if (!list) return natural;
    let lower = -Infinity;
    let upper = Infinity;
    let sum = 0;
    let weight = 0;
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const a = i * 2;
      const dx = xz[a + 2] - xz[a];
      const dz = xz[a + 3] - xz[a + 1];
      const l = dx * dx + dz * dz;
      const px = x - xz[a];
      const pz = z - xz[a + 1];
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / l));
      const dist = Math.hypot(px - dx * t, pz - dz * t);
      if (dist > REACH) continue;
      const right = dx * pz - dz * px >= 0;
      const h = half[i] + (half[i + 1] - half[i]) * t;
      const ditch = flags[i] & (right ? F_DITCH_R : F_DITCH_L);
      const at = y[i] + (y[i + 1] - y[i]) * t + (right ? 1 : -1) * bank[i] * Math.min(dist, h) - 0.04 * Math.max(0, Math.min(VERGE, dist - h));
      const free = Math.max(0, dist - h - VERGE);
      lower = Math.max(lower, at - free * FILL);
      upper = Math.min(upper, at + Math.max(0, free - (ditch ? DITCH.end : 0)) * CUT);
      const w = 1 / (0.05 + free * free) ** 2;
      sum += at * w;
      weight += w;
    }
    if (weight === 0) return natural;
    if (lower > upper) return sum / weight;
    return Math.max(lower, Math.min(upper, natural));
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export interface RoadPiece {
  /** Add to the vertices; whole metres, so they stay exact this far from the hall */
  origin: [number, number, number];
  pos: Float32Array;
  normal: Float32Array;
  /** Metres: along the road, across it */
  uv: Float32Array;
  index: Uint16Array;
  /** Indices 0..split are carriageway, the rest verges, ditches and slopes */
  split: number;
  /** Middle and radius, relative to `origin` */
  sphere: [number, number, number, number];
}

/** Mesh of the sections from..to (inclusive): the very surface `heightAt` answers for */
export function roadPiece(r: MountainRoad, from: number, to: number): RoadPiece {
  const rows = to - from + 1;
  const mid = (from + to) >> 1;
  const origin: [number, number, number] = [Math.round(r.xz[mid * 2]), Math.round(r.y[mid]), Math.round(r.xz[mid * 2 + 1])];
  // Carriageway: left edge, axis, right edge. Each side: asphalt edge ... outer edge, with vertices of its own
  const SIDE = SIDE_POINTS - 1;
  // Last, a skirt below each outer edge: hides the slits where the rim and the coarser grid part
  const SKIRT = 3 + SIDE * 2;
  const COLS = SKIRT + 2;
  const pos = new Float32Array(rows * COLS * 3);
  const uv = new Float32Array(rows * COLS * 2);
  const d = new Float64Array(SIDE_POINTS);
  const y = new Float64Array(SIDE_POINTS);
  let radius = 0;
  for (let q = 0; q < rows; q++) {
    const i = from + q;
    const put = (col: number, off: number, h: number) => {
      const o = (q * COLS + col) * 3;
      pos[o] = r.xz[i * 2] - r.dir[i * 2 + 1] * off - origin[0];
      pos[o + 1] = h - origin[1];
      pos[o + 2] = r.xz[i * 2 + 1] + r.dir[i * 2] * off - origin[2];
      uv[(q * COLS + col) * 2] = r.way[i] - r.way[from];
      uv[(q * COLS + col) * 2 + 1] = off;
      radius = Math.max(radius, Math.hypot(pos[o], pos[o + 1], pos[o + 2]));
    };
    for (const s of [0, 1] as const) {
      sectionSide(r, i, s, d, y);
      const sign = s ? 1 : -1;
      put(1, 0, y[0]);
      put(s ? 2 : 0, sign * d[1], y[1]);
      for (let k = 1; k < SIDE_POINTS; k++) put(3 + s * SIDE + k - 1, sign * d[k], y[k]);
      put(SKIRT + s, sign * (d[SIDE_POINTS - 1] + 0.15), y[SIDE_POINTS - 1] - 0.9);
    }
  }
  const index: number[] = [];
  /** Column b lies to the right of column a */
  const band = (a: number, b: number) => {
    for (let q = 0; q < rows - 1; q++) {
      const [p0, p1, p2, p3] = [q * COLS + a, q * COLS + b, (q + 1) * COLS + a, (q + 1) * COLS + b];
      index.push(p0, p1, p2, p1, p3, p2);
    }
  };
  band(0, 1);
  band(1, 2);
  const split = index.length;
  for (let k = 0; k < SIDE - 1; k++) {
    band(3 + k + 1, 3 + k);
    band(3 + SIDE + k, 3 + SIDE + k + 1);
  }
  band(SKIRT, 3 + SIDE - 1);
  band(3 + SIDE * 2 - 1, SKIRT + 1);
  const normal = new Float32Array(pos.length);
  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k] * 3, index[k + 1] * 3, index[k + 2] * 3];
    const [ux, uy, uz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
    const [vx, vy, vz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const o of [a, b, c]) { normal[o] += nx; normal[o + 1] += ny; normal[o + 2] += nz; }
  }
  for (let o = 0; o < normal.length; o += 3) {
    const l = Math.hypot(normal[o], normal[o + 1], normal[o + 2]) || 1;
    normal[o] /= l;
    normal[o + 1] /= l;
    normal[o + 2] /= l;
  }
  return { origin, pos, normal, uv, index: Uint16Array.from(index), split, sphere: [0, 0, 0, radius] };
}

/** Crash barriers as polylines of [x, z], beside the verge where the ground drops away */
export function roadRails(r: MountainRoad): Array<{ side: 0 | 1; from: number; pts: Array<[number, number]> }> {
  const out: Array<{ side: 0 | 1; from: number; pts: Array<[number, number]> }> = [];
  for (const side of [0, 1] as const) {
    let run: Array<[number, number]> | null = null;
    for (let i = 0; i < r.n; i++) {
      if (!(r.flags[i] & (side ? F_RAIL_R : F_RAIL_L))) { run = null; continue; }
      if (!run) out.push({ side, from: i, pts: (run = []) });
      const d = (side ? 1 : -1) * (r.half[i] + VERGE * 0.75);
      run.push([r.xz[i * 2] - r.dir[i * 2 + 1] * d, r.xz[i * 2 + 1] + r.dir[i * 2] * d]);
    }
  }
  return out;
}
