import * as THREE from 'three';
import type { RigWheel, WheelRig } from './wheelRig';

/**
 * Tyre shape for any size other than the factory one. The bead always stays on the rim, so a plain
 * scale of the tyre can't be used (it moves the bead together with the tread): the tyre's vertices
 * are remapped between the rim and the new outer radius, once per tuning change. Same meshes, no
 * extra draw calls.
 * With stretch ("naciąg") the tread is narrower than the rim, so the sidewalls run as a straight
 * slant from the lip to the tread edge.
 *
 * Wheel space: axle along X, hub at the origin, wheel round in YZ (see splitGeometryByWheel).
 */
export interface TireShape {
  /** Rim scale along the axle and radially (what `wheel.rim.scale` gets) */
  rimWidth: number;
  rimRadial: number;
  /** Added to each side of the rim on top of that scale (m) */
  rimHalf: number;
  /** Rim radius relative to the factory rim (the tyre's bead follows it) */
  growth: number;
  /** Tread width relative to the stock tyre */
  treadWidth: number;
  /** Outer radius (m) */
  outerR: number;
  /** 0 = straight sidewalls, 1 = full stretch */
  stretch: number;
}

/** Name of the block tread mesh (tireTread.ts): built in its final size, never reshaped */
export const TIRE_TREAD_NAME = 'tire-tread';

/** Envelope samples between the bead (0) and the outer radius (1) */
const BINS = 24;
/** Where the sidewall ends and the tread begins (share of the section height) */
const SHOULDER = 0.8;
/** The bead sits just inside the lip, so the lip stays visible and no gap opens between the facets */
const BEAD_X = 0.97;
const BEAD_R = 0.985;
/** Unstretched tyre: lowest height where the sidewall may reach the tyre's full width */
const MIN_BULGE = 0.12;

/** One side of the wheel (index 0 = -X, 1 = +X), stock size */
interface SideProfile {
  lipX: number;
  lipR: number;
  /** Half width of the stock tyre by section height */
  envelope: number[];
}

/** Stock wheel measured on the model (m) */
export interface WheelProfile {
  rInner: number;
  rOuter: number;
  /** Outer radius of the rim */
  rimR: number;
  /** Tyre width */
  width: number;
  sides: [SideProfile, SideProfile];
}

function eachVertex(group: THREE.Group, visit: (x: number, r: number) => void): void {
  for (const child of group.children) {
    if (child.name === TIRE_TREAD_NAME) continue;
    const pos = (child as THREE.Mesh).geometry?.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) visit(pos.getX(i), Math.hypot(pos.getY(i), pos.getZ(i)));
  }
}

/** Half width of a tyre on one side by section height, `rInner`..`rOuter` */
function measureEnvelope(tire: THREE.Group, sign: number, rInner: number, rOuter: number): number[] {
  const raw = new Array<number>(BINS + 1).fill(0);
  eachVertex(tire, (x, r) => {
    const bin = Math.round(((r - rInner) / (rOuter - rInner)) * BINS);
    raw[bin] = Math.max(raw[bin], x * sign);
  });
  // Low-poly tyres have only a few vertex rings: interpolate between the occupied bins
  const known = raw.flatMap((v, i) => (v > 0 ? [i] : []));
  return raw.map((v, i) => {
    if (v > 0) return v;
    const hi = known.find((k) => k > i) ?? known[known.length - 1];
    const lo = known.filter((k) => k < i).pop() ?? hi;
    return hi === lo ? raw[hi] : raw[lo] + ((raw[hi] - raw[lo]) * (i - lo)) / (hi - lo);
  });
}

/** Sidewall of the tyre as it is now (after `applyTireShapes`): point at a section height, 0 = bead, 1 = tread */
export function currentSidewall(wheel: RigWheel, sign: number): (s: number) => { x: number; r: number } {
  let rInner = Infinity;
  let rOuter = 0;
  eachVertex(wheel.tire, (_x, r) => {
    rInner = Math.min(rInner, r);
    rOuter = Math.max(rOuter, r);
  });
  // Highest of the neighbours: a ridge between two samples must not stick out of what lies on the sidewall
  const envelope = measureEnvelope(wheel.tire, sign, rInner, rOuter).map((v, i, all) => Math.max(v, all[i - 1] ?? 0, all[i + 1] ?? 0));
  return (s) => ({ x: sample(envelope, s) * sign, r: rInner + (rOuter - rInner) * s });
}

