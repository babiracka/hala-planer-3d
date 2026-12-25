import type { RaceState } from '../race/types';
import type { TandemState } from '../tandem/types';

/** For each star at the moment the police loses us (zł) */
export const ESCAPE_PER_STAR = 400;
export const DISCOVERY = 750;
/** First, second and third star of an average speed check, each once (zł) */
export const ZONE_STAR = [500, 1000, 2500];
/** The same for a race against a tram, each once on a stretch */
export const TRAM_STAR = [300, 500, 1000];

/** The same for a stunt jump, each once on a ramp */
export const JUMP_STAR = [500, 1000, 2500];

/** Best car of a meet (src/meet), by how many were judged */
export const meetPrize = (cars: number): number => 500 + 500 * Math.min(8, cars);

/** Drift in a pair (src/tandem): for every point, less for those chasing their own ghost, and for beating the other one */
const [PAIR_POINT, SOLO_POINT, PAIR_WIN] = [5, 2, 800];
export const tandemPrize = (match: TandemState, seat: number, points: number): number =>
  Math.round((points * (match.solo ? SOLO_POINT : PAIR_POINT) + (!match.solo && !match.quit && match.winner === seat ? PAIR_WIN : 0)) / 10) * 10;

const EVENT_PLACE = [1, 0.5, 0.3];
/** An event for the room (src/events): place from 1, and how many took part */
export const eventPrize = (place: number, players: number): number =>
  Math.round(((2000 + 500 * Math.min(8, players)) * (EVENT_PLACE[place - 1] ?? 0.1)) / 10) * 10;
/** What everybody pays after wrecking the city together, always less than the winner gets */
export const billFine = (damage: number): number => Math.round(Math.max(100, Math.min(800, damage * 0.03)) / 10) * 10;

const PER_METRE = 0.8;
const PER_RIVAL = 600;
const PLACE = [1, 0.6, 0.4, 0.25];
const DRAG_M = 402;

/** What finishing a race is worth: its length, how many we raced against, and the place. A co-driver gets as much as the driver */
export function racePrize(race: RaceState, peerId: string | null): { sum: number; place: number } | null {
  const place = race.drivers.findIndex((d) => d.peerId === peerId || (peerId !== null && d.coDriver?.peerId === peerId));
  if (race.phase !== 'finished' || place < 0 || race.drivers[place].status !== 'finished') return null;
  const { points, mode, laps } = race.route;
  const loop = mode === 'circuit' ? [...points, points[0]] : points;
  const once = loop.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - loop[i].x, p.z - loop[i].z), 0);
  const metres = mode === 'drag' ? DRAG_M : once * (mode === 'circuit' ? laps : 1);
  const pot = metres * (race.route.legs?.length ?? 1) * PER_METRE + (race.drivers.length - 1) * PER_RIVAL;
  return { sum: Math.round((pot * (PLACE[place] ?? PLACE[3])) / 10) * 10, place: place + 1 };
}
