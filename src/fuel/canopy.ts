/** The roof over the pumps and the slab under it, in the local axes of a station (stations.ts). No React or three.js here */
import mapped from './canopies.json';
import { stationsAt, type Station } from './stations';

/** Outline x, z, x, z ..., counter-clockwise in x, z */
export type Outline = readonly number[];
export interface Canopy { outline: Outline; /** Underside and top above the ground at the station (m) */ bottom: number; top: number }

const MAPPED = mapped as Record<string, number[] | undefined>;
const OWN: Canopy = { outline: [-3.7, -3.9, 3.7, -3.9, 3.7, 3.9, -3.7, 3.9], bottom: 4.6, top: 5.1 };

/** One of its own, that of the map, or null: a station the outlines are not made for yet (scripts/city/build-canopies.mjs) */
export function canopyOf(s: Station): Canopy | null {
  if (s.roof) return OWN;
  const m = MAPPED[s.id];
  return m ? { bottom: m[0], top: m[1], outline: m.slice(2) } : null;
}

/** Moves every side of an outline outwards */
export function grown(o: Outline, by: number): number[] {
  const out: number[] = [];
  const n = o.length;
  for (let i = 0; i < n; i += 2) {
    const [px, pz, x, z, qx, qz] = [o[(i + n - 2) % n], o[(i + n - 1) % n], o[i], o[i + 1], o[(i + 2) % n], o[(i + 3) % n]];
    const [a, b] = [Math.hypot(x - px, z - pz) || 1, Math.hypot(qx - x, qz - z) || 1];
    const [nx, nz, mx, mz] = [(z - pz) / a, (px - x) / a, (qz - z) / b, (x - qx) / b];
    // Sharp corners do not run away
    const k = by / Math.max(0.35, 1 + nx * mx + nz * mz);
    out.push(x + (nx + mx) * k, z + (nz + mz) * k);
  }
  return out;
}

export function inOutline(x: number, z: number, o: Outline): boolean {
  let inside = false;
  for (let i = 0, j = o.length - 2; i < o.length; j = i, i += 2) {
    if (o[i + 1] > z !== o[j + 1] > z && x < ((o[j] - o[i]) * (z - o[i + 1])) / (o[j + 1] - o[i + 1]) + o[i]) inside = !inside;
  }
  return inside;
}

/** Concrete goes this far beyond the roof */
const EDGE = 0.7;
/** ... and wherever cars stand at the pumps, roof or not */
const [LANE_X, LANE_Z] = [3.6, 5];
const slabs = new Map<Station, number[][]>();
/** Outlines of the slab; they may overlap */
export function forecourt(s: Station): readonly number[][] {
  let list = slabs.get(s);
  if (!list) {
    const [x0, x1] = [s.islands[0] - LANE_X, s.islands[s.islands.length - 1] + LANE_X];
    const roof = s.roof ? null : canopyOf(s);
    list = [...(roof ? [grown(roof.outline, EDGE)] : []), [x0, -LANE_Z, x1, -LANE_Z, x1, LANE_Z, x0, LANE_Z]];
    slabs.set(s, list);
  }
  return list;
}

export function onForecourt(x: number, z: number): boolean {
  for (const s of stationsAt(x, z)) {
    const [dx, dz, c, n] = [x - s.x, z - s.z, Math.cos(s.rotY), Math.sin(s.rotY)];
    for (const o of forecourt(s)) if (inOutline(dx * c - dz * n, dx * n + dz * c, o)) return true;
  }
  return false;
}
