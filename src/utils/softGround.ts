import { cityWaterDepth } from '../city/cityWorld';
import { groundWetness, getSurfaceAt, Surface, WHEEL_AXLE_FACTOR, WHEEL_TRACK_FACTOR } from './surfaces';

/**
 * Ground that gives way. Every wheel leaves a rut behind: a little deeper with each pass, much deeper when it spins
 * on the spot. Ruts take grip, hold the wheels back and let the car down, so a car can dig itself in.
 *
 * One ring of fixed size holds them all (the oldest make room), keyed by a grid in world coordinates. Nothing is sent
 * to other players: everybody works out the ruts of the cars they see. RutMarks.tsx draws them.
 */
export const MAX_RUTS = 6000;
const CELL = 0.5;
/** More than any coordinate / CELL */
const ROW = 2 ** 23;

/** Of a rut, per slot: place, heading, depth 0..1 and surface */
export const rutX = new Float64Array(MAX_RUTS);
export const rutZ = new Float64Array(MAX_RUTS);
export const rutYaw = new Float32Array(MAX_RUTS);
export const rutDepth = new Float32Array(MAX_RUTS);
export const rutSurface = new Uint8Array(MAX_RUTS);
/** Slots changed since they were last drawn */
export const dirtyRuts = new Set<number>();

const keys = new Float64Array(MAX_RUTS).fill(NaN);
const slots = new Map<number, number>();
let cursor = 0;

const keyOf = (x: number, z: number): number => Math.floor(x / CELL) * ROW + Math.floor(z / CELL);

/** How easily a surface gives way, 0..1 */
export function softnessOf(s: Surface): number {
  switch (s) {
    case Surface.Mud: return 1;
    case Surface.Sand: return 0.85;
    case Surface.Gravel: return 0.65;
    case Surface.Dirt: return 0.3;
    case Surface.Grass: return 0.15 + 0.35 * groundWetness;
    case Surface.GravelRoad: return 0.12;
    default: return 0;
  }
}

/** Deepest rut that rolling wheels press, and that spinning ones dig (0..1) */
const pressedMax = (soft: number): number => 0.55 * soft;
const dugMax = (soft: number): number => (soft >= 0.6 ? 1 : soft);

/** How far below the drawn ground the wheels are in the deepest rut (m) */
const RUT_DEPTH = 0.17;
const restDepth = (s: Surface): number => (s === Surface.Mud ? 0.04 : s === Surface.Sand ? 0.02 : 0);

/** Depth of the rut at a point, 0..1 */
export function rutAt(x: number, z: number): number {
  const slot = slots.get(keyOf(x, z));
  return slot === undefined ? 0 : rutDepth[slot];
}

/** How far a wheel standing here sinks in (m): mud, ruts, water */
export function sinkAt(x: number, z: number): number {
  const s = getSurfaceAt(x, z);
  if (s === Surface.Water) return cityWaterDepth(x, z);
  return softnessOf(s) > 0 ? restDepth(s) + RUT_DEPTH * rutAt(x, z) : 0;
}

function deepen(x: number, z: number, yaw: number, surface: Surface, by: number, max: number): void {
  const key = keyOf(x, z);
  let slot = slots.get(key);
  if (slot === undefined) {
    slot = cursor;
    cursor = (cursor + 1) % MAX_RUTS;
    if (!Number.isNaN(keys[slot])) slots.delete(keys[slot]);
    keys[slot] = key;
    slots.set(key, slot);
    rutDepth[slot] = 0;
    rutX[slot] = x;
    rutZ[slot] = z;
    rutYaw[slot] = yaw;
  } else if (rutDepth[slot] >= max) return;
  rutDepth[slot] = Math.min(max, rutDepth[slot] + by);
  rutSurface[slot] = surface;
  dirtyRuts.add(slot);
}

/** Share of the softest ground's depth one pass presses, and a spinning wheel digs in a second */
const PER_PASS = 0.14;
const DIG_RATE = 0.9;

/** One wheel working on the ground for `dt`. `spin`: 0..1 wheelspin under power, `offroad`: of the car, 0..1 */
export function workGround(x: number, z: number, yaw: number, surface: Surface, speed: number, spin: number, offroad: number, dt: number): void {
  const soft = softnessOf(surface);
  if (soft === 0 || (speed < 0.1 && spin < 0.05)) return;
  const gentle = 1 - 0.6 * offroad;
  if (speed > 0.1) deepen(x, z, yaw, surface, (PER_PASS * soft * gentle * Math.min(speed * dt, CELL)) / CELL, pressedMax(soft));
  if (spin >= 0.05) deepen(x, z, yaw, surface, (DIG_RATE * soft * gentle * spin * dt) / (1 + speed), dugMax(soft));
}

/** Ruts of a car that somebody else drives */
export function workGroundUnderCar(
  x: number, z: number, rotY: number, width: number, length: number, slip: ArrayLike<number>, speed: number, dt: number
): void {
  const [c, s] = [Math.cos(rotY), Math.sin(rotY)];
  for (let i = 0; i < 4; i++) {
    const side = (i & 1 ? -1 : 1) * width * WHEEL_TRACK_FACTOR;
    const along = (i < 2 ? 1 : -1) * length * WHEEL_AXLE_FACTOR;
    const [px, pz] = [x + side * c + along * s, z - side * s + along * c];
    workGround(px, pz, rotY, getSurfaceAt(px, pz), speed, slip[i], 0, dt);
  }
}

/** Shovelled back in: a car that has just been freed must not sink into its own hole again */
export function fillRuts(x: number, z: number, reach: number): void {
  slots.forEach((slot) => {
    if (Math.hypot(rutX[slot] - x, rutZ[slot] - z) > reach) return;
    rutDepth[slot] = 0;
    dirtyRuts.add(slot);
  });
}
