import type { Position } from '../gps/roads';
import points from './route.json';

/** The way of the driving test: real streets round the test centre in Wrocław (scripts/city/build-exam.mjs) */
const WAY: readonly Position[] = (points as Array<[number, number]>).map(([x, z]) => ({ x, z }));
/** Metres from the start to every point */
const ALONG = WAY.reduce<number[]>((sum, p, i) => {
  sum.push(i ? sum[i - 1] + Math.hypot(p.x - WAY[i - 1].x, p.z - WAY[i - 1].z) : 0);
  return sum;
}, []);

/** The test centre: WORD, ul. Łagiewnicka. The way starts and ends in front of it */
export const EXAM_START = { x: WAY[0].x, z: WAY[0].z, name: 'WORD Wrocław, egzamin na prawo jazdy' };
/** Where its sign stands, to the right of who sets off, and the way they look */
export const EXAM_SIGN = (() => {
  const [a, b] = [WAY[0], WAY[2]];
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  return { x: a.x - Math.cos(yaw) * 4.4, z: a.z + Math.sin(yaw) * 4.4, yaw };
})();

const LAST = WAY.length - 1;
/** Off the way less than this still counts, and this much of it can be cut short at a time (m) */
const NEAR = 18;
const WINDOW = 150;

/** The point reached, never going back. `at`: the one before */
export function advance(at: number, x: number, z: number): number {
  let best = NEAR;
  let found = at;
  for (let i = at; i <= LAST && ALONG[i] - ALONG[at] < WINDOW; i++) {
    const d = Math.hypot(WAY[i].x - x, WAY[i].z - z);
    if (d < best) { best = d; found = i; }
  }
  return found;
}
export const metresLeft = (at: number): number => ALONG[LAST] - ALONG[at];
/** For GPS: what is still ahead */
export const wayAhead = (at: number): Position[] => WAY.slice(Math.min(LAST, at + 1));
