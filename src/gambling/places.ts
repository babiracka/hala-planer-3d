import { localPlayerPose } from '../utils/playerPresence';
import { stationsAt, atmAt } from '../fuel/stations';
import { isAtBooth, PARTYNICE } from '../horses/track';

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
const inFront = (c: Casino, d: number) => ({ x: c.x + Math.sin(c.rotY) * d, z: c.z + Math.cos(c.rotY) * d });

export interface Venue { id: string; name: string; casino: boolean; chips: readonly number[]; /** The betting office of the race course */ horses?: boolean }
const CASINO_CHIPS = [50, 100, 500, 1000, 5000];
const STATION_CHIPS = [10, 20, 50, 100, 200];
const TOTE: Venue = { id: PARTYNICE.id, name: 'Totalizator Partynice', casino: false, chips: [10, 50, 100, 500, 1000], horses: true };

const venues = new Map<string, Venue>();
function venue(id: string, name: string, casino: boolean): Venue {
  let v = venues.get(id);
  if (!v) venues.set(id, (v = { id, name, casino, chips: casino ? CASINO_CHIPS : STATION_CHIPS }));
  return v;
}

/** Where one can gamble right here, on foot: a casino's door, the betting office of the race course, or the slot machine beside a station's cash machine */
export function venueAt(x: number, z: number): Venue | null {
  if (localPlayerPose.mode !== 'walk') return null;
  for (const c of CASINOS) {
    const door = inFront(c, 1.5);
    if (Math.hypot(door.x - x, door.z - z) < REACH) return venue(c.id, `Kasyno ${c.name}`, true);
  }
  if (isAtBooth(x, z)) return TOTE;
  const s = stationsAt(x, z).length ? atmAt(x, z) : null;
  return s && venue(s.id, s.name, false);
}

export const nearestCasino = (x: number, z: number): Casino =>
  CASINOS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
export const casinoGoal = (c: Casino) => ({ ...inFront(c, 3), name: `Kasyno ${c.name}`, radius: 12 });
