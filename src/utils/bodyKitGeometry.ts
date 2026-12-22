import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { BODY_KIT_MOUNTS, BodyKitFields, BodyKitMount, KIT_PARTS, kitFinishKey } from './bodyKit';

/**
 * Procedural body kit geometry: every fitted part of a car in one buffer, drawn with one shared
 * material. The finish lives in the vertices: UVs point at a band of the material atlas (carbon weave,
 * matte, gloss paint) and body-coloured parts carry the paint as vertex colour.
 */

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
/** Air inlets and other holes */
const VOID_COLOR = new THREE.Color('#050506');

export interface BodyKitGeometry {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
  /** Per KIT_PARTS entry: [first index, index count] */
  ranges: Array<[number, number]>;
}

type P2 = readonly [number, number];
type V3 = [number, number, number];

/** A point of a sweep path with its horizontal outward normal and the arc length so far */
interface PathPoint {
  p: V3;
  n: P2;
  s: number;
}

class Mesher {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private finish = FINISH_MATTE;
  private tint = MATTE_COLOR;

  constructor(private readonly paint: THREE.Color) {}

  use(finish: number, voidPart = false): void {
    this.finish = voidPart ? FINISH_MATTE : finish;
    this.tint = voidPart ? VOID_COLOR : finish === FINISH_PAINT ? this.paint : finish === FINISH_CARBON ? WHITE : MATTE_COLOR;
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

const WHITE = new THREE.Color('#ffffff');

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Subdivide a polyline (so parts can bend with dents) and add outward normals; +90 deg of the direction of travel */
function toPath(points: V3[], maxStep = 0.06): PathPoint[] {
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
function fullEdge(half: ReadonlyArray<V3>, dir: 1 | -1): PathPoint[] {
  const right = half.slice(1).reverse().map(([x, y, z]): V3 => [-x, y, z]);
  const all: V3[] = [...right, ...half.map((p): V3 => [...p])];
  return toPath(dir > 0 ? all : all.reverse());
}

const edgePoints = (e: BodyKitMount['front']): V3[] => e.line.map(([x, z]) => [x, e.y, z]);

/** Blade reach near the arches: parts taper into the body instead of ending with a square corner */
const taper = (path: PathPoint[], len: number, min: number) => (s: number) => {
  const total = path[path.length - 1].s;
  return mix(min, 1, clamp01(Math.min(s, total - s) / len));
};

/** Lip: hugs the panel's lower edge (embedded `deep`), then a blade `out` wide at `drop` below it */
function lipProfile(up: number, out: number, drop: number, thick: number, deep: number): P2[] {
  return [
    [-deep, up],
    [0.004, up],
    [0.007, -drop + thick + 0.006],
    [out, -drop + thick],
    [out + 0.002, -drop],
    [-deep, -drop],
  ];
}

const nearest = (path: PathPoint[], test: (p: V3) => number): PathPoint =>
  path.reduce((best, pt) => (test(pt.p) < test(best.p) ? pt : best), path[0]);

function buildFrontLip(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  const path = fullEdge(edgePoints(m.front), 1);
  const w = taper(path, 0.18, 0.3);
  k.use(finish);
  if (variant === 1) {
    k.sweep(path, (s) => lipProfile(0.035, 0.03 * w(s), 0.024, 0.01, 0.07));
    return;
  }
  const out = variant === 2 ? 0.07 : 0.09;
  k.sweep(path, (s) => lipProfile(0.028, out * w(s), 0.036, 0.012, 0.1));
  // Vertical fences where the bumper turns into the wing
  const corner = m.front.line[m.front.line.length - 1][0] * 0.9;
  for (const side of [1, -1]) {
    const at = nearest(path, (p) => Math.abs(p[0] - side * corner));
    k.plate(at, [[-0.03, -0.034], [out * 0.8, -0.034], [out * 0.8, 0.0], [0.02, 0.055], [-0.03, 0.06]], 0.008);
  }
  if (variant !== 3) return;
  // Canards: two short blades climbing backwards along each corner
  for (const side of [1, -1] as const) {
    const xIn = corner * 0.8;
    const run = path.filter((q) => q.p[0] * side >= xIn);
    if (run.length < 3) continue;
    const s0 = run[0].s;
    const len = run[run.length - 1].s - s0;
    for (const level of [0.11, 0.19]) {
      const blade = run.map((q): PathPoint => {
        const t = side > 0 ? (q.s - s0) / len : 1 - (q.s - s0) / len;
        return { ...q, p: [q.p[0], q.p[1] + level + t * 0.055, q.p[2]] };
      });
      k.sweep(blade, (s) => {
        const t = side > 0 ? (s - s0) / len : 1 - (s - s0) / len;
        const reach = 0.02 + 0.055 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.75));
        return [[-0.05, 0.004], [reach, 0.008], [reach, 0.002], [-0.05, -0.004]];
      });
    }
  }
}

function buildRearLip(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  const path = fullEdge(edgePoints(m.rear), -1);
  const w = taper(path, 0.2, 0.3);
  k.use(finish);
  k.sweep(path, (s) => lipProfile(0.032, 0.026 * w(s), 0.028, 0.012, 0.07));
  if (variant === 1) return;
  const race = variant === 3;
  const halfW = race ? 0.5 : 0.4;
  const depth = race ? 0.12 : 0.085;
  const reach = race ? 0.075 : 0.03;
  // Under-tray rising from below the floor to the bumper's edge, with vertical strakes
  const span = path.filter((q) => Math.abs(q.p[0]) <= halfW + 0.03);
  k.sweep(span, () => [[0.02, -0.02], [reach, -0.018], [reach, -0.03], [-0.4, -depth], [-0.4, -depth + 0.012]]);
  k.use(finish === FINISH_PAINT ? FINISH_MATTE : finish);
  const fins = race ? 7 : 5;
  for (let i = 0; i < fins; i++) {
    const x = mix(-halfW, halfW, i / (fins - 1));
    const q = nearest(path, (p) => Math.abs(p[0] - x));
    const at: PathPoint = { p: [x, q.p[1], q.p[2]], n: [0, -1], s: 0 };
    k.plate(at, [[reach + 0.005, -0.022], [reach + 0.005, -depth - 0.005], [-0.12, -depth - 0.022], [-0.38, -depth - 0.012], [-0.38, -depth + 0.006]], 0.01);
  }
}

function buildSkirts(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  k.use(finish);
  // Left side runs front to rear, right side rear to front: outwards is then the same side of travel
  const left = edgePoints(m.sill).reverse();
  const right = edgePoints(m.sill).map(([x, y, z]): V3 => [-x, y, z]);
  for (const pts of [left, right]) {
    const path = toPath(pts, 0.1);
    const w = taper(path, 0.22, 0.35);
    if (variant === 1) k.sweep(path, (s) => lipProfile(0.045, 0.022 * w(s), 0.03, 0.014, 0.05));
    else k.sweep(path, (s) => lipProfile(0.035, 0.06 * w(s), 0.036, 0.012, 0.06));
    if (variant !== 3) continue;
    const rearZ = m.sill.line[0][1] + 0.13;
    k.plate(nearest(path, (p) => Math.abs(p[2] - rearZ)), [[-0.02, -0.034], [0.05, -0.034], [0.055, 0.05], [0.035, 0.085], [-0.02, 0.06]], 0.008);
    // Winglet standing on the blade in front of the rear wheel, along the car
    const base = nearest(path, (p) => Math.abs(p[2] - rearZ - 0.1));
    const o = Math.sign(base.p[0]) * 0.046;
    const y = base.p[1];
    const z = base.p[2];
    k.plate({ p: [base.p[0] + o, y, z], n: [0, -1], s: 0 }, [[-0.2, -0.03], [0.1, -0.03], [0.12, 0.075], [0.06, 0.08]], 0.008);
  }
}

function hoodY(m: BodyKitMount, x: number, z: number): number {
  const [a, b, c, d, e] = m.hood.fit;
  const q = z - m.hood.z0;
  return a + b * q + c * q * q + d * x * x + e * x * x * q;
}

/** One scoop: a shell growing out of the bonnet with a dark recessed mouth. `mouth` +1 = opens forwards */
function scoop(k: Mesher, m: BodyKitMount, finish: number, cx: number, cz: number, halfW: number, len: number, h: number, mouth: 1 | -1, blunt = 3): void {
  const NU = 14;
  const NV = 10;
  const sink = 0.018;
  const zAt = (v: number) => cz + mouth * len * (0.5 - v);
  // Across: flat top with round shoulders; along: full height at the mouth, fading out behind
  const top = (u: number, v: number, inset: number): V3 => {
    const x = cx + u * halfW * mix(1, 0.72, v);
    const z = zAt(v);
    const round = Math.sqrt(Math.max(0, 1 - u ** 6));
    // The closed end dives 1 cm into the bonnet, so the two surfaces cross in a clean line
    const fade = 1 - v ** blunt;
    return [x, hoodY(m, x, z) - sink + (h * fade + sink - 0.01 * v ** blunt) * round - inset, z];
  };
  const us = Array.from({ length: NU + 1 }, (_, i) => mix(-1, 1, i / NU));
  k.use(finish);
  k.sheet(Array.from({ length: NV + 1 }, (_, r) => us.map((u) => top(u, r / NV, 0))), [0, 1, 0]);
  // Rim, tunnel roof and the dark back wall of the mouth
  const rimOuter = us.map((u) => top(u, 0, 0));
  const inner = (back: number) =>
    us.map((u): V3 => {
      const [x, y, z] = top(u * 0.96, 0, 0.009);
      return [x, Math.max(y, hoodY(m, x, z) - sink), z - mouth * back];
    });
  k.sheet([rimOuter, inner(0)], [0, 0, mouth]);
  const deep = Math.min(0.07, len * 0.25);
  k.use(finish, true);
  k.sheet([inner(0), inner(deep)], [0, -1, 0]);
  const wall = inner(deep);
  k.sheet([wall, wall.map(([x, , z]): V3 => [x, hoodY(m, x, z) - sink, z])], [0, 0, mouth]);
}

function buildScoop(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  const { z, scoop: size, nostrilX } = m.hood;
  const [halfW, len, h] = size;
  if (variant === 1) scoop(k, m, finish, 0, z, halfW, len, h, 1);
  else if (variant === 2) for (const side of [1, -1]) scoop(k, m, finish, side * nostrilX, z, 0.095, 0.26, 0.036, 1);
  // A tall scoop hides a factory one (Forester), so its closed end has to stay high for longer
  else scoop(k, m, finish, 0, z - 0.04, Math.max(halfW, 0.24), len + 0.12, h > 0.09 ? h : h * 0.85, -1, h > 0.09 ? 7 : 3);
}

/** Upside-down aerofoil, leading edge forward, trailing edge up. n = backwards */
function aerofoil(chord: number, tilt: number): P2[] {
  const raw: P2[] = [[-0.5, 0.0], [-0.42, 0.045], [-0.2, 0.05], [0.15, 0.03], [0.5, 0.012], [0.5, -0.004], [0.2, -0.045], [-0.15, -0.075], [-0.42, -0.045]];
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  return raw.map(([n, y]) => [(n * c - y * s) * chord, (n * s + y * c) * chord] as P2);
}

function buildWing(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  const w = m.wing;
  const half = (variant === 1 ? w.span * 0.92 : w.span) / 2;
  const y = w.y + w.height;
  const z = w.z - w.back;
  const chord = 0.22;
  const blade = (cy: number, cz: number, c: number, tilt: number) =>
    k.sweep(toPath([[half, cy, cz], [-half, cy, cz]], 0.12), () => aerofoil(c, tilt));
  k.use(finish);
  blade(y, z, chord, 0.13);
  if (variant === 3) blade(y + 0.052, z - 0.15, 0.1, 0.5);
  const plateTop = variant === 3 ? WING_PLATE_TOP : 0.055;
  const back = variant === 3 ? 0.22 : 0.14;
  for (const side of [1, -1]) {
    k.plate({ p: [side * half, y, z], n: [0, -1], s: 0 }, [[-0.13, 0.03], [-0.1, plateTop], [back, plateTop], [back, -0.05], [0.04, -0.085], [-0.13, -0.05]], 0.009);
  }
  // Struts: from the panel (sunk in) to the blade; the swan neck reaches over and holds it from above
  k.use(FINISH_MATTE);
  const foot = -w.height;
  const b = -w.back;
  const strut: P2[] =
    variant === 2
      ? [[b - 0.07, foot - 0.02], [b + 0.05, foot - 0.02], [b + 0.0, foot * 0.35], [-0.12, 0.035], [-0.09, 0.052], [0.03, 0.03], [0.03, 0.012], [0.04, 0.05], [0.0, 0.075], [-0.12, 0.078], [-0.16, 0.05], [b - 0.05, foot * 0.35]]
      : [[b - 0.06, foot - 0.02], [b + 0.06, foot - 0.02], [0.045, -0.008], [-0.055, -0.008]];
  for (const side of [1, -1]) {
    k.plate({ p: [side * w.x, y, z], n: [0, -1], s: 0 }, strut, 0.012);
    k.plate({ p: [side * w.x, y, z], n: [0, -1], s: 0 }, [[b - 0.075, foot - 0.02], [b + 0.075, foot - 0.02], [b + 0.07, foot + 0.008], [b - 0.07, foot + 0.008]], 0.045);
  }
}
const WING_PLATE_TOP = 0.09;

function buildSpoiler(k: Mesher, m: BodyKitMount, variant: number, finish: number): void {
  const path = fullEdge(m.tail.map(([x, y, z]): V3 => [x, y, z]), -1);
  const total = path[path.length - 1].s;
  // Rise of the panel from its trailing edge to `tailDepth` in front of it, along the edge
  const rise = (x: number): number => {
    const t = m.tail;
    const ax = Math.abs(x);
    let i = 1;
    while (i < t.length - 1 && t[i][0] < ax) i++;
    const f = clamp01((ax - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
    return mix(t[i - 1][3] - t[i - 1][1], t[i][3] - t[i][1], f);
  };
  k.use(finish);
  if (variant === 2) {
    // Small blade above the edge whose ends come down onto the panel
    const h = m.roof ? 0.06 : 0.085;
    const back = m.roof ? 0.03 : -0.045;
    k.sweep(path, (s) => {
      const u = Math.abs((s / total) * 2 - 1);
      const lift = h * Math.sqrt(Math.max(0, 1 - u ** 8)) - 0.004;
      return aerofoil(0.13, 0.12).map(([n, y]): P2 => [n + back, y + lift]);
    });
    k.use(FINISH_MATTE);
    for (const side of [1, -1]) {
      const at = nearest(path, (p) => Math.abs(p[0] - side * 0.24));
      k.plate(at, [[-0.085, -0.02], [-0.015, -0.02], [back + 0.015, h - 0.006], [back - 0.045, h - 0.006]], 0.016);
    }
    return;
  }
  const big = variant === 3;
  const reach = m.roof ? (big ? 0.19 : 0.1) : big ? 0.075 : 0.035;
  const up = m.roof ? (big ? 0.045 : 0.018) : big ? 0.095 : 0.05;
  const d = m.tailDepth;
  k.sweep(path, (s, i) => {
    const f = mix(0.25, 1, Math.sqrt(clamp01(Math.min(s, total - s) / 0.16)));
    const r = rise(path[i].p[0]);
    return [
      [-d, r - 0.02],
      [-d, r + 0.002],
      [-d * 0.45, r * 0.45 + 0.006 + up * 0.28 * f],
      [reach * 0.35 * f, up * 0.75 * f + 0.004],
      [reach * f, up * f + 0.004],
      [reach * f + 0.002, up * f - 0.008],
      [reach * 0.2 * f, -0.004],
      [0.004, -0.022],
      [-0.03, -0.03],
    ];
  });
}

const BUILDERS = [buildFrontLip, buildRearLip, buildSkirts, buildScoop, buildWing, buildSpoiler];

/** Null when nothing is fitted (or the car has no mounts) */
export function buildBodyKitGeometry(kind: ObjectKind, t: BodyKitFields, paint: THREE.Color): BodyKitGeometry | null {
  const mount = BODY_KIT_MOUNTS[kind];
  if (!mount) return null;
  const k = new Mesher(paint);
  const ranges = KIT_PARTS.map((part, i): [number, number] => {
    const from = k.idx.length;
    if (t[part.id] > 0) BUILDERS[i](k, mount, t[part.id], t[kitFinishKey(part.id)]);
    return [from, k.idx.length - from];
  });
  if (k.idx.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(k.pos, 3));
  g.setIndex(k.idx);
  g.computeVertexNormals();
  return {
    position: g.getAttribute('position').array as Float32Array,
    normal: g.getAttribute('normal').array as Float32Array,
    color: new Float32Array(k.col),
    uv: new Float32Array(k.uv),
    index: new Uint32Array(k.idx),
    ranges,
  };
}
