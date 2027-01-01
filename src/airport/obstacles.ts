import { FENCE_HEIGHT, FIELD_Y, GATES, HULL, toField, toWorld } from './plan';

/** What moves at the airport and stops cars and people: the leaves of the gates and the aircraft on the ground. Read by city/cityWorld.ts */

/** World x, z of both ends of every gate, and how far it is open (0..1) */
export const gates = GATES.map(([a, b]) => { const [ax, az] = toWorld(...a); const [bx, bz] = toWorld(...b); return { ax, az, bx, bz, open: 0 }; });
/** Middle and heading (sin, cos) of every aircraft that stands or rolls. Written by flights.ts */
export const hulls: Array<{ x: number; z: number; sin: number; cos: number; on: boolean }> = [];

/** Calls `hit` with the walls near a point, felt from height `from`, until it returns true */
export function airportWalls(x: number, z: number, from: number, hit: (ax: number, az: number, bx: number, bz: number) => boolean): boolean {
  if (from > FIELD_Y + 5) return false;
  const [s, q] = toField(x, z);
  if (s < -470 || s > 2860 || q < -520 || q > 290) return false;
  if (from < FIELD_Y + FENCE_HEIGHT) for (const g of gates) if (g.open < 0.7 && Math.abs(g.ax - x) < 25 && Math.abs(g.az - z) < 25 && hit(g.ax, g.az, g.bx, g.bz)) return true;
  for (const h of hulls) {
    if (!h.on || Math.abs(h.x - x) > 30 || Math.abs(h.z - z) > 30) continue;
    const at = (l: number, w: number): [number, number] => [h.x + h.sin * l + h.cos * w, h.z + h.cos * l - h.sin * w];
    const c = [at(-HULL.length, -HULL.width), at(HULL.length, -HULL.width), at(HULL.length, HULL.width), at(-HULL.length, HULL.width)];
    for (let i = 0; i < 4; i++) if (hit(...c[i], ...c[(i + 1) % 4])) return true;
  }
  return false;
}
