import * as THREE from 'three';
import type { RigWheel, WheelRig } from './wheelRig';

/**
 * Stretched tyre ("naciąg"): the bead stays seated on the rim lip while the tread is narrower than
 * the rim, so the sidewalls run as a straight slant from the lip to the tread edge. A plain scale of
 * the tyre can't do that (it pulls the bead off the lip together with the tread), so the tyre's
 * vertices are remapped once per tuning change. Same meshes, no extra draw calls.
 *
 * Wheel space: axle along X, hub at the origin, wheel round in YZ (see splitGeometryByWheel).
 */
export interface TireStretchShape {
  /** Rim scale along the axle and radially (what `wheel.rim.scale` gets) */
  rimWidth: number;
  rimRadial: number;
  /** Tread width and outer diameter relative to the stock tyre */
  treadWidth: number;
  outer: number;
}

/** Envelope samples between the bead (0) and the outer radius (1) */
const BINS = 24;
/** Where the sidewall ends and the tread begins (share of the section height) */
const SHOULDER = 0.8;
/** The bead sits just inside the lip, so the lip stays visible and no gap opens between the facets */
const BEAD_X = 0.97;
const BEAD_R = 0.985;

/** One side of the wheel (index 0 = -X, 1 = +X), stock size */
interface SideProfile {
  lipX: number;
  lipR: number;
  /** Half width of the stock tyre by section height */
  envelope: number[];
}

interface WheelProfile {
  rInner: number;
  rOuter: number;
  sides: [SideProfile, SideProfile];
}

function eachVertex(group: THREE.Group, visit: (x: number, r: number) => void): void {
  for (const child of group.children) {
    const pos = (child as THREE.Mesh).geometry?.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) visit(pos.getX(i), Math.hypot(pos.getY(i), pos.getZ(i)));
  }
}

/** Measures the stock tyre section and the rim lips. Null when the wheel has no separate tyre or rim. */
function measureWheel(wheel: RigWheel): WheelProfile | null {
  let rInner = Infinity;
  let rOuter = 0;
  eachVertex(wheel.tire, (_x, r) => {
    rInner = Math.min(rInner, r);
    rOuter = Math.max(rOuter, r);
  });
  // Rear wheels of some models carry stray arch pieces in the rim group; a real rim fits the tyre
  const eachRimVertex = (visit: (x: number, r: number) => void) =>
    eachVertex(wheel.rim, (x, r) => {
      if (r < rInner * 1.03) visit(x, r);
    });
  let rimR = 0;
  eachRimVertex((_x, r) => {
    rimR = Math.max(rimR, r);
  });
  if (!(rOuter > rInner) || rimR <= 0) return null;

  const measureSide = (sign: 1 | -1): SideProfile => {
    const raw = new Array<number>(BINS + 1).fill(0);
    eachVertex(wheel.tire, (x, r) => {
      const bin = Math.round(((r - rInner) / (rOuter - rInner)) * BINS);
      raw[bin] = Math.max(raw[bin], x * sign);
    });
    // Low-poly tyres have only a few vertex rings: interpolate between the occupied bins
    const known = raw.flatMap((v, i) => (v > 0 ? [i] : []));
    const envelope = raw.map((v, i) => {
      if (v > 0) return v;
      const hi = known.find((k) => k > i) ?? known[known.length - 1];
      const lo = known.filter((k) => k < i).pop() ?? hi;
      return hi === lo ? raw[hi] : raw[lo] + ((raw[hi] - raw[lo]) * (i - lo)) / (hi - lo);
    });

    let lipX = 0;
    eachRimVertex((x, r) => {
      if (r > rimR * 0.93) lipX = Math.max(lipX, x * sign);
    });
    let lipR = 0;
    eachRimVertex((x, r) => {
      if (x * sign > lipX * 0.9) lipR = Math.max(lipR, r);
    });
    // Some rims are modelled without the inner lip (Trabant): use the tyre's own bead there
    if (lipX < envelope[0] * 0.7) {
      lipX = envelope[0];
      lipR = rimR;
    }
    return { lipX, lipR, envelope };
  };
  return { rInner, rOuter, sides: [measureSide(-1), measureSide(1)] };
}

function sample(values: number[], s: number): number {
  const f = Math.max(0, Math.min(1, s)) * BINS;
  const i = Math.min(BINS - 1, Math.floor(f));
  return values[i] + (values[i + 1] - values[i]) * (f - i);
}

