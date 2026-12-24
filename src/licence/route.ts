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

const pointAt = (d: number): Position => {
  const i = Math.max(1, ALONG.findIndex((a) => a >= Math.min(d, ALONG[LAST])));
  const [a, b] = [WAY[i - 1], WAY[i]];
  const t = Math.max(0, d - ALONG[i - 1]) / Math.max(0.01, ALONG[i] - ALONG[i - 1]);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
};
/** Sharper than this is worth a word (rad) */
const TURN = 0.87;
/** The turns of the way, `at` metres from the start */
export const TURNS: ReadonlyArray<{ at: number; left: boolean }> = (() => {
  const out: Array<{ at: number; end: number; bend: number }> = [];
  for (let d = 16; d < ALONG[LAST] - 16; d += 2) {
    const [a, b, c] = [pointAt(d - 16), pointAt(d), pointAt(d + 16)];
    const turn = Math.atan2(c.x - b.x, c.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z);
    const bend = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(bend) < TURN) continue;
    const before = out[out.length - 1];
    if (!before || d - before.end > 30) { out.push({ at: d, end: d, bend }); continue; }
    before.end = d;
    if (Math.abs(bend) > Math.abs(before.bend)) { before.at = d; before.bend = bend; }
  }
  return out.map(({ at, bend }) => ({ at, left: bend > 0 }));
})();
export const metresDone = (at: number): number => ALONG[at];
