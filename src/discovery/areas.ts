/**
 * The areas the map is discovered by (areas.json comes from scripts/city/build-districts.mjs). Painting order: where
 * two overlap the later one wins. Progress is stored by `id`, so new regions can be added without touching it.
 */
import { GOKART_AREA, KRZYWA, POZNAN, type WorldArea } from '../city/bounds';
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
const whole = (id: string, name: string, a: Pick<WorldArea, 'X_MIN' | 'X_MAX' | 'Z_MIN' | 'Z_MAX'>) => ({
  id, name, parts: [[[a.X_MIN, a.Z_MIN, a.X_MAX, a.Z_MIN, a.X_MAX, a.Z_MAX, a.X_MIN, a.Z_MAX]]],
});
const box = (X_MIN: number, X_MAX: number, Z_MIN: number, Z_MAX: number) => ({ X_MIN, X_MAX, Z_MIN, Z_MAX });
const AWAY = [
  whole('gory-sowie/przelecz-walimska', 'Przełęcz Walimska', box(35500, 43000, 34500, 44000)),
  whole('gory-sowie/pieszyce-bielawa', 'Pieszyce i Bielawa', box(35500, 43000, 24000, 34500)),
  whole('gory-sowie/przelecz-jugowska', 'Przełęcz Jugowska', box(39500, 45500, 34500, 38500)),
  whole('gory-sowie/przelecz-sokola', 'Przełęcz Sokola', box(41000, 45500, 38500, 44000)),
  whole('gory-sowie/jugow', 'Jugów', box(45500, 53500, 34500, 44000)),
  whole('gory-sowie/przelecz-woliborska', 'Przełęcz Woliborska', box(43000, 51000, 24000, 34500)),
  whole('gory-sowie/przelecz-srebrna', 'Przełęcz Srebrna', box(51000, 53500, 24000, 34500)),
  whole('poznan/tor', 'Tor Poznań', POZNAN),
  whole('poznan/gokart', 'GoKart Poznań', GOKART_AREA),
  whole('krzywa/tor', 'Tor Krzywa', KRZYWA),
];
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
