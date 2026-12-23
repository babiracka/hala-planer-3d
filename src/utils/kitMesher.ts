import * as THREE from 'three';
import type { BodyKitMount } from './bodyKit';
import type { ExhaustTip } from './exhaustTips';

/** Low-level mesh building for the body kit (see bodyKitGeometry.ts) */

export const FINISH_MATTE = 0;
export const FINISH_CARBON = 1;
export const FINISH_PAINT = 2;

/** Atlas layout: the weave tiles along u; v is split into bands */
export const ATLAS = {
  /** Metres covered by the full u range, and by the carbon band in v */
  tileU: 0.24,
  carbonV: 0.75,
  carbonSpan: 0.36,
  matteV: 0.8125,
  paintV: 0.9375,
} as const;

const MATTE_COLOR = new THREE.Color('#17181a');
const METAL_COLOR = new THREE.Color().setRGB(5, 5, 5.2);
/** Air inlets and other holes */
const VOID_COLOR = new THREE.Color('#050506');

export type P2 = readonly [number, number];
export type V3 = [number, number, number];

/** A point of a sweep path with its horizontal outward normal and the arc length so far */
export interface PathPoint {
  p: V3;
  n: P2;
  s: number;
}

export class Mesher {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Per vertex: 1 = wears the car's paint */
  painted: number[] = [];
  /** Ends of the tailpipes built so far */
  tips: ExhaustTip[] = [];
  private finish = FINISH_MATTE;
  private tint = MATTE_COLOR;

  use(finish: number, voidPart = false): void {
    this.finish = voidPart ? FINISH_MATTE : finish;
    this.tint = voidPart ? VOID_COLOR : finish === FINISH_MATTE ? MATTE_COLOR : WHITE;
  }

  /** Bare metal (exhaust tips, rivets) */
  metal(): void {
    this.finish = FINISH_CARBON;
    this.tint = METAL_COLOR;
  }

  /** `a`, `b`: metres along / across the surface, used by the weave only */
  vertex(x: number, y: number, z: number, a: number, b: number): number {
    this.pos.push(x, y, z);
    const v =
      this.finish === FINISH_CARBON
        ? Math.min(0.98, Math.max(0.02, b / ATLAS.carbonSpan)) * ATLAS.carbonV
        : this.finish === FINISH_PAINT
          ? ATLAS.paintV
          : ATLAS.matteV;
    this.uv.push(a / ATLAS.tileU, v);
    this.painted.push(this.finish === FINISH_PAINT ? 1 : 0);
    this.col.push(this.tint.r, this.tint.g, this.tint.b);
    return this.pos.length / 3 - 1;
  }

  /** Turn a closed shell right side out (positive volume), whatever order its faces were built in */
  orient(from: number): void {
    const { pos, idx } = this;
    // Relative to a vertex of the shell, so rounding stays small
    const [ox, oy, oz] = [pos[idx[from] * 3], pos[idx[from] * 3 + 1], pos[idx[from] * 3 + 2]];
    let vol = 0;
    for (let i = from; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      const ax = pos[a] - ox, ay = pos[a + 1] - oy, az = pos[a + 2] - oz;
      const bx = pos[b] - ox, by = pos[b + 1] - oy, bz = pos[b + 2] - oz;
      const cx = pos[c] - ox, cy = pos[c + 1] - oy, cz = pos[c + 2] - oz;
      vol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    }
    if (vol < 0) this.flip(from);
  }

  flip(from: number): void {
    for (let i = from; i < this.idx.length; i += 3) [this.idx[i + 1], this.idx[i + 2]] = [this.idx[i + 2], this.idx[i + 1]];
  }

