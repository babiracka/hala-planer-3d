/**
 * The areas the map is discovered by (areas.json comes from scripts/city/build-districts.mjs). Painting order: where
 * two overlap the later one wins. Progress is stored by `id`, so new regions can be added without touching it.
 */
import { SOWIE } from '../city/bounds';
import data from './areas.json';

export interface DiscoveryArea {
  id: string;
  name: string;
  /** Each part is a set of flat [x, z, x, z, …] rings, filled even-odd */
  parts: number[][][];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Away from the districts around the hall: the whole region with the stage Walim - Rościszów */
const PASS = {
  id: 'gory-sowie/przelecz-walimska', name: 'Przełęcz Walimska',
  parts: [[[SOWIE.X_MIN, SOWIE.Z_MIN, SOWIE.X_MAX, SOWIE.Z_MIN, SOWIE.X_MAX, SOWIE.Z_MAX, SOWIE.X_MIN, SOWIE.Z_MAX]]],
};

export const AREAS: DiscoveryArea[] = [...(data as Array<Pick<DiscoveryArea, 'id' | 'name' | 'parts'>>), PASS].map((a) => {
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const ring of a.parts.flat()) {
    for (let i = 0; i < ring.length; i += 2) {
      box.x0 = Math.min(box.x0, ring[i]);
      box.x1 = Math.max(box.x1, ring[i]);
      box.z0 = Math.min(box.z0, ring[i + 1]);
      box.z1 = Math.max(box.z1, ring[i + 1]);
    }
  }
  return { ...a, ...box };
});

function inPart(part: number[][], x: number, z: number): boolean {
  let inside = false;
  for (const r of part) {
    for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
      if (r[i + 1] > z !== r[k + 1] > z && x < ((r[k] - r[i]) * (z - r[i + 1])) / (r[k + 1] - r[i + 1]) + r[i]) inside = !inside;
    }
  }
  return inside;
}

export function areaAt(x: number, z: number): DiscoveryArea | null {
  for (let i = AREAS.length - 1; i >= 0; i--) {
    const a = AREAS[i];
    if (x < a.x0 || x > a.x1 || z < a.z0 || z > a.z1) continue;
    if (a.parts.some((p) => inPart(p, x, z))) return a;
  }
  return null;
}
