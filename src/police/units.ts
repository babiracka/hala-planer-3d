import { FLEET } from '../traffic/trafficFleet';

/** Police cars that are not on the timetable of the traffic: parked with a speed gun, chasing somebody, or driving home */
export interface Unit {
  /** Starts with `police:` */
  id: string;
  /** patrol = parked at its post, chase = after the player here, block = across the road ahead of them, home = done, guest = somebody else's chase */
  role: 'patrol' | 'chase' | 'block' | 'home' | 'guest';
  /** Place in the car pack of the traffic (trafficModels.ts) */
  model: number;
  width: number; length: number;
  x: number; z: number; y: number; yaw: number; pitch: number;
  vx: number; vz: number;
  /** Speed along its heading (m/s) */
  v: number;
  /** Shoved by a collision (m/s), dies down */
  px: number; pz: number;
  siren: boolean;
  braking: boolean;
  scale: number;
  dist: number;
  /** Where it is on the player's trail; how long it has not got any further */
  at: number;
  idle: number;
  /** After running into a wall it follows the trail for a while, until then (s) */
  onTrail: number;
  /** What it is up to next to the player: spin them round, or get in front and brake. Until when (s), and on which side (1 = left) */
  move: 'ram' | 'block';
  until: number;
  side: 1 | -1;
  /** After a hit it falls back until then (s) */
  calm: number;
  /** Home: its lane, a place in `routes`, and the time on it */
  lane: { route: number; tau: number } | null;
  since: number;
}

/** audi_police and mercedes_police of the fleet */
const CAR = 22;
const VAN = 23;
export const isPoliceModel = (model: number): boolean => model === CAR || model === VAN;
export const policeModel = (van: boolean): number => (van ? VAN : CAR);

export const units = new Map<string, Unit>();
const MAX_STEP = 2.2;

export function makeUnit(id: string, role: Unit['role'], model: number, x: number, z: number, y: number, yaw: number, now: number): Unit {
  const { width, length } = FLEET[model];
  const u: Unit = {
    id, role, model, width, length, x, z, y, yaw, pitch: 0, vx: 0, vz: 0, v: 0, px: 0, pz: 0, siren: role !== 'patrol' && role !== 'home',
    braking: false, scale: 1, dist: 0, at: -1, idle: 0, onTrail: 0, move: 'ram', until: 0, side: 1, calm: 0, lane: null, since: now,
  };
  units.set(id, u);
  return u;
}

/** For collisions with cars and people, like `forTrafficNear`. `y`: level of the one who asks */
export function forPoliceNear(x: number, z: number, y: number, radius: number, fn: (u: Unit) => void): void {
  units.forEach((u) => {
    if (u.scale === 1 && Math.abs(u.x - x) < radius && Math.abs(u.z - z) < radius && !(Math.abs(u.y - y) > MAX_STEP)) fn(u);
  });
}
