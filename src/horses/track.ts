import type { SolidBox } from '../fuel/stations';

/**
 * Tor Wyścigów Konnych Partynice where it really is: the turf, its paths and the stands are in the city tiles
 * (© OpenStreetMap contributors). The course runs clockwise just outside the path along the inner edge of the turf.
 * A leaf module.
 */
const PATH: ReadonlyArray<readonly [x: number, z: number]> = [
  [-2978.7, 4882.8], [-2955.8, 4798.9], [-2948.8, 4782.2], [-2937.4, 4766.4], [-2924.9, 4754.4], [-2910, 4745.1], [-2896.6, 4740.1],
  [-2881.3, 4736.3], [-2856.5, 4737.2], [-2760.8, 4767.7], [-2665.1, 4798.3], [-2569.5, 4828.8], [-2471.3, 4859.9], [-2373.2, 4890.9],
  [-2275, 4921.9], [-2258.9, 4929.2], [-2245.9, 4939.2], [-2232.9, 4956.4], [-2222.9, 4977.8], [-2215.8, 5001.8], [-2213.8, 5018.1],
  [-2217.9, 5042.6], [-2247.6, 5136.1], [-2256.5, 5153.3], [-2271.9, 5172.5], [-2293.3, 5188.4], [-2324.6, 5199.6], [-2350.7, 5201.2],
  [-2479.3, 5177], [-2607.8, 5152.9], [-2736.3, 5128.7], [-2835.4, 5109.1], [-2934.5, 5089.5], [-2951.7, 5083.1], [-2972.7, 5068.5],
  [-2987.2, 5053.6], [-2997.1, 5040.3], [-3001.4, 5026.9], [-3004.2, 5001.4], [-3002, 4973.7],
];
/** From the path to the rail (m) */
const RAIL_OFF = 4;
const STEP = 5;

type Points = Array<[number, number]>;
/** Points of a closed line every `STEP` or so, and its length */
function even(line: ReadonlyArray<readonly [number, number]>): { pts: Points; length: number } {
  const at = [0];
  line.forEach(([x, z], i) => { const [nx, nz] = line[(i + 1) % line.length]; at.push(at[i] + Math.hypot(nx - x, nz - z)); });
  const length = at[line.length];
  const n = Math.round(length / STEP);
  let i = 0;
  const pts = Array.from({ length: n }, (_, k): [number, number] => {
    const s = (k * length) / n;
    while (at[i + 1] <= s) i++;
    const [a, b, u] = [line[i], line[(i + 1) % line.length], (s - at[i]) / (at[i + 1] - at[i])];
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  });
  return { pts, length };
}
function smooth(pts: Points): Points {
  const n = pts.length;
  return pts.map((_, i) => {
    const sum: [number, number] = [0, 0];
    for (let k = -4; k <= 4; k++) { const p = pts[(i + k + n) % n]; sum[0] += p[0] / 9; sum[1] += p[1] / 9; }
    return sum;
  });
}
/** Clockwise seen from above with north up: outwards is to the left of the run */
function outward(pts: Points, i: number): [number, number] {
  const [a, b] = [pts[(i - 1 + pts.length) % pts.length], pts[(i + 1) % pts.length]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
}
const middle = smooth(even(PATH).pts);
const RAIL = even(middle.map(([x, z], i) => { const [nx, nz] = outward(middle, i); return [x + nx * RAIL_OFF, z + nz * RAIL_OFF] as [number, number]; }));
const OUT = RAIL.pts.map((_, i) => outward(RAIL.pts, i));
/** Once around along the rail (m) */
export const LAP = RAIL.length;

export interface Spot { x: number; z: number; /** Along the run; local +Z is ahead */ rotY: number }
/** `s` metres along the rail, `off` metres outside it */
export function railAt(s: number, off: number, out: Spot = { x: 0, z: 0, rotY: 0 }): Spot {
  const n = RAIL.pts.length;
  const k = ((((s / LAP) % 1) + 1) % 1) * n;
  const i = Math.floor(k) % n;
  const j = (i + 1) % n;
  const u = k - Math.floor(k);
  const nx = OUT[i][0] + (OUT[j][0] - OUT[i][0]) * u;
  const nz = OUT[i][1] + (OUT[j][1] - OUT[i][1]) * u;
  out.x = RAIL.pts[i][0] + (RAIL.pts[j][0] - RAIL.pts[i][0]) * u + nx * off;
  out.z = RAIL.pts[i][1] + (RAIL.pts[j][1] - RAIL.pts[i][1]) * u + nz * off;
  out.rotY = Math.atan2(-nz, nx);
  return out;
}

/** The finish: where the straight in front of the stands passes this x */
const FINISH_X = -2840;
export const FINISH_S = (RAIL.pts.reduce((best, p, i) => (p[1] > 5000 && Math.abs(p[0] - FINISH_X) < Math.abs(RAIL.pts[best][0] - FINISH_X) ? i : best), RAIL.pts.findIndex((p) => p[1] > 5000)) * LAP) / RAIL.pts.length;
/** One lap and the run-up to the first pass of the stands */
export const RUN_UP = 100;
export const DISTANCE = LAP + RUN_UP;
export const START_S = FINISH_S - RUN_UP;
export const FINISH: Spot = railAt(FINISH_S, 0);

/** The betting office faces the course, the board on the infield faces the stands. Width along the course, length across */
const facing = (s: number, off: number, turn: number) => { const p = railAt(s, off); return { x: p.x, z: p.z, rotY: p.rotY + turn }; };
export const BOOTH = { ...facing(FINISH_S + 4, 48, -Math.PI / 2), width: 7, length: 3 };
export const BOARD = { ...facing(FINISH_S + 14, -16, Math.PI / 2), width: 16, length: 0.6 };
const SOLIDS: readonly SolidBox[] = [BOOTH, BOARD];
const NONE: readonly SolidBox[] = [];
export const partyniceSolids = (x: number, z: number): readonly SolidBox[] =>
  (Math.abs(x - FINISH.x) < 100 && Math.abs(z - FINISH.z) < 100 ? SOLIDS : NONE);

const before = (d: number) => ({ x: BOOTH.x + Math.sin(BOOTH.rotY) * d, z: BOOTH.z + Math.cos(BOOTH.rotY) * d });
export const PARTYNICE = { id: 'partynice', name: 'Tor Partynice' } as const;
export const partyniceGoal = () => ({ ...before(5), name: PARTYNICE.name, radius: 14 });
const REACH = 4.5;
export function isAtBooth(x: number, z: number, reach = REACH): boolean {
  const door = before(2.5);
  return Math.hypot(door.x - x, door.z - z) < reach;
}
export const finishDistance = (x: number, z: number): number => Math.hypot(x - FINISH.x, z - FINISH.z);
