import type { EventState } from './types';

/** Those who take part, best first; without points at the end */
export const ranking = (s: EventState): Array<{ slot: number; points: number }> =>
  s.in.map((slot) => ({ slot, points: pointsOf(s, slot) })).sort((a, b) => b.points - a.points);
export const pointsOf = (s: EventState, slot: number): number => Math.round(s.score.find(([who]) => who === slot)?.[1] ?? 0);

/** From 1; level on points is the same place. 0 = took no part or has no points */
export function placeOf(s: EventState, slot: number): number {
  const own = pointsOf(s, slot);
  return s.in.includes(slot) && own > 0 ? 1 + s.in.filter((other) => pointsOf(s, other) > own).length : 0;
}
