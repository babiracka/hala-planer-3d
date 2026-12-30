import { isInPoznan, POZNAN_BOUNDS } from './poznanTrack';

/**
 * How often one player's position goes to another one. The host decides, separately for every pair
 * (netRelay.ts). All the thresholds are here.
 */

/** 0 = within sight, 1 = further away, 2 = somewhere else entirely */
export type NetTier = 0 | 1 | 2;

/** Positions a second, by tier */
export const TIER_HZ = [30, 10, 2] as const;
export const TIER_INTERVAL_MS = TIER_HZ.map((hz) => 1000 / hz);

/** Closer than `in` = that tier; it is left only beyond `out`. The fog ends at 480 m, so tier 0 is all one can see */
const NEAR_M = { in: 500, out: 600 };
const MID_M = { in: 2000, out: 2400 };
/** The whole of Tor Poznań counts as within sight; once in, this much further out still does (m) */
const POZNAN_MARGIN_M = 80;

/**
 * A crowd is a room with more players than a room of friends holds (the open server). There a position costs too much to
 * go 30 times a second to everybody in sight, so tier 0 is for those who may touch each other soon (`mayTouch`), and
 * at most for this many of the nearest. The rest in sight have tier 1, and beyond the second number tier 2
 */
export const CROWD = [16, 40] as const;
/** Who may touch whom is worked out this often (ms), and holds at least this long: a gap in a drift opens and closes */
export const TOUCH_EVERY_MS = 250;
export const TOUCH_KEPT_MS = 1500;
/** In a crowd, what is not urgent goes out together, this often (ms) */
export const CROWD_BEAT_MS = 100;

const TOUCH_M = 60;
/** On the way to each other: closer than PASS_M within this many seconds */
const TOUCH_S = 3;
const PASS_M = 20;

export interface MovingPoint extends NetPoint {
  vx?: number;
  vz?: number;
}

/** Side by side, or soon to be at this speed and direction */
export function mayTouch(a: MovingPoint, b: MovingPoint): boolean {
  const x = b.x - a.x;
  const z = b.z - a.z;
  if (x * x + z * z < TOUCH_M * TOUCH_M) return true;
  const vx = (b.vx ?? 0) - (a.vx ?? 0);
  const vz = (b.vz ?? 0) - (a.vz ?? 0);
  const v2 = vx * vx + vz * vz;
  if (v2 < 1) return false;
  const t = Math.min(TOUCH_S, -(x * vx + z * vz) / v2);
  return t > 0 && Math.hypot(x + vx * t, z + vz * t) < PASS_M;
}

/** How often everybody samples their own position. Seated players are drawn with the car: their pose matters little */
export const SEND_HZ = { car: 30, walk: 30, passenger: 10, driver: 2 } as const;

export interface NetPoint {
  x: number;
  z: number;
}

function onPoznan(p: NetPoint, margin: number): boolean {
  const b = POZNAN_BOUNDS;
  return margin === 0
    ? isInPoznan(p.x, p.z)
    : p.x >= b.X_MIN - margin && p.x <= b.X_MAX + margin && p.z >= b.Z_MIN - margin && p.z <= b.Z_MAX + margin;
}

/** `prev`: the pair's tier so far, null for a new pair. Unknown position = as if close */
export function tierFor(prev: NetTier | null, a: NetPoint | null, b: NetPoint | null): NetTier {
  if (!a || !b) return 0;
  const d = Math.hypot(a.x - b.x, a.z - b.z);
  const margin = prev === 0 ? POZNAN_MARGIN_M : 0;
  if (d < (prev === 0 ? NEAR_M.out : NEAR_M.in) || (onPoznan(a, margin) && onPoznan(b, margin))) return 0;
  return d < (prev !== null && prev <= 1 ? MID_M.out : MID_M.in) ? 1 : 2;
}
