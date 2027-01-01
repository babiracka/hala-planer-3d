import { LINE } from '../city/tileFormat';
import { signs } from '../city/signs';
import roundabouts from './roundabouts.json';

/**
 * Who goes first where no light decides, by the Polish rules: whoever is on a roundabout, then the main street before
 * the lesser one (as the give-way triangles of city/markings.ts are painted), else whoever comes from the right; and
 * one who turns left lets the oncoming ones pass, one who turns round everybody. Trams go before all of them.
 */
export const ON_RING = 100;
export const TRAM = 200;

/** What a street is, by how fast the traffic goes on it (SPEED in build-traffic.mjs); a speed bump tells nothing */
export const rankOfSpeed = (v: number): number =>
  (v > 20 ? LINE.motorway : v > 16 ? LINE.trunk : v > 13.5 ? LINE.primary : v > 12.5 ? LINE.secondary : v > 10 ? LINE.tertiary : 0);

/** Is somebody here, heading (ux, uz), going round a roundabout? */
export function isOnRing(x: number, z: number, ux: number, uz: number): boolean {
  for (const [cx, cz, r] of roundabouts) {
    const [dx, dz] = [x - cx, z - cz];
    const d = Math.hypot(dx, dz);
    // Along the ring rather than in or out of it, and to the left
    if (Math.abs(d - r) < 3.2 && d > 0.1 && (dz * ux - dx * uz) / d > 0.85) return true;
  }
  return false;
}

/** One who comes up to a place where two ways meet: from which street, in which direction, and turning how far (rad, above 0 = left) */
export interface Comer { rank: number; yaw: number; turn: number; /** Has lights at this junction */ lit: boolean }
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const LEFT = 0.5;
const ROUND = 2.1;

/** Does `a` have to let `b` go first? Null = the rules do not say */
export function givesWay(a: Comer, b: Comer): boolean | null {
  if (a.rank >= ON_RING || b.rank >= ON_RING) return a.rank === b.rank ? null : a.rank < b.rank;
  const [ra, rb] = [Math.abs(a.turn) > ROUND, Math.abs(b.turn) > ROUND];
  if (ra !== rb) return ra;
  const from = wrap(b.yaw - a.yaw);
  const oncoming = Math.abs(from) > 2.36;
  if (a.rank !== b.rank && !(oncoming && a.lit && b.lit)) return a.rank < b.rank;
  if (oncoming) {
    const [la, lb] = [a.turn > LEFT, b.turn > LEFT];
    return la === lb ? null : la;
  }
  // From the right = heading to our left
  return Math.abs(from) < 0.3 ? null : from > 0;
}

/** The sign stands this far before the middle of its zebra, and a car stops so far before it (m) */
const SIGN_TO_ZEBRA = 3.5;
const WALK_BACK = 3;
/**
 * Metres from (x, z), heading (ux, uz), to where a car has to stop for somebody on foot at (px, pz): on a zebra, or at
 * the kerb in front of it. Infinity = they are not at one. Zebras are known by their signs (city/signs.ts).
 */
export function zebraBefore(x: number, z: number, ux: number, uz: number, px: number, pz: number): number {
  const across = (px - x) * -uz + (pz - z) * ux;
  if (across > 4.2 || across < -7) return Infinity;
  const along = (px - x) * ux + (pz - z) * uz;
  let best = Infinity;
  signs.some(px - 14, pz - 14, px + 14, pz + 14, (l: Float64Array, i: number) => {
    // It looks at the drivers it is for
    if (Math.sin(l[i + 3]) * ux + Math.cos(l[i + 3]) * uz > -0.8) return false;
    const at = (l[i] - x) * ux + (l[i + 1] - z) * uz + SIGN_TO_ZEBRA;
    if (Math.abs(at - along) < 3.5) best = Math.min(best, at - WALK_BACK);
    return false;
  });
  return best;
}