function buildStretchedGeometry(
  stock: THREE.BufferGeometry,
  profile: WheelProfile,
  shape: TireStretchShape
): THREE.BufferGeometry {
  const { rInner, rOuter } = profile;
  const height = rOuter - rInner;
  const outerR = rOuter * shape.outer;
  // Per side: bead radius and the width factor by section height
  const sides = profile.sides.map((side) => {
    const beadX = side.lipX * shape.rimWidth * BEAD_X;
    const treadX = Math.min(sample(side.envelope, SHOULDER) * shape.treadWidth, beadX);
    const factor = side.envelope.map((half, i) => {
      const s = Math.min(i / BINS / SHOULDER, 1);
      // Above the shoulder the factor is constant, so the crown and tread blocks keep their shape
      const from = s < 1 ? half : sample(side.envelope, SHOULDER);
      return (beadX + (treadX - beadX) * s) / Math.max(from, 0.001);
    });
    return { beadR: side.lipR * shape.rimRadial * BEAD_R, factor };
  });

  const out = stock.clone();
  const pos = out.getAttribute('position');
  const nor = out.getAttribute('normal') as THREE.BufferAttribute | undefined;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.max(Math.hypot(y, z), 1e-4);
    const { beadR, factor } = sides[x < 0 ? 0 : 1];
    const s = (r - rInner) / height;
    const k = sample(factor, s);
    const newR = beadR + (outerR - beadR) * s;
    const cy = y / r;
    const cz = z / r;
    pos.setXYZ(i, x * k, cy * newR, cz * newR);
    if (!nor) continue;
    // Inverse transpose of the (x, r) -> (x * k(r), R(r)) map; keeps the model's smooth shading
    // (wide step: the measured envelope is noisy on dense tyres)
    const step = 3 / BINS;
    const dk = (sample(factor, s + step) - sample(factor, s - step)) / (2 * step * height);
    const dR = (outerR - beadR) / height;
    const nx = nor.getX(i);
    const nRad = nor.getY(i) * cy + nor.getZ(i) * cz;
    const nTan = nor.getZ(i) * cy - nor.getY(i) * cz;
    const mx = nx / k;
    const mRad = (nRad - mx * x * dk) / dR;
    const mTan = (nTan * r) / newR;
    const len = Math.hypot(mx, mRad, mTan) || 1;
    nor.setXYZ(i, mx / len, (mRad * cy - mTan * cz) / len, (mRad * cz + mTan * cy) / len);
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** The rim's lip on one side: distance from the hub along the axle and radius */
export type RimLip = Pick<SideProfile, 'lipX' | 'lipR'>;

/** Factory rim lips [-X, +X], or null when the model has no separate rim. Call with stock tyres on. */
export function measureRim(wheel: RigWheel): [RimLip, RimLip] | null {
  return measureWheel(wheel)?.sides ?? null;
}

interface StretchState {
  key: string;
  /** Meshes with a swapped geometry and the shared template geometry to put back */
  swapped: Array<{ mesh: THREE.Mesh; stock: THREE.BufferGeometry }>;
}

const states = new WeakMap<WheelRig, StretchState>();

/** Puts the shared stock tyres back and frees this car's stretched copies */
export function releaseTireStretch(rig: WheelRig): void {
  const state = states.get(rig);
  if (!state) return;
  for (const { mesh, stock } of state.swapped) {
    mesh.geometry.dispose();
    mesh.geometry = stock;
  }
  states.delete(rig);
}

/**
 * Swaps the car's tyres for stretched ones, or back to stock with `shape` = null. Rebuilds only when
 * the shape changes (dragging camber or ride height costs nothing). The stretched geometry has its
 * final size, so such a wheel needs `wheel.tire.scale` = 1.
 */
export function applyTireStretch(rig: WheelRig, shape: TireStretchShape | null): void {
  const key = shape ? [shape.rimWidth, shape.rimRadial, shape.treadWidth, shape.outer].join('|') : '';
  if ((states.get(rig)?.key ?? '') === key) return;
  releaseTireStretch(rig);
  if (!shape) return;
  const state: StretchState = { key, swapped: [] };
  for (const wheel of rig.wheels) {
    const profile = measureWheel(wheel);
    for (const child of wheel.tire.children) {
      const mesh = child as THREE.Mesh;
      if (!profile || !mesh.isMesh) continue;
      const stock = mesh.geometry;
      mesh.geometry = buildStretchedGeometry(stock, profile, shape);
      state.swapped.push({ mesh, stock });
    }
  }
  states.set(rig, state);
}
