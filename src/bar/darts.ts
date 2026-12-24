/** Darts, 301 with a straight finish: the board, the score and the opponent. Lengths in mm from the bull. No React */
import { gauss } from './pool.ts';

export const START = 301;
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** Outer edges: bull, 25, the treble ring from and to, the double ring from and to */
export const RINGS = { bull: 6.35, outer: 15.9, treble0: 99, treble1: 107, double0: 162, double1: 170 } as const;
export const BOARD_R = 225;

export interface Hit { x: number; y: number; points: number; label: string }

export function hitAt(x: number, y: number): Hit {
  const r = Math.hypot(x, y);
  const is = (points: number, label: string): Hit => ({ x, y, points, label });
  if (r <= RINGS.bull) return is(50, 'Środek');
  if (r <= RINGS.outer) return is(25, '25');
  if (r > RINGS.double1) return is(0, 'Pudło');
  // y goes down, 20 is on top
  const n = ORDER[Math.round((Math.atan2(x, -y) / (2 * Math.PI)) * 20 + 20) % 20];
  if (r >= RINGS.double0) return is(n * 2, `D${n}`);
  if (r >= RINGS.treble0 && r <= RINGS.treble1) return is(n * 3, `T${n}`);
  return is(n, String(n));
}

/** Points left after a dart; null = too many, the whole turn is lost */
export const after = (left: number, hit: Hit): number | null => (hit.points > left ? null : left - hit.points);

export function pointOf(n: number, r: number): { x: number; y: number } {
  const a = (ORDER.indexOf(n) / 20) * 2 * Math.PI;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
}

/** How far the opponent's darts stray (mm) */
const HAND = 14;
export function botDart(left: number): Hit {
  const aim = left > 60 ? pointOf(20, 103) : left > 20 ? pointOf(20, 134) : pointOf(left, 134);
  return hitAt(aim.x + gauss() * HAND, aim.y + gauss() * HAND);
}

/** The hand is never still: where the sight has drifted to by now (mm) */
export function sway(t: number): { x: number; y: number } {
  return {
    x: 17 * Math.sin(t * 1.9) + 9 * Math.sin(t * 4.3 + 1),
    y: 17 * Math.sin(t * 2.6 + 2) + 9 * Math.cos(t * 3.7),
  };
}
