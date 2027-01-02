import { isInWorld } from '../city/bounds';
import type { MapLine, MapPoint } from '../utils/mapLayers';
import { buildRoads, distance, type CityStreets, type Position, type Traveller, type Turn, type Way } from './roads';

export interface GpsGoal extends Position {
  name: string;
  radius?: number;
  /** A given way instead of the shortest one: what is left of it. Whoever set it says when it is over */
  via?: () => Position[];
}
export interface Guidance {
  goal: GpsGoal;
  path: Position[];
  ahead: Position;
  distance: number;
  /** Seconds left at the pace of an ordinary drive, 0 = unknown */
  seconds: number;
  /** The next turn and the one after it; none on a given way */
  turns: Turn[];
  arrived: boolean;
}

let city: readonly MapLine[] = [];
let carriageways: ReadonlyArray<readonly MapPoint[]> = [];
let streets: readonly CityStreets[] = [];
let roads: ReturnType<typeof buildRoads> | undefined;
let route: ((from: Traveller) => Way) | undefined;
let goal: GpsGoal | null = null;
let guidance: Guidance | null = null;
let last: Position | undefined;
let refresh = 0;
let arrivedAt = 0;

/**
 * `oneWay`: carriageways of a dual road leading out of the city, there and back.
 * `all`: every street of the cities (public/gps-city.bin, gps-poznan.bin); without that of Wrocław `lines` have to hold the main ones
 */
export function setGpsRoads(lines: readonly MapLine[], oneWay: ReadonlyArray<readonly MapPoint[]> = [], all: readonly CityStreets[] = []) {
  city = lines;
  streets = all;
  carriageways = oneWay;
  roads = route = undefined;
  guidance = null;
}

const listeners = new Set<() => void>();
export function subscribeGps(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export const getGpsGoal = () => goal;

export function setGpsGoal(p: GpsGoal) {
  if (!isInWorld(p.x, p.z)) return false;
  goal = { x: p.x, z: p.z, name: p.name, radius: p.radius, via: p.via };
  guidance = null;
  route = undefined;
  arrivedAt = 0;
  listeners.forEach((notify) => notify());
  return true;
}

export function clearGpsGoal() {
  goal = guidance = null;
  route = undefined;
  arrivedAt = 0;
  listeners.forEach((notify) => notify());
}

/** Are the streets of the city here yet? */
export const hasStreets = (): boolean => city.length > 0;

/** The way by the streets between two places, whatever the pin says; [] = none, or the streets are not here yet */
export function streetsBetween(from: Position, to: Position): Position[] {
  if (!city.length) return [];
  roads ??= buildRoads(city, carriageways, streets);
  // The network keeps the way to one goal at a time: that to the pin is worked out again
  route = undefined;
  return roads(to)(from).path;
}

export function gpsCode(p: Position) {
  return `GPS ${p.x.toFixed(1)} ${p.z.toFixed(1)}`;
}

export function parseGpsCode(text: string): GpsGoal | null {
  const match = /^(?:GPS\s+)?(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)$/i.exec(text.trim());
  if (!match) return null;
  const x = Number(match[1]), z = Number(match[2]);
  return isInWorld(x, z) ? { x, z, name: 'Pinezka' } : null;
}

/** Called by the active map renderer. Keep the pin while the map is open so it can be shared. */
export function readGuidance(me: Traveller, driving: boolean, now = performance.now()): Guidance | null {
  if (!goal) return null;
  const direct = distance(me, goal);
  if (driving && !goal.via && !arrivedAt && direct <= (goal.radius ?? 12)) arrivedAt = now;
  if (arrivedAt) {
    if (now - arrivedAt > 3200) { clearGpsGoal(); return null; }
    return { goal, ahead: goal, path: [], arrived: true, distance: 0, seconds: 0, turns: [] };
  }
  if (guidance && last && (now < refresh || distance(me, last) < 1)) return guidance;
  refresh = now + 140;
  last = { x: me.x, z: me.z };
  let way: Way;
  if (goal.via) way = { path: goal.via(), seconds: 0, turns: [] };
  else {
    roads ??= buildRoads(city, carriageways, streets);
    way = (route ??= roads(goal))(me);
  }
  const { path, turns } = way;
  let length = 0;
  let previous = me;
  for (const p of path) {
    length += distance(previous, p);
    previous = p;
  }
  // Turns count from where the way begins: what is left to there belongs to them
  const off = path.length ? distance(me, path[0]) : 0;
  guidance = {
    goal, ahead: aheadOf(me, path) ?? goal, path, distance: length + distance(previous, goal), seconds: way.seconds, arrived: false,
    turns: off < ON_ROAD ? turns : [],
  };
  return guidance;
}

/** Further from the street than this the arrow leads to it, and turns can wait (m) */
const ON_ROAD = 25;
const AHEAD = 18;
/** The point of the way some metres ahead */
function aheadOf(me: Position, path: readonly Position[]): Position | undefined {
  let left = AHEAD;
  for (let i = 0, from = me; i < path.length; from = path[i++]) {
    const d = distance(from, path[i]);
    if (d >= left) {
      if (!i) return path[0];
      const t = left / d;
      return { x: from.x + (path[i].x - from.x) * t, z: from.z + (path[i].z - from.z) * t };
    }
    left -= d;
  }
  return undefined;
}

const metres = (d: number): string => (d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d) + ' m');
/** To a turn: in steps, so that the number can be read */
export const turnDistance = (d: number): string => (d >= 1000 ? metres(d) : `${Math.round(d / 10) * 10} m`);

export function gpsLabel(g: Guidance, compact = false) {
  if (g.arrived) return 'Na miejscu';
  const d = metres(g.distance);
  if (!g.path.length) return d + (compact ? ' · linia' : ' w linii prostej');
  if (compact || !g.seconds) return d;
  const minutes = Math.max(1, Math.round(g.seconds / 60));
  return `${d} · ${minutes < 60 ? '' : `${Math.floor(minutes / 60)} h `}${minutes % 60} min`;
}
