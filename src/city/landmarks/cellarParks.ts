import { STEP_UP } from '../level';
import type { Ring } from '../tileFormat';
import type { Block, CarPark, Floor, Gap, Ramp } from './carPark';
import { inside } from './footprints';
import { kartFloor } from './kartHalls';

/**
 * Car parks below the ground. Their driveways are underpasses that end in the dark (underpass.ts); from there on
 * physics asks `cellarAt`, the model and the walls are those of any other car park (`CarPark.under`).
 * Entrances, driveways and the outline of the one at NFM come from OpenStreetMap, the lanes are a guess.
 */

/** Own axes of a car park: `a` along (vx, vz), `b` to the side */
const frame = (x: number, z: number, vx: number, vz: number, side: 1 | -1) => (a: number, b: number): [number, number] => [x + vx * a + vz * side * b, z + vz * a - vx * side * b];
type At = ReturnType<typeof frame>;
const line = (at: At, text: string): Ring => text.trim().split(/\s+/).flatMap((t) => at(...(t.split(',').map(Number) as [number, number])));
const rect = (at: At, a0: number, b0: number, a1: number, b1: number): Ring => [...at(a0, b0), ...at(a1, b0), ...at(a1, b1), ...at(a0, b1)];
/** Letters on the wall over a mouth at (x, z), for those who drive in along (ux, uz) */
const sign = (x: number, z: number, ux: number, uz: number, y: number) => ({ from: [x - uz * 3 - ux * 0.06, z + ux * 3 - uz * 0.06] as [number, number], to: [x + uz * 3 - ux * 0.06, z - ux * 3 - uz * 0.06] as [number, number], y, text: 'PARKING' });
const CEIL = 3.1;

// --- Plac Wolności, beside NFM: two of its levels, with the stairs up to the four pavilions on the square -----------
const n = frame(-8392.8, 3285.2, -0.371, 0.9286, 1);
const N = { ground: -9.1, y: [-6.1, -9.5], a: [30, 62], b: [29.2, 34.3] } as const;
const nfmHole = rect(n, N.a[0], 26.7, N.a[1], 36.8);
/** Room to turn at the ends of the ramps */
const nfmTurns = rect(n, N.a[0] - 18, 26.7, N.a[1] + 18, 36.8);
const nfmStairs: Block[] = ['-8385.9,3314.9 -8389.9,3313.1 -8386.1,3304.6 -8382.1,3306.4', '-8339.5,3335.9 -8343.6,3334.2 -8339.8,3325.7 -8335.8,3327.5', '-8364.7,3391.5 -8370.5,3388.8 -8365.4,3377.5 -8359.5,3380.1', '-8409.1,3371.3 -8415,3368.6 -8409.8,3357.3 -8404,3359.9']
  .map((t) => ({ ring: t.split(/[ ,]/).map(Number), h: CEIL, color: '#8a5a3c' }));
const nfmAisles = ['108,8.5 -4.5,8.5', '-4.5,24 108,24', '108,39.5 -4.5,39.5', '-4.5,55 108,55', '108,71 -4.5,71', '-4.5,8.5 -4.5,71', '108,71 108,8.5'].map((t) => line(n, t));
const nfmWays = ['22,24 22,39.5', '70,39.5 70,24', '22,29.2 30,29.2', '30,34.3 22,34.3', '62,29.2 70,29.2', '70,34.3 62,34.3'].map((t) => line(n, t));
const nfmPark: CarPark = {
  x: -8380, z: 3345, ground: N.ground, under: true, parapet: '#b9b7b1', accent: '#8a5a3c',
  signs: [sign(-8455.6, 3421.7, 0.538, -0.843, -1), sign(-8430.8, 3263.7, 0.917, 0.4, -1.45)],
  floors: N.y.map((y, i): Floor => ({
    y, edge: 'wall', ceil: CEIL, lanes: nfmAisles, blocks: nfmStairs,
    ring: [-8443.8, 3395.1, -8436.2, 3399.9, -8380, 3421.1, -8341.8, 3365.6, -8314, 3322, -8314, 3297, -8358.1, 3279.9, -8373.3, 3274.4, -8389.2, 3277, -8392.8, 3285.2, -8422.1, 3358.6, -8430, 3372],
    ways: i ? nfmWays : [...nfmWays, line(n, '121.8,-2.2 108,8.5'), line(n, '-4.5,0.2 -4.5,8.5')],
    holes: i ? undefined : [nfmHole], above: i ? [nfmHole] : undefined, clear: [nfmTurns],
  })),
  ramps: [
    { half: 2.5, pts: [...n(N.a[0], N.b[0]), N.y[0], ...n(N.a[1], N.b[0]), N.y[1]] },
    { half: 2.5, pts: [...n(N.a[1], N.b[1]), N.y[1], ...n(N.a[0], N.b[1]), N.y[0]] },
  ],
  gaps: [
    { x: -8440, z: 3397.5, r: 3.7, y: N.y[0] }, { x: -8391, z: 3281.1, r: 3.7, y: N.y[0] },
    ...N.y.flatMap((y, i): Gap[] => N.b.map((b) => { const [x, z] = n(N.a[i], b); return { x, z, r: 2.55, y }; })),
  ],
};

