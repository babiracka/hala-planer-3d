import { FLEET } from '../traffic/trafficFleet.ts';
import { CATALOG, type SceneObject } from '../types';
import { cityHeightAt } from './cityWorld';
import { furniture } from './furniture';
import { lamps } from './lampPosts';
import { playerLevel } from './level';
import { PARKED_SIZE } from './parking.ts';
import { TILE_SIZE } from './tileFormat.ts';
import { isOnRunUp } from '../stunts/jumps';

/**
 * The cars on the car parks around the player (parking.ts): where they are, what runs into them and which of them
 * have lost their catalytic converter. They never move. Off together with the traffic.
 */
export interface ParkedCar {
  id: string;
  x: number;
  z: number;
  /** Height above the yard of the hall, as in the traffic */
  y: number;
  yaw: number;
  pitch: number;
  width: number;
  length: number;
  model: number;
  color: number;
  /** A player's car or a lamp stands there */
  gone: boolean;
}

const CELL = 20;
const PREFIX = 'parked:';
/** An electric car has nothing to cut out (the Tesla in trafficFleet.ts) */
const ELECTRIC = new Set([6, 21, 37]);

const tiles = new Map<number, ParkedCar[]>();
const cells = new Map<string, ParkedCar[]>();
const cellAt = (x: number, z: number): string => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
let on = false;
/** Goes up with every change of what is to be drawn */
let version = 0;
export const parkedVersion = (): number => version;

/** Only once they can be seen: nobody should crash into thin air */
export function setParkedOn(next: boolean): void {
  if (on !== next) version++;
  on = next;
}

/** After the ground of the tile is there */
export function addParked(key: number, list: Float32Array): void {
  dropParked(key);
  if (!list.length) return;
  const [ox, oz] = [(Math.floor(key / 1024) - 511.5) * TILE_SIZE, ((key % 1024) - 511.5) * TILE_SIZE];
  const made: ParkedCar[] = [];
  for (let i = 0; i < list.length; i += PARKED_SIZE) {
    const [x, z, yaw, model, floor] = [list[i] + ox, list[i + 1] + oz, list[i + 2], list[i + 3], list[i + 5]];
    const { width, length } = FLEET[model];
    const [s, c, half] = [Math.sin(yaw), Math.cos(yaw), length * 0.3];
    // From below: never on a bridge over the car park
    const [front, rear] = floor === floor ? [floor, floor] : [cityHeightAt(x + s * half, z + c * half, -1e6), cityHeightAt(x - s * half, z - c * half, -1e6)];
    if (isOnRunUp(x, z, (front + rear) / 2)) continue;
    const car: ParkedCar = {
      id: `${PREFIX}${key}:${i / PARKED_SIZE}`, x, z, y: (front + rear) / 2, yaw, pitch: -Math.atan2(front - rear, half * 2),
      width, length, model, color: list[i + 4], gone: false,
    };
    made.push(car);
    const at = cellAt(x, z);
    const cell = cells.get(at);
    if (cell) cell.push(car); else cells.set(at, [car]);
  }
  tiles.set(key, made);
  version++;
}

export function dropParked(key: number): void {
  const list = tiles.get(key);
  if (!list) return;
  tiles.delete(key);
  for (const car of list) {
    const at = cellAt(car.x, car.z);
    const left = cells.get(at)?.filter((c) => c !== car);
    if (left?.length) cells.set(at, left); else cells.delete(at);
  }
  version++;
}

/** Makes room for the players' own cars and for lamps and benches */
export function clearParkedFor(objects: readonly SceneObject[]): void {
  const own = objects.filter((o) => CATALOG[o.kind].category === 'car');
  let changed = false;
  tiles.forEach((list) => {
    for (const c of list) {
      const [s, k] = [Math.sin(c.yaw), Math.cos(c.yaw)];
      const gone = own.some((o) => {
        const [dx, dz] = [o.x - c.x, o.z - c.z];
        return Math.abs(dx) < 4 && Math.abs(dz) < 4 && Math.abs(dx * k - dz * s) < 1.5 && Math.abs(dx * s + dz * k) < 3;
      }) || lamps.hits(c.x, c.z, c.y, c.yaw, c.width, c.length) || furniture.hits(c.x, c.z, c.y, c.yaw, c.width, c.length);
      if (gone !== c.gone) { c.gone = gone; changed = true; }
    }
  });
  if (changed) version++;
}

/** Calls `fn` with those whose middle is within `radius` (a square) */
export function forParkedNear(x: number, z: number, radius: number, fn: (c: ParkedCar) => void): void {
  if (!on || !cells.size) return;
  for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++) {
    for (let j = Math.floor((z - radius) / CELL); j <= Math.floor((z + radius) / CELL); j++) {
      const cell = cells.get(`${i},${j}`);
      if (cell) for (const c of cell) if (!c.gone && Math.abs(c.x - x) < radius && Math.abs(c.z - z) < radius) fn(c);
    }
  }
}
/** The same for those on the player's own level: what one can run into */
export function forParkedBeside(x: number, z: number, radius: number, fn: (c: ParkedCar) => void): void {
  forParkedNear(x, z, radius, (c) => { if (!(Math.abs(c.y - playerLevel.y) > 2.2)) fn(c); });
}

/** Would a car put down here stand in one of them? Roughly: by circles */
export function isParkedAt(x: number, z: number, length: number): boolean {
  let hit = false;
  forParkedNear(x, z, length / 2 + 3, (c) => { hit ||= Math.hypot(c.x - x, c.z - z) < length / 2 + 1.5; });
  return hit;
}

// --- catalytic converters -----------------------------------------------------------------------

/** For as long as the page is open, for everybody who was in the room */
const cut = new Set<string>();
export const isParkedId = (id: string): boolean => id.startsWith(PREFIX);
export const cutParked = (id: string): void => { cut.add(id); };
/** From the side of the car (m) */
const REACH = 1.6;

/** The car on foot next to us that still has something to cut out */
export function parkedInReach(x: number, z: number): ParkedCar | null {
  let best = REACH;
  let found: ParkedCar | null = null;
  forParkedBeside(x, z, 6, (c) => {
    if (cut.has(c.id) || ELECTRIC.has(c.model)) return;
    const [dx, dz, s, k] = [x - c.x, z - c.z, Math.sin(c.yaw), Math.cos(c.yaw)];
    const d = Math.hypot(Math.max(0, Math.abs(dx * k - dz * s) - c.width / 2), Math.max(0, Math.abs(dx * s + dz * k) - c.length / 2));
    if (d < best) { best = d; found = c; }
  });
  return found;
}