/** Measures the stock tyre section and the rim lips. Null when the wheel has no separate tyre or rim. */
function measureWheel(wheel: RigWheel): WheelProfile | null {
  let rInner = Infinity;
  let rOuter = 0;
  let xMin = Infinity;
  let xMax = -Infinity;
  eachVertex(wheel.tire, (x, r) => {
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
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
    const envelope = measureEnvelope(wheel.tire, sign, rInner, rOuter);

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
  return { rInner, rOuter, rimR, width: xMax - xMin, sides: [measureSide(-1), measureSide(1)] };
}

const profiles = new WeakMap<WheelRig, Array<WheelProfile | null>>();

/** Stock wheel sizes; measured once, before any tyre is reshaped, so changes never add up */
export function getWheelProfiles(rig: WheelRig): Array<WheelProfile | null> {
  let list = profiles.get(rig);
  if (!list) {
    list = rig.wheels.map(measureWheel);
    profiles.set(rig, list);
  }
  return list;
}

function sample(values: number[], s: number): number {
  const f = Math.max(0, Math.min(1, s)) * BINS;
  const i = Math.min(BINS - 1, Math.floor(f));
  return values[i] + (values[i + 1] - values[i]) * (f - i);
}

/** Section height (0 = bead, 1 = outer radius) at which the stock tyre is still `x` wide to this side */
export function sectionShare(envelope: readonly number[], x: number): number {
  for (let i = BINS; i > 0; i--) {
    if (envelope[i] >= x) return i / BINS;
    if (envelope[i - 1] >= x) return (i - (x - envelope[i]) / (envelope[i - 1] - envelope[i])) / BINS;
  }
  return 0;
}

function buildTireGeometry(
  stock: THREE.BufferGeometry,
  profile: WheelProfile,
  shape: TireShape
): THREE.BufferGeometry {
  const { rInner, rOuter } = profile;
  const height = rOuter - rInner;
  const { outerR } = shape;
  // Per side: bead radius and the width factor by section height
  const sides = profile.sides.map((side) => {
    const plain = () => {
      // From the rim's width at the bead to the tyre's own where the stock sidewall is widest
      const widest = Math.max(...side.envelope);
      const bulge = Math.max(side.envelope.findIndex((half) => half >= widest * 0.98) / BINS, MIN_BULGE);
      const bead = shape.rimWidth + shape.rimHalf / side.lipX;
      const factor = side.envelope.map((_half, i) => {
        const s = Math.min(i / BINS / bulge, 1);
        return bead + (shape.treadWidth - bead) * s;
      });
      return { beadR: rInner * shape.growth, factor };
    };
    const stretched = () => {
      const beadX = (side.lipX * shape.rimWidth + shape.rimHalf) * BEAD_X;
      const treadX = Math.min(sample(side.envelope, SHOULDER) * shape.treadWidth, beadX);
      const factor = side.envelope.map((half, i) => {
        const s = Math.min(i / BINS / SHOULDER, 1);
        // Above the shoulder the factor is constant, so the crown and tread blocks keep their shape
        const from = s < 1 ? half : sample(side.envelope, SHOULDER);
        return (beadX + (treadX - beadX) * s) / Math.max(from, 0.001);
      });
      return { beadR: side.lipR * shape.rimRadial * BEAD_R, factor };
    };
    if (shape.stretch <= 0) return plain();
    if (shape.stretch >= 1) return stretched();
    const a = plain();
    const b = stretched();
    const mix = (from: number, to: number) => from + (to - from) * shape.stretch;
    return { beadR: mix(a.beadR, b.beadR), factor: a.factor.map((f, i) => mix(f, b.factor[i])) };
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

interface ShapeState {
  key: string;
  /** Meshes with a swapped geometry and the shared template geometry to put back */
  swapped: Array<{ mesh: THREE.Mesh; stock: THREE.BufferGeometry }>;
}

const states = new WeakMap<WheelRig, ShapeState>();

/** Puts the shared stock tyres back and frees this car's reshaped copies */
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
 * Swaps the car's tyres for reshaped ones (one shape per wheel, null = stock tyre). Rebuilds only
 * when a shape changes (dragging camber or ride height costs nothing). The new geometry has its
 * final size, so such a wheel needs `wheel.tire.scale` = 1.
 */
export function applyTireShapes(rig: WheelRig, shapes: Array<TireShape | null>): void {
  const key = shapes.some(Boolean) ? JSON.stringify(shapes) : '';
  if ((states.get(rig)?.key ?? '') === key) return;
  const wheelProfiles = getWheelProfiles(rig);
  releaseTireStretch(rig);
  if (!key) return;
  const state: ShapeState = { key, swapped: [] };
  for (const wheel of rig.wheels) {
    const profile = wheelProfiles[wheel.index];
    const shape = shapes[wheel.index];
    if (!profile || !shape) continue;
    for (const child of wheel.tire.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || mesh.name === TIRE_TREAD_NAME) continue;
      const stock = mesh.geometry;
      mesh.geometry = buildTireGeometry(stock, profile, shape);
      state.swapped.push({ mesh, stock });
    }
  }
  states.set(rig, state);
}
