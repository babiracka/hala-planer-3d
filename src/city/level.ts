/**
 * Bridges put two levels over one point. Which one is meant follows from where the player is: their height is
 * kept here, and everything near them is looked up from that level. Elsewhere the top one counts.
 */

/** How far above the level one is on a surface may lie and still be stepped or rolled onto (m) */
export const STEP_UP = 0.7;
/** Beyond this distance the player's level says nothing (m) */
const LEVEL_RANGE = 40;

export const playerLevel = { x: NaN, z: NaN, y: NaN };

/** Our car while its wheels are off the ground or on a stunt ramp (world x and z, metres above the yard); y NaN = not now */
export const flight = { x: NaN, z: NaN, y: NaN };
/** Height of our car over (x, z) in flight, else NaN */
export function flightAt(x: number, z: number): number {
  return Math.abs(x - flight.x) < 4 && Math.abs(z - flight.z) < 4 ? flight.y : NaN;
}

/** Height of the player when (x, z) is near them, else NaN. Metres above the yard of the hall */
export function levelAt(x: number, z: number): number {
  return Math.abs(x - playerLevel.x) < LEVEL_RANGE && Math.abs(z - playerLevel.z) < LEVEL_RANGE ? playerLevel.y : NaN;
}
