/**
 * The areas the map is discovered by (areas.json comes from scripts/city/build-districts.mjs). Painting order: where
 * two overlap the later one wins. Progress is stored by `id`, so new regions can be added without touching it.
 */
import { POZNAN, SOWIE, type WorldArea } from '../city/bounds';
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

/** Away from the districts around the hall: a whole region */
const whole = (id: string, name: string, a: WorldArea) => ({
  id, name, parts: [[[a.X_MIN, a.Z_MIN, a.X_MAX, a.Z_MIN, a.X_MAX, a.Z_MAX, a.X_MIN, a.Z_MAX]]],
});
const AWAY = [whole('gory-sowie/przelecz-walimska', 'Przełęcz Walimska', SOWIE), whole('poznan/tor', 'Tor Poznań', POZNAN)];
/** areas.json still has the circuit where it stood before, until the districts are built again */
const HOME = (data as Array<Pick<DiscoveryArea, 'id' | 'name' | 'parts'>>).filter((a) => AWAY.every((b) => b.id !== a.id));

export const AREAS: DiscoveryArea[] = [...HOME, ...AWAY].map((a) => {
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
