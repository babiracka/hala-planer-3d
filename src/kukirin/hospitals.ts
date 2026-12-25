import type { SolidBox } from '../fuel/stations';
import mapped from './hospitals.json';

/**
 * Emergency wards that take run-over scooter riders. Real ones from OpenStreetMap (scripts/city/build-hospitals.mjs).
 * A leaf module. Local axes: the front is at +Z.
 */
export interface Hospital { id: string; name: string; x: number; z: number; rotY: number }
export const HOSPITALS: readonly Hospital[] = (mapped as Array<[string, string, number, number, number]>)
  .map(([id, name, x, z, rotY]) => ({ id, name, x, z, rotY }));

/** What stands there: x, z, width, length */
export const SOLIDS = { house: [-0.8, -1.9, 7.4, 3.6], sign: [4.4, 2.4, 1.9, 0.3] } as const;
const REACH = 16;
const HAND_OVER = 10;

const near = (x: number, z: number, r: number): Hospital | null => HOSPITALS.find((h) => Math.abs(h.x - x) < r && Math.abs(h.z - z) < r) ?? null;

const boxes = new Map<Hospital, SolidBox[]>();
const NONE: readonly SolidBox[] = [];
export function hospitalSolids(x: number, z: number): readonly SolidBox[] {
  const h = near(x, z, REACH);
  if (!h) return NONE;
  let list = boxes.get(h);
  if (!list) {
    const [c, n] = [Math.cos(h.rotY), Math.sin(h.rotY)];
    list = Object.values(SOLIDS).map(([lx, lz, width, length]) => ({ x: h.x + lx * c + lz * n, z: h.z - lx * n + lz * c, rotY: h.rotY, width, length }));
    boxes.set(h, list);
  }
  return list;
}

export const hospitalAt = (x: number, z: number): Hospital | null => {
  const h = near(x, z, HAND_OVER);
  return h && Math.hypot(h.x - x, h.z - z) < HAND_OVER ? h : null;
};
export const nearestHospital = (x: number, z: number): Hospital =>
  HOSPITALS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
/** Where GPS leads: in front of it */
export const hospitalGoal = (h: Hospital): { x: number; z: number; name: string; radius: number } =>
  ({ x: h.x + Math.sin(h.rotY) * 4, z: h.z + Math.cos(h.rotY) * 4, name: h.name, radius: 8 });
