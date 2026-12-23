import * as THREE from 'three';
import type { ObjectKind } from '../types';
import type { BodyScan } from './bodyScan';
import { buildDriftFront, buildDriftRear, buildDriftSkirts, buildFenders, pipe } from './driftKitGeometry';
import { ExhaustTip, exhaustTips } from './exhaustTips';
import { buildNbFront, buildNbRear, buildNbSkirts } from './nbKitGeometry';
import { clamp01, edgePoints, FINISH_MATTE, FINISH_PAINT, fullEdge, lipProfile, Mesher, mix, P2, PathPoint, taper, toPath, V3 } from './kitMesher';
import { BODY_KIT_MOUNTS, BodyKitFields, BodyKitMount, DRIFT_VARIANT, fittedVariant, KIT_PARTS, kitFinishKey, KitPartId, NB_VARIANT } from './bodyKit';

/**
 * Procedural body kit geometry: every fitted part of a car in one buffer, drawn with one shared
 * material. The finish lives in the vertices: UVs point at a band of the material atlas (carbon weave,
 * matte, gloss paint) and body-coloured parts are drawn with the car's own paint material.
 */

/** Re-exported for the shared material */
export { ATLAS } from './kitMesher';

export interface BodyKitGeometry {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** Per vertex: 1 = drawn with the car's own paint material */
  painted: Uint8Array;
  uv: Float32Array;
  index: Uint32Array;
  /** Per KIT_PARTS entry: [first index, index count] */
  ranges: Array<[number, number]>;
  /** Pipe ends with this rear bumper on; null = the factory ones are clear */
  tips: readonly ExhaustTip[] | null;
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

const SLEEVE_R = 0.036;

/**
 * Lips, bands and diffusers stick out over the factory tailpipes: each covered pipe is made longer, so it
 * comes out through the part. `from` = first index of the rear bumper part.
 */
function lengthenPipes(k: Mesher, kind: ObjectKind, from: number): void {
  const to = k.idx.length;
  let covered = false;
  const reaches = exhaustTips(kind).map(([x, y, z, yaw = 0]) => {
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    let reach = 0;
    for (let i = from; i < to; i += 3) {
      // Corners in pipe space: across, up, out. Then the triangle is sampled every 2 cm at most
      const p = [0, 1, 2].map((c) => {
        const v = k.idx[i + c] * 3;
        const [dx, dy, dz] = [k.pos[v] - x, k.pos[v + 1] - y, k.pos[v + 2] - z];
        return [dx * cos + dz * sin, dy, dx * sin - dz * cos];
      });
      const outside = (axis: number) => p.every((q) => q[axis] > SLEEVE_R) || p.every((q) => q[axis] < -SLEEVE_R);
      if (outside(0) || outside(1) || p.every((q) => q[2] <= reach)) continue;
      const size = Math.max(...[0, 1, 2].map((c) => Math.hypot(...p[c].map((q, a) => q - p[(c + 1) % 3][a]))));
      const n = Math.ceil(size / 0.02);
      for (let a = 0; a <= n; a++)
        for (let b = 0; a + b <= n; b++) {
          const at = (axis: number) => (p[0][axis] * a + p[1][axis] * b + p[2][axis] * (n - a - b)) / n;
          // Further out than any bumper: the other end of the car's width, not something over the pipe
          if (Math.hypot(at(0), at(1)) < SLEEVE_R && at(2) < 0.3) reach = Math.max(reach, at(2));
        }
    }
    covered ||= reach > 0;
    return reach;
  });
  if (!covered) return;
  exhaustTips(kind).forEach((tip, i) => {
    const [x, y, z, yaw = 0] = tip;
    if (reaches[i] === 0) {
      k.tips.push(tip);
      return;
    }
    const len = reaches[i] + 0.02;
    pipe(k, x + Math.sin(yaw) * len, y, z - Math.cos(yaw) * len, SLEEVE_R, len + 0.08, yaw);
  });
}

type Builder = (k: Mesher, m: BodyKitMount, variant: number, finish: number, scan: () => BodyScan, t: BodyKitFields) => void;

/** Lips are bolted on; from DRIFT_VARIANT up the variant is a whole panel that replaces the factory one */
const BUILDERS: Record<KitPartId, Builder> = {
  frontLip: (k, m, v, f, scan) =>
    v >= NB_VARIANT ? buildNbFront(k, scan(), m, v - NB_VARIANT, f) : v >= DRIFT_VARIANT ? buildDriftFront(k, scan(), m, v - DRIFT_VARIANT, f) : buildFrontLip(k, m, v, f),
  rearLip: (k, m, v, f, scan) =>
    v >= NB_VARIANT ? buildNbRear(k, scan(), m, f) : v >= DRIFT_VARIANT ? buildDriftRear(k, scan(), m, v - DRIFT_VARIANT, f) : buildRearLip(k, m, v, f),
  sideSkirts: (k, m, v, f, scan, t) =>
    v >= NB_VARIANT ? buildNbSkirts(k, scan(), m, v - NB_VARIANT, f, t.rearLip >= DRIFT_VARIANT) : v >= DRIFT_VARIANT ? buildDriftSkirts(k, scan(), m, v - DRIFT_VARIANT, f) : buildSkirts(k, m, v, f),
  hoodScoop: buildScoop,
  wing: buildWing,
  spoiler: buildSpoiler,
  fenders: (k, m, v, f, scan) => buildFenders(k, scan(), m, v, f),
};

/** Null when nothing is fitted (or the car has no mounts). `scan` is only read by parts laid on the body */
export function buildBodyKitGeometry(kind: ObjectKind, t: BodyKitFields, scan: () => BodyScan): BodyKitGeometry | null {
  const mount = BODY_KIT_MOUNTS[kind];
  if (!mount) return null;
  const k = new Mesher();
  const ranges = KIT_PARTS.map((part): [number, number] => {
    const from = k.idx.length;
    const v = fittedVariant(kind, part, t);
    if (v > 0) BUILDERS[part.id](k, mount, v, t[kitFinishKey(part.id)], scan, t);
    if (part.id === 'rearLip' && v > 0 && k.tips.length === 0) lengthenPipes(k, kind, from);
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
    painted: new Uint8Array(k.painted),
    uv: new Float32Array(k.uv),
    index: new Uint32Array(k.idx),
    ranges,
    tips: k.tips.length > 0 ? k.tips : null,
  };
}
