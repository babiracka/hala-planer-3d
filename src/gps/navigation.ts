import { isInWorld } from '../city/bounds';
import type { MapLine, MapPoint } from '../utils/mapLayers';
import { buildRoads, distance, type Position } from './roads';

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
  arrived: boolean;
}

let city: readonly MapLine[] = [];
let carriageways: ReadonlyArray<readonly MapPoint[]> = [];
let roads: ReturnType<typeof buildRoads> | undefined;
let route: ((from: Position) => Position[]) | undefined;
let goal: GpsGoal | null = null;
let guidance: Guidance | null = null;
let last: Position | undefined;
let refresh = 0;
let arrivedAt = 0;

/** `oneWay`: carriageways of a dual road leading out of the city, there and back */
export function setGpsRoads(lines: readonly MapLine[], oneWay: ReadonlyArray<readonly MapPoint[]> = []) {
  city = lines;
  carriageways = oneWay;
  roads = route = undefined;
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
  roads ??= buildRoads(city, carriageways);
  // The network keeps the way to one goal at a time: that to the pin is worked out again
  route = undefined;
  return roads(to, true)(from);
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
export function readGuidance(me: Position, driving: boolean, now = performance.now()): Guidance | null {
  if (!goal) return null;
  const direct = distance(me, goal);
  if (driving && !goal.via && !arrivedAt && direct <= (goal.radius ?? 12)) arrivedAt = now;
  if (arrivedAt) {
    if (now - arrivedAt > 3200) { clearGpsGoal(); return null; }
    return { goal, ahead: goal, path: [], arrived: true, distance: 0 };
  }
  if (route && guidance && last && (now < refresh || distance(me, last) < 1)) return guidance;
  if (!goal.via) {
    roads ??= buildRoads(city, carriageways);
    route ??= roads(goal);
  } else route = goal.via;
  refresh = now + 140;
  last = { x: me.x, z: me.z };
  const path = route(me);
  let length = 0;
  let previous = me;
  for (const p of path) {
    length += distance(previous, p);
    previous = p;
  }
  const ahead = path.find((p) => distance(p, me) > 16) ?? goal;
  guidance = { goal, ahead, path, distance: length + distance(previous, goal), arrived: false };
  return guidance;
}

export function gpsLabel(g: Guidance, compact = false) {
  if (g.arrived) return 'Na miejscu';
  const d = g.distance >= 1000 ? (g.distance / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(g.distance) + ' m';
  return g.path.length ? d : d + (compact ? ' · linia' : ' w linii prostej');
}
