import { railDistance, railsNear } from '../traffic/transitSim';

/** From the middle of a track: half a car and some air */
const CLEAR = 2.2;
/** Along a car and the trailer behind it (m, from the car's middle) */
const ALONG = [2.5, 0, -2.5, -6, -9, -11];

/** Would a car put here, with a trailer behind it, stand clear of every tram and train track? */
export function isOffRails(x: number, z: number, rotY: number): boolean {
  const rails = railsNear(x, z, 16);
  return ALONG.every((u) => rails.every((r) => railDistance(r, x + Math.sin(rotY) * u, z + Math.cos(rotY) * u) > CLEAR));
}