  /**
   * Closed profile (n = outwards, y = up, relative to the path) swept along a path. Every profile side
   * has its own vertices: smooth along the path, crisp across it.
   */
  sweep(path: PathPoint[], profile: (s: number, i: number) => P2[]): void {
    const from = this.idx.length;
    const rings = path.map((pt, i) => profile(pt.s, i).map(([n, y]): V3 => [pt.p[0] + pt.n[0] * n, pt.p[1] + y, pt.p[2] + pt.n[1] * n]));
    const sides = rings[0].length;
    for (let k = 0; k < sides; k++) {
      let prev = -1;
      rings.forEach((ring, i) => {
        const a = ring[k];
        const b = ring[(k + 1) % sides];
        const width = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const v = this.vertex(...a, path[i].s, 0);
        this.vertex(...b, path[i].s, width);
        if (prev >= 0) this.idx.push(prev, prev + 1, v, v, prev + 1, v + 1);
        prev = v;
      });
    }
    const cap = (i: number, reverse: boolean) => {
      const flat = profile(path[i].s, i).map(([n, y]) => new THREE.Vector2(n, y));
      const base = flat.map((q, k) => this.vertex(...rings[i][k], q.x + 0.12, q.y + 0.12));
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, [])) {
        if (reverse) this.idx.push(base[a], base[c], base[b]);
        else this.idx.push(base[a], base[b], base[c]);
      }
    };
    // Caps must close the shell with the same orientation as the sides. Earcut always returns
    // counter-clockwise triangles; `orient` then turns the whole shell right side out
    const ccw = THREE.ShapeUtils.area(profile(path[0].s, 0).map(([n, y]) => new THREE.Vector2(n, y))) > 0;
    cap(0, ccw);
    cap(rings.length - 1, !ccw);
    this.orient(from);
  }

  /** Flat plate: a (n, y) outline at one path point, `thick` wide along the path */
  plate(at: PathPoint, outline: P2[], thick: number): void {
    const t: P2 = [at.n[1], -at.n[0]];
    const half = thick / 2;
    const ends: PathPoint[] = [-half, half].map((d) => ({ p: [at.p[0] + t[0] * d, at.p[1], at.p[2] + t[1] * d], n: at.n, s: d + half }));
    this.sweep(ends, () => outline);
  }

  /** Like `sheet`, with UVs that run evenly along both directions (carbon weave on upright panels) */
  grid(rows: V3[][], up: V3): void {
    const first = this.pos.length / 3;
    this.sheet(rows, up);
    if (this.finish !== FINISH_CARBON) return;
    const cols = rows[0].length;
    const span = rows.reduce((sum, r, i) => (i ? sum + dist(r[cols >> 1], rows[i - 1][cols >> 1]) : 0), 0);
    const fit = Math.min(1, (ATLAS.carbonSpan * 0.95) / Math.max(span, 0.01));
    let b = 0;
    rows.forEach((row, r) => {
      if (r) b += dist(row[cols >> 1], rows[r - 1][cols >> 1]);
      let a = 0;
      row.forEach((p, c) => {
        if (c) a += dist(p, row[c - 1]);
        const i = (first + r * cols + c) * 2;
        this.uv[i] = a / ATLAS.tileU;
        this.uv[i + 1] = clamp01(0.02 + (b * fit) / ATLAS.carbonSpan) * ATLAS.carbonV;
      });
    });
  }

  /** Closed rings joined along an axis; `inside` = seen from within */
  tube(rings: V3[][], inside: boolean): void {
    const from = this.idx.length;
    const n = rings[0].length;
    const base = this.pos.length / 3;
    rings.forEach((r) => r.forEach((p, i) => this.vertex(...p, i * 0.01, 0.1)));
    for (let r = 0; r + 1 < rings.length; r++)
      for (let i = 0; i + 1 < n; i++) {
        const a = base + r * n + i;
        this.idx.push(a, a + 1, a + n, a + n, a + 1, a + n + 1);
      }
    // Rings run counter-clockwise seen from behind and lead from front to back or the other way round
    const forward = rings[rings.length - 1][0][2] > rings[0][0][2];
    if (forward === inside) this.flip(from);
  }

  /** Strip between two arcs around a wheel, facing away from (+1) or towards (-1) the hub */
  radialSheet(a: V3[], b: V3[], hub: V3, sign: 1 | -1): void {
    const from = this.idx.length;
    const base = this.pos.length / 3;
    a.forEach((p, i) => {
      this.vertex(...p, i * 0.03, 0.05);
      this.vertex(...b[i], i * 0.03, 0.1);
      if (i) this.idx.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2, base + i * 2 - 1, base + i * 2 + 1);
    });
    const [i, j, k] = [this.idx[from] * 3, this.idx[from + 1] * 3, this.idx[from + 2] * 3];
    const P = this.pos;
    const u = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]];
    const v = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]];
    const ny = u[2] * v[0] - u[0] * v[2];
    const nz = u[0] * v[1] - u[1] * v[0];
    if ((ny * (P[i + 1] - hub[1]) + nz * (P[i + 2] - hub[2])) * sign < 0) this.flip(from);
  }

  /** Rivet head */
  dome(at: V3, n: V3, r: number): void {
    const from = this.idx.length;
    const N = 8;
    const tip = this.vertex(at[0] + n[0] * r * 0.6, at[1], at[2], 0, 0.1);
    const ring = (rad: number, h: number) =>
      Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2;
        return this.vertex(at[0] + n[0] * h, at[1] + Math.cos(a) * rad, at[2] + Math.sin(a) * rad, i * 0.01, 0.1);
      });
    const inner = ring(r * 0.7, r * 0.45);
    const outer = ring(r, -0.002);
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      this.idx.push(tip, inner[i], inner[j], inner[i], outer[i], inner[j], inner[j], outer[i], outer[j]);
    }
    if (n[0] < 0) this.flip(from);
  }

  /** Grid of rows; the winding follows `up` (which way the surface should face) */
  sheet(rows: V3[][], up: V3): void {
    const from = this.idx.length;
    const cols = rows[0].length;
    const base = this.pos.length / 3;
    rows.forEach((row) => row.forEach((p) => this.vertex(...p, p[0], Math.abs(p[2] - rows[0][0][2]))));
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let c = 0; c + 1 < cols; c++) {
        const a = base + r * cols + c;
        this.idx.push(a, a + 1, a + cols, a + cols, a + 1, a + cols + 1);
      }
    }
    const e = new THREE.Vector3();
    const f = new THREE.Vector3();
    let facing = 0;
    for (let i = from; i < this.idx.length; i += 3) {
      const [a, b, c] = [this.idx[i] * 3, this.idx[i + 1] * 3, this.idx[i + 2] * 3];
      e.set(this.pos[b] - this.pos[a], this.pos[b + 1] - this.pos[a + 1], this.pos[b + 2] - this.pos[a + 2]);
      f.set(this.pos[c] - this.pos[a], this.pos[c + 1] - this.pos[a + 1], this.pos[c + 2] - this.pos[a + 2]);
      e.cross(f);
      facing += e.x * up[0] + e.y * up[1] + e.z * up[2];
    }
    if (facing < 0) this.flip(from);
  }
}

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const WHITE = new THREE.Color('#ffffff');

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Subdivide a polyline (so parts can bend with dents) and add outward normals; +90 deg of the direction of travel */
export function toPath(points: V3[], maxStep = 0.06): PathPoint[] {
  const dense: V3[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / maxStep));
    for (let k = 1; k <= n; k++) dense.push([mix(a[0], b[0], k / n), mix(a[1], b[1], k / n), mix(a[2], b[2], k / n)]);
  }
  let s = 0;
  return dense.map((p, i) => {
    const a = dense[Math.max(0, i - 1)];
    const b = dense[Math.min(dense.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    if (i > 0) s += Math.hypot(p[0] - dense[i - 1][0], p[2] - dense[i - 1][2]);
    return { p, n: [-(b[2] - a[2]) / len, (b[0] - a[0]) / len] as P2, s };
  });
}

/** Mirror a half edge (centre line outwards) into a full path. `dir` +1: right to left (front), -1: left to right (rear) */
export function fullEdge(half: ReadonlyArray<V3>, dir: 1 | -1): PathPoint[] {
  const right = half.slice(1).reverse().map(([x, y, z]): V3 => [-x, y, z]);
  const all: V3[] = [...right, ...half.map((p): V3 => [...p])];
  return toPath(dir > 0 ? all : all.reverse());
}

export const edgePoints = (e: BodyKitMount['front']): V3[] => e.line.map(([x, z]) => [x, e.y, z]);

/** Blade reach near the arches: parts taper into the body instead of ending with a square corner */
export const taper = (path: PathPoint[], len: number, min: number) => (s: number) => {
  const total = path[path.length - 1].s;
  return mix(min, 1, clamp01(Math.min(s, total - s) / len));
};

/** Lip: hugs the panel's lower edge (embedded `deep`), then a blade `out` wide at `drop` below it */
export function lipProfile(up: number, out: number, drop: number, thick: number, deep: number): P2[] {
  return [
    [-deep, up],
    [0.004, up],
    [0.007, -drop + thick + 0.006],
    [out, -drop + thick],
    [out + 0.002, -drop],
    [-deep, -drop],
  ];
}

