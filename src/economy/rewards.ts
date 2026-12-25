import type { RaceState } from '../race/types';
import type { TandemState } from '../tandem/types';

/** For each star at the moment the police loses us (zł) */
export const ESCAPE_PER_STAR = 400;
export const DISCOVERY = 750;
/** A sight visited for the first time (src/sights) */
export const SIGHT = 500;
/** First, second and third star of an average speed check (zł): in full once, after that `STAR_AGAIN` */
export const ZONE_STAR = [500, 1000, 2500];
/** The same for a race against a tram */
export const TRAM_STAR = [300, 500, 1000];

/** The same for a stunt jump */
export const JUMP_STAR = [500, 1000, 2500];
/** For each star that was won before and is won again */
const STAR_AGAIN = 100;
export const starPrize = (pay: readonly number[], before: number, stars: number): number =>
  pay.slice(before, stars).reduce((sum, zl) => sum + zl, 0) + Math.min(before, stars) * STAR_AGAIN;

/** A timed lap, half as much as the same way in a race, and what a beaten record adds */
export const LAP_RECORD = 1000;
export const lapPrize = (metres: number): number => Math.round((metres * 0.4) / 10) * 10;

/** A race against a fast driver met in town (src/racers) */
export const STREET_WIN = 800;
export const CHAMELEON_WIN = 2000;
export const CHAMELEON_LOSS = 500;
/** The driving test: passed for the first time, passed again, and for the friend who was the examiner */
export const EXAM_FIRST = 1000;
export const EXAM_AGAIN = 300;
export const EXAMINER_PAY = 300;
/** A new record of ours at a speed camera; the fine comes all the same */
export const RADAR_RECORD = 200;
export const BARN_FOUND = 1500;
export const BARN_REBUILT = 3000;
/** Faster than the ghost out of a link, once for each ghost */
export const GHOST_BEATEN = 1000;
/** A customer of a courier run (src/courier) by the way to them, and what all of them in time add */
export const COURIER_BONUS = 1000;
export const courierPay = (metres: number): number => Math.round((500 + metres * 0.8) / 10) * 10;
/** Pushed a friend's car out of a ditch */
export const PUSHED_OUT = 300;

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
/** With nobody to beat it is worth as much as a timed lap */
const PER_METRE_ALONE = 0.4;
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
  const pot = metres * (race.route.legs?.length ?? 1) * (race.drivers.length > 1 ? PER_METRE : PER_METRE_ALONE) + (race.drivers.length - 1) * PER_RIVAL;
  return { sum: Math.round((pot * (PLACE[place] ?? PLACE[3])) / 10) * 10, place: place + 1 };
}
