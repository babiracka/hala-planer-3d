/**
 * World limits and the seam between the hand-made hall map (`smardzowSite.ts`) and the city tiles.
 * Leaf module: used by the tile builder, physics, sanitizers and rendering alike.
 */

/** Everything a car or a walker may reach: Wrocław within its administrative limits plus the way there */
export const CITY_BOUNDS = { X_MIN: -23500, X_MAX: 1600, Z_MIN: -8600, Z_MAX: 19600 } as const;

/** The hand-made map keeps these rectangles to itself; city tiles are cut out along them */
export const SITE_RECTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-215, -450, 235, 250], // x0, z0, x1, z1: estate, road and most of the race track
  [60, 250, 235, 318], // west end of the race track with its paddock
];

/**
 * Where Tor Poznań stands: the middle of its start straight. About 7° west of due north, as in reality, but only
 * ten minutes of driving away. The circuit itself is in utils/poznanTrack.ts, the road there in utils/s67.ts.
 */
export const POZNAN_ORIGIN = { x: -21296, z: 2850 } as const;

/** Level ground (height 0) with the circuit and the junction of the S67, also cut out of the tiles */
export const POZNAN_FLAT: readonly [number, number, number, number] = [
  POZNAN_ORIGIN.x - 670, POZNAN_ORIGIN.z - 660, POZNAN_ORIGIN.x + 830, POZNAN_ORIGIN.z + 1010,
];

/** Everything the tiles leave out: the hall's own map and the circuit */
export const KEPT_RECTS = [...SITE_RECTS, POZNAN_FLAT];
export const isKept = (x: number, z: number): boolean => KEPT_RECTS.some(([x0, z0, x1, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);

export function isOnSite(x: number, z: number): boolean {
  for (let i = 0; i < SITE_RECTS.length; i++) {
    const r = SITE_RECTS[i];
    if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return true;
  }
  return false;
}

export function isInWorld(x: number, z: number): boolean {
  return x > CITY_BOUNDS.X_MIN && x < CITY_BOUNDS.X_MAX && z > CITY_BOUNDS.Z_MIN && z < CITY_BOUNDS.Z_MAX;
}

/** Distance (m) from the places kept level (the hall's own map, the circuit), 0 on them */
export function siteDistance(x: number, z: number): number {
  let best = Infinity;
  for (const [x0, z0, x1, z1] of KEPT_RECTS) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
}
