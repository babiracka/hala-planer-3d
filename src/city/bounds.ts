/**
 * World limits and the seam between the hand-made hall map (`smardzowSite.ts`) and the city tiles.
 * Leaf module: used by the tile builder, physics, sanitizers and rendering alike.
 */

/** Everything a car or a walker may reach: Wrocław within its administrative limits plus the way there */
export const CITY_BOUNDS = { X_MIN: -20600, X_MAX: 1600, Z_MIN: -8600, Z_MAX: 19600 } as const;

/** The hand-made map keeps these rectangles to itself; city tiles are cut out along them */
export const SITE_RECTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-215, -450, 235, 250], // x0, z0, x1, z1: estate, road and most of the race track
  [60, 250, 235, 318], // west end of the race track with its paddock
];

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

/** Distance (m) from the hall's own map, 0 on it */
export function siteDistance(x: number, z: number): number {
  let best = Infinity;
  for (const [x0, z0, x1, z1] of SITE_RECTS) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
  return best;
}
