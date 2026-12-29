import { HALL } from '../types';

/**
 * Until 29.12.2026 the hall was 24.0 x 14.5 m, with its walls elsewhere. A layout from then is moved to the measured
 * hall, so that nothing stands in a wall.
 */

interface Placed { id: string; x: number; z: number; rotationY: number }

const OLD = { LENGTH: 24, WIDTH: 14.5, BAY_X: [9.7, 15.5, 21.3] };

/** Things from the default layout with a new place of their own: id, old x, old z, new x, new z, new rotation */
const OWN_PLACE: ReadonlyArray<readonly [string, number, number, number, number, number?]> = [
  ['car-podgrzebacz-cube', 2.85, 4.65, 2.66, 4.65],
  ['eq-rack-tv', 4.65, 1.05, 3.6, 1.05],
  ['eq-rack-opony', 6.28, 1.05, 5.2, 1.05],
  ['eq-bench-podgrzebacz', 6.18, 3.25, 5.1, 3.25],
  ['eq-cabinet-podgrzebacz', 6.3, 4.75, 5.22, 4.75],
  ['eq-bhp-lockers-1', 6.33, 9.75, 5.25, 9.75],
  ['eq-bhp-lockers-2', 6.33, 11.4, 5.25, 11.4],
  ['eq-milling-1', 1, 10, 12.35, 4.7, Math.PI / 2],
  ['office-desk-1', 1.45, 11.1, 1.4, 10],
  ['office-desk-2', 1.15, 14.05, 0.85, 14.25],
  ['office-desk-3', 3.25, 14.05, 2.55, 14.25],
];
/** These stay by the same wall */
const UNMOVED = new Set(['eq-sofa-1', 'jdm_poster-1', 'potted_plant-1', 'potted_plant-2', 'corner_led_lamp-1']);

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.02;
const cm = (v: number): number => Math.round(v * 100) / 100;
const ownPlace = (o: Placed) => OWN_PLACE.find(([id, x, z]) => id === o.id && near(o.x, x) && near(o.z, z));

/** Furniture of a bay exactly where the old default layout had it: it proves how old the layout is */
function isOldBayFurniture(o: Placed): boolean {
  const m = /^bay-([1-6])-(mat|rack-a|bench|rack-b)$/.exec(o.id);
  if (!m) return false;
  const n = Number(m[1]) - 1;
  const dx = m[2] === 'rack-a' ? -1.85 : m[2] === 'rack-b' ? 1.85 : 0;
  const fromWall = m[2] === 'mat' ? 2.875 : m[2] === 'bench' ? 0.42 : 0.32;
  return near(o.x, OLD.BAY_X[n % 3] + dx) && near(o.z, n < 3 ? fromWall : OLD.WIDTH - fromWall);
}

function move<O extends Placed>(o: O): O {
  if (o.x < 0 || o.x > OLD.LENGTH || o.z < 0 || o.z > OLD.WIDTH || UNMOVED.has(o.id)) return o;
  const own = ownPlace(o);
  if (own) return { ...o, x: own[3], z: own[4], rotationY: own[5] ?? o.rotationY };
  if (o.x > 6.8) {
    // Bays keep their size, give or take 10 cm: what stands there moves with the middle of the bay
    const i = o.x < 12.6 ? 0 : o.x < 18.4 ? 1 : 2;
    const bay = HALL.BAYS[i];
    return { ...o, x: cm(o.x + (bay.xMin + bay.xMax) / 2 - OLD.BAY_X[i]), z: cm(o.z > 7.25 ? o.z + HALL.WIDTH - OLD.WIDTH : o.z) };
  }
  const inner = HALL.OFFICE_X_MAX + HALL.OFFICE_WALL;
  if (o.z > 10.5 && o.x < 4.6) {
    const start = HALL.OFFICE_Z_MIN + HALL.OFFICE_WALL;
    return { ...o, x: cm((o.x * HALL.OFFICE_X_MAX) / 4.5), z: cm(start + (Math.max(0, o.z - 10.65) * (HALL.WIDTH - start)) / 3.85) };
  }
  if (o.z > 10.5) {
    const x = cm(inner + (Math.max(0, o.x - 4.65) * (HALL.WC_X_MAX - inner)) / 1.95);
    return { ...o, x, z: cm(o.z > 12.5 ? o.z + HALL.WIDTH - OLD.WIDTH : o.z) };
  }
  const x = cm((o.x * HALL.PARTITIONS[0].xMin) / 6.6);
  // The office starts closer to the gate now
  return { ...o, x, z: x < inner ? Math.min(o.z, HALL.OFFICE_Z_MIN - 0.5) : o.z };
}

/** The same list when the layout is not an old one */
export function moveToMeasuredHall<O extends Placed>(objects: O[]): O[] {
  return objects.some((o) => isOldBayFurniture(o) || ownPlace(o)) ? objects.map(move) : objects;
}
