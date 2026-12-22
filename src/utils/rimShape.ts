import * as THREE from 'three';
import type { RigWheel } from './wheelRig';

/**
 * Rim of any width and lip depth. Scaling the rim along the axle would make the spokes, the disc and
 * the calipers fatter, so its vertices are moved instead, once per tuning change: the barrel and both
 * lips spread out to the new width, the centre keeps its thickness and slides in behind the outer lip.
 * What sits behind the centre (disc, caliper) is squeezed by the same steadily rising map, so the
 * centre can never pass through it.
 *
 * Wheel space as in tireStretch.ts; `u` is the distance along the axle, positive = outer side.
 */
export interface RimShape {
  /** Added to each side of the barrel (m, before the rim group's own scale) */
  half: number;
  /** How much deeper the centre sits behind the outer lip (m, same space) */
  lip: number;
}

/** Stock rim measured on the model (m) */
export interface RimProfile {
  rimR: number;
  /** Outer face and innermost point of the centre (spokes, hub, disc) */
  face: number;
  back: number;
  lipOut: number;
  lipIn: number;
}

/** Centre up to here, barrel and lip from there on (share of the rim radius) */
const CORE_R = 0.84;
const BARREL_R = 0.92;
/** The front part of the centre that never changes its thickness (share of its depth) */
const RIGID = 0.4;
/** The parts behind it keep at least this share of their depth */
const MIN_SQUEEZE = 0.25;

/** Deepest possible lip on this model (m) */
export function maxRimLip(p: RimProfile, half: number): number {
  return Math.max(0, half + (p.face - p.back) * (1 - RIGID) * (1 - MIN_SQUEEZE));
}

function mapU(u: number, r: number, p: RimProfile, s: RimShape): number {
  // Stray arch pieces some models keep in the rim group
  if (r > p.rimR * 1.04) return u;
  const barrel = u + s.half * Math.max(-1, Math.min(1, u / (u >= 0 ? p.lipOut : p.lipIn)));
  const top = p.face - (p.face - p.back) * RIGID;
  const shift = s.half - s.lip;
  const core = u >= top ? u + shift : u <= p.back ? u : p.back + ((u - p.back) * (top + shift - p.back)) / (top - p.back);
  const w = THREE.MathUtils.smoothstep(r, p.rimR * CORE_R, p.rimR * BARREL_R);
  return core + (barrel - core) * w;
}

/** Copy of a rim (or caliper) geometry in the new shape */
export function buildRimGeometry(
  stock: THREE.BufferGeometry,
  p: RimProfile,
  shape: RimShape,
  side: RigWheel['sideSign']
): THREE.BufferGeometry {
  const out = stock.clone();
  const pos = out.getAttribute('position');
  const nor = out.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const E = 0.001;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * side;
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.max(Math.hypot(y, z), 1e-4);
    pos.setX(i, mapU(u, r, p, shape) * side);
    if (!nor) continue;
    // Inverse transpose of (u, r) -> (map(u, r), r)
    const du = Math.max((mapU(u + E, r, p, shape) - mapU(u - E, r, p, shape)) / (2 * E), 0.05);
    const dr = (mapU(u, r + E, p, shape) - mapU(u, r - E, p, shape)) / (2 * E);
    const nu = (nor.getX(i) * side) / du;
    const ny = nor.getY(i) - (nu * dr * y) / r;
    const nz = nor.getZ(i) - (nu * dr * z) / r;
    const len = Math.hypot(nu, ny, nz) || 1;
    nor.setXYZ(i, (nu * side) / len, ny / len, nz / len);
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}
