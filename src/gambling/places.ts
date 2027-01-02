import { localPlayerPose } from '../utils/playerPresence';
import { OLYMPIC } from '../city/landmarks/plans';
import { stationsAt, atmAt } from '../fuel/stations';
import { BOOTH, isAtBooth, PARTYNICE } from '../horses/track';

/**
 * Casinos where Wrocław has them: addresses from the Ministry of Finance's list of licences (March 2025), names made up.
 * Each point lies on the street wall of that building in the city tiles, local +Z looks away from it. The three metres
 * in front were clear of streets, trees and other houses.
 */
export interface Casino { id: string; name: string; address: string; x: number; z: number; rotY: number }
export const CASINOS: readonly Casino[] = [
  { id: 'pilsudskiego', name: 'Pod Zerem', address: 'Piłsudskiego 66', x: -7796.5, z: 3140.81, rotY: 1.308 },
  { id: 'rzeznicza', name: 'Złoty Żeton', address: 'Rzeźnicza 1', x: -8813.2, z: 3363.63, rotY: -0.246 },
  { id: 'olawska', name: 'Ostatnia Stówa', address: 'Oławska 2', x: -8681.71, z: 2965.41, rotY: 1.26 },
];

const REACH = 4;
const inFront = (c: Pick<Casino, 'x' | 'z' | 'rotY'>, d: number) => ({ x: c.x + Math.sin(c.rotY) * d, z: c.z + Math.cos(c.rotY) * d });

export type VenueKind = 'casino' | 'station' | 'speedway' | 'horses';
export interface Venue { id: string; name: string; kind: VenueKind; chips: readonly number[] }
const CASINO_CHIPS = [50, 100, 500, 1000, 5000];
const STATION_CHIPS = [10, 20, 50, 100, 200];
const TOTE: Venue = { id: PARTYNICE.id, name: 'Totalizator Partynice', kind: 'horses', chips: [10, 50, 100, 500, 1000] };

const SPEEDWAY = 'Zakłady żużlowe';

const venues = new Map<string, Venue>();
function venue(id: string, name: string, kind: VenueKind): Venue {
  let v = venues.get(id);
  if (!v) venues.set(id, (v = { id, name, kind, chips: kind === 'station' ? STATION_CHIPS : CASINO_CHIPS }));
  return v;
}

/** Where one can gamble right here, on foot: a casino's door, the betting office of the race course, the bookmaker at the speedway track, or the slot machine beside a station's cash machine */
export function venueAt(x: number, z: number): Venue | null {
  if (localPlayerPose.mode !== 'walk') return null;
  for (const c of CASINOS) {
    const door = inFront(c, 1.5);
    if (Math.hypot(door.x - x, door.z - z) < REACH) return venue(c.id, `Kasyno ${c.name}`, 'casino');
  }
  if (isAtBooth(x, z)) return TOTE;
  const hut = inFront(OLYMPIC.betting, 1.5);
  if (Math.hypot(hut.x - x, hut.z - z) < REACH) return venue('speedway', SPEEDWAY, 'speedway');
  return slotsAt(x, z);
}
function slotsAt(x: number, z: number): Venue | null {
  const s = stationsAt(x, z).length ? atmAt(x, z) : null;
  return s && venue(s.id, s.name, 'station');
}

/** Where its door or window is. Null for a slot machine: those stand at the cash machine */
export const venuePlace = (v: Venue): { x: number; z: number } | null =>
  (v.kind === 'casino' ? CASINOS.find((c) => c.id === v.id) ?? null : v.kind === 'speedway' ? OLYMPIC.betting : v.kind === 'horses' ? BOOTH : null);

/** A car stops further from the window than one stands on foot */
const CAR_REACH = 12;
/** The place to get out for, seen from a car. Not the slot machines: one stops at a station for other things */
export function venueFromCar(x: number, z: number): string | null {
  for (const c of CASINOS) if (Math.hypot(c.x - x, c.z - z) < CAR_REACH) return `Kasyno ${c.name}`;
  if (isAtBooth(x, z, CAR_REACH)) return TOTE.name;
  return Math.hypot(OLYMPIC.betting.x - x, OLYMPIC.betting.z - z) < CAR_REACH ? SPEEDWAY : null;
}

export const nearestCasino = (x: number, z: number): Casino =>
  CASINOS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
export const casinoGoal = (c: Casino) => ({ ...inFront(c, 3), name: `Kasyno ${c.name}`, radius: 12 });
export const speedwayGoal = () => ({ ...inFront(OLYMPIC.betting, 3), name: SPEEDWAY, radius: 12 });
