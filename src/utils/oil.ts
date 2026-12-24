import { playerLevel } from '../city/level';
import type { ObjectKind, SceneObject } from '../types';
import { startOilLeak } from './carDamage';
import { getGroundY, HALL_ELEVATION } from './geometry';
import { isElectric } from './noCat';

/**
 * Oil on the road. Everybody lays the stains of the leaking cars they see on their own, so nothing is sent: they
 * lie within a few centimetres of each other, and who comes later does not see the old ones.
 */
export interface Stain { x: number; z: number; y: number; r: number; turn: number; until: number }

export const MAX_STAINS = 120;
const LAST_MS = 180_000;
/** Metres driven between two stains */
const EVERY = 4;
const DRIP_R = 0.85;
const PUDDLE_R = 1.5;
/** A puddle spreads this fast under a standing car (m/s) */
const SPREAD = 0.05;
const OIL_GRIP = 0.35;
/** A hit this hard cracks the sump (m/s), if it comes from the front */
const CRACK_SPEED = 12.5;
const CRACK_FRONT = 0.7;

export const LEAK_NOTICE = 'Cieknie olej! Pomoże „Napraw”';

/** Oldest first */
export const stains: Stain[] = [];
interface Trail { x: number; z: number; puddle: Stain | null }
const trails = new Map<string, Trail>();

/** After a collision. `localDirZ`: 1 = straight into the nose. True when it has just begun to leak */
export function crackSump(carId: string, kind: ObjectKind, localDirZ: number, speed: number): boolean {
  return speed >= CRACK_SPEED && localDirZ >= CRACK_FRONT && !isElectric({ id: carId, kind } as SceneObject) && startOilLeak(carId, kind);
}

function lay(x: number, z: number, r: number, now: number): Stain {
  const stain = { x, z, y: getGroundY(x, z), r, turn: Math.random() * Math.PI * 2, until: now + LAST_MS };
  stains.push(stain);
  if (stains.length > MAX_STAINS) stains.shift();
  return stain;
}

/** Every frame for each leaking car */
export function dripOil(carId: string, x: number, z: number, rotY: number, length: number, speed: number, dt: number): void {
  const now = performance.now();
  const [s, c] = [Math.sin(rotY), Math.cos(rotY)];
  const trail = trails.get(carId);
  if (!trail) { trails.set(carId, { x, z, puddle: null }); return; }
  const way = Math.hypot(x - trail.x, z - trail.z);
  if (way > EVERY) {
    trail.x = x;
    trail.z = z;
    trail.puddle = null;
    // Behind the car: whoever leaks only slips on coming back. Not after a journey
    if (way < EVERY * 5) lay(x - s * (length / 2 + 0.6), z - c * (length / 2 + 0.6), DRIP_R, now);
  } else if (speed < 0.3) {
    trail.puddle ??= lay(x + s * length * 0.28, z + c * length * 0.28, 0.2, now);
    trail.puddle.r = Math.min(PUDDLE_R, trail.puddle.r + SPREAD * dt);
    trail.puddle.until = now + LAST_MS;
  }
}
export function forgetDrips(leaking: ReadonlySet<string>): void {
  trails.forEach((_, id) => { if (!leaking.has(id)) trails.delete(id); });
}
export function dryOil(): void {
  const now = performance.now();
  for (let i = stains.length - 1; i >= 0; i--) if (stains[i].until < now) stains.splice(i, 1);
}

/** What is left of the grip of a wheel of the player's car standing here */
export function oilGrip(x: number, z: number): number {
  for (const o of stains) {
    const [dx, dz] = [x - o.x, z - o.z];
    if (dx * dx + dz * dz > o.r * o.r) continue;
    // Not on the bridge above. The level is unknown (NaN) on the site, where there is only one
    if (Math.abs(playerLevel.y - HALL_ELEVATION - o.y) > 2) continue;
    return OIL_GRIP;
  }
  return 1;
}
