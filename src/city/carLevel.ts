import { isOnSite } from './bounds';

/** Heights further than this from the hall's (m) are a mistake; the mountains reach 900 */
export const MAX_LEVEL = 2000;

/**
 * Height at which each driven car was last seen (world y), by car. Written while it is driven, by us or over the
 * network, and stored with the car when it is parked: that tells a car on a bridge from one on the street below.
 */
const levels = new Map<string, number>();

/** `y` may come from the network: anything but a sane number is ignored */
export function noteCarLevel(carId: string, y: unknown): void {
  if (typeof y === 'number' && Number.isFinite(y) && Math.abs(y) < MAX_LEVEL) levels.set(carId, Math.round(y * 10) / 10);
}

/** What to store as `y` of a car parked at (x, z). Nothing on the hall's own map, which has one level only */
export function parkedLevel(carId: string, x: number, z: number): number | undefined {
  return isOnSite(x, z) ? undefined : levels.get(carId);
}