// --- Wrocław Główny: one level under the square in front of the station ----------------------------------------------
const p = frame(-7589.2, 2624.6, -0.151, 0.9885, -1);
const pkpY = -5.4;
const [pkpEast, pkpWest] = [p(-13.4, 5), p(158.6, 3.5)];
const pkpPark: CarPark = {
  x: -7618, z: 2700, ground: -9.5, under: true, parapet: '#b9b7b1', accent: '#c98a2b',
  signs: [sign(-7603.4, 2796.1, -0.65, -0.757, -1.1), sign(-7579.6, 2598, -1, 0, -0.7)],
  floors: [{
    y: pkpY, edge: 'wall', ceil: CEIL, ring: line(p, '-13.4,0 155.2,0.6 162,6.4 162,31 -13.4,31'),
    lanes: ['2,7.8 150,7.8', '150,23.2 2,23.2', '150,7.8 150,23.2', '2,23.2 2,7.8'].map((t) => line(p, t)),
    ways: ['-13.4,5 -8,5.4 2,7.8', '158.6,3.5 150,13.5'].map((t) => line(p, t)),
    blocks: [40, 108].map((a) => ({ ring: rect(p, a, 12.5, a + 7, 18.5), h: CEIL, color: '#c98a2b' })),
  }],
  ramps: [],
  gaps: [{ x: pkpEast[0], z: pkpEast[1], r: 3.7, y: pkpY }, { x: pkpWest[0], z: pkpWest[1], r: 3.7, y: pkpY }],
};

// --- Wroclavia: the kart track on its level -2 ----------------------------------------------------------------------
const kartPitlane = kartFloor('pitlane', -9.8, '#8d2f86', '#e0368f', true);

export const CELLARS = { nfmPark, pkpPark, kartPitlane };

/** From this height above its top floor on one is on the ground above it, not in it */
const ON_TOP = 2.6;
interface Cellar { park: CarPark; box: [number, number, number, number]; top: number; low: number }
const cellars: Cellar[] = Object.values(CELLARS).map((park) => {
  const xs = park.floors.flatMap((f) => f.ring.filter((_, i) => !(i % 2)));
  const zs = park.floors.flatMap((f) => f.ring.filter((_, i) => i % 2));
  const ys = park.floors.map((f) => f.y + park.ground);
  return { park, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], top: Math.max(...ys), low: Math.min(...ys) };
});

function onRamp(r: Ramp, x: number, z: number): number {
  for (let i = 3; i < r.pts.length; i += 3) {
    const [dx, dz] = [r.pts[i] - r.pts[i - 3], r.pts[i + 1] - r.pts[i - 2]];
    const l2 = dx * dx + dz * dz;
    const t = ((x - r.pts[i - 3]) * dx + (z - r.pts[i - 2]) * dz) / l2;
    if (t < 0 || t > 1 || Math.abs((x - r.pts[i - 3]) * dz - (z - r.pts[i - 2]) * dx) > r.half * Math.sqrt(l2)) continue;
    return r.pts[i - 1] + (r.pts[i + 2] - r.pts[i - 1]) * t;
  }
  return NaN;
}

/** Height of the floor for somebody at height `near` in a car park below the ground, or NaN: not in one. Seen from above (NaN) or from far below one is on the ground */
export function cellarAt(x: number, z: number, near: number): number {
  for (const { park, box, top, low } of cellars) {
    if (x < box[0] || x > box[2] || z < box[1] || z > box[3] || !(near < top + ON_TOP) || near < low - 20) continue;
    let best = NaN;
    let lowest = NaN;
    const add = (y: number) => {
      if (!(y > lowest)) lowest = y;
      if (y <= near + STEP_UP && !(y < best)) best = y;
    };
    for (const f of park.floors) if (inside(x, z, f.ring) && !f.holes?.some((h) => inside(x, z, h))) add(f.y + park.ground);
    for (const r of park.ramps) { const y = onRamp(r, x, z); if (y === y) add(y + park.ground); }
    return best === best ? best : lowest;
  }
  return NaN;
}
