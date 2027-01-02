import { FIELD_Y, toWorld } from '../airport/plan.ts';

/**
 * Stunt jumps: ramps off the roof of every car park above the ground and at a few places in the city.
 * Numbers in, numbers out (no three.js): physics (city/cityWorld.ts), the model, the map and the scoring share them.
 * The ways out of the car parks (gaps in the railings, bays left out) are in city/landmarks/carParks.ts.
 *
 * The order is that of the saved records: only add at the end.
 */
export interface StuntJump {
  id: number;
  name: string;
  place: string;
  /** Middle of the edge one leaves, and the direction of the jump: forward is (sin, cos) */
  x: number;
  z: number;
  yaw: number;
  length: number;
  half: number;
  /** Height of the foot (m above the yard of the hall) and of the edge above it */
  foot: number;
  rise: number;
  /** Metres flown for one, two and three stars; the first one is a jump that worked */
  stars: readonly [number, number, number];
  /** Where the GPS leads: the way up into a car park, or the start of the run-up */
  start: readonly [number, number];
}

const jump = (name: string, place: string, at: readonly [number, number], degrees: number, size: readonly [length: number, half: number, foot: number, rise: number], stars: StuntJump['stars'], start: StuntJump['start']): Omit<StuntJump, 'id'> =>
  ({ name, place, x: at[0], z: at[1], yaw: (degrees * Math.PI) / 180, length: size[0], half: size[1], foot: size[2], rise: size[3], stars, start });

export const JUMPS: readonly StuntJump[] = [
  jump('Ostatnie piętro', 'Wroclavia, dach', [-7227.5, 2740], 90, [12, 2, 8.3, 2], [40, 55, 70], [-7298, 2675]),
  jump('Wyprzedaż', 'Galeria Dominikańska, dach', [-8594.4, 2545], 20.23, [13, 2, 5.83, 2], [40, 55, 70], [-8636, 2582]),
  jump('Przez ścianę', 'Pasaż Grunwaldzki, 2. piętro', [-9203.7, 1298.9], -22.64, [11, 2, -4.35, 1.8], [20, 28, 36], [-9130, 1263]),
  jump('Kurs na tory', 'Centrum Korona, dach', [-12631.5, -843.5], -90, [12, 2, 4.8, 2], [35, 48, 60], [-12546, -844]),
  jump('Zakupy z dowozem', 'Magnolia Park, dach Castoramy', [-9460, 6379.4], 51.88, [12, 2, -4.75, 2.4], [35, 50, 65], [-9529, 6377]),
  jump('Na drugi brzeg', 'Oława', [-7844, 1288], 40, [14, 2.2, -10.05, 3.6], [56, 68, 82], [-7930, 1186]),
  jump('Odra na raz', 'Odra', [-10036, 3968], 160, [15, 2.2, -16.72, 4], [60, 72, 86], [-10082, 4095]),
  jump('Opóźniony pociąg', 'tory towarowe', [-6916, 1720], -60, [13, 2.2, -8.54, 3], [45, 60, 75], [-6795, 1650]),
  // Over the fence of the airport (airport/plan.ts), straight down the street between its car parks
  jump('Bez odprawy', 'Lotnisko, płyta postojowa', toWorld(676, -479.5), 66.62, [14, 2.4, FIELD_Y, 3.2], [25, 40, 55], toWorld(680, -770)),
].map((j, id) => ({ ...j, id }));

/** The first part of a ramp bends up, the rest is straight */
const BEND = 0.4;
/** Height above the foot at a share of the length */
export const profile = (t: number): number => (t < BEND ? (t * t) / (2 * BEND) : t - BEND / 2) / (1 - BEND / 2);

/** So far above where one is a ramp may still be rolled onto (m): its steep part rises that much between two frames */
const REACH_UP = 1.2;
const dirs = JUMPS.map((j) => ({ j, s: Math.sin(j.yaw), c: Math.cos(j.yaw) }));

/** The ramp under a point for somebody at height `near` (NaN = from above), or null */
export function jumpAt(x: number, z: number, near: number): StuntJump | null {
  for (let i = 0; i < dirs.length; i++) {
    const { j, s, c } = dirs[i];
    const [dx, dz] = [x - j.x, z - j.z];
    if (dx > 20 || dx < -20 || dz > 20 || dz < -20) continue;
    const along = dx * s + dz * c + j.length;
    if (along < 0 || along > j.length || Math.abs(dx * c - dz * s) > j.half) continue;
    return heightOn(j, along) > near + REACH_UP ? null : j;
  }
  return null;
}
const heightOn = (j: StuntJump, along: number): number => j.foot + j.rise * profile(along / j.length);

/** Height of the ramp under a point (m above the yard of the hall), NaN where there is none */
export function jumpHeight(x: number, z: number, near: number): number {
  const j = jumpAt(x, z, near);
  return j ? heightOn(j, (x - j.x) * Math.sin(j.yaw) + (z - j.z) * Math.cos(j.yaw) + j.length) : NaN;
}

const PIECES = 3;
/** Sides and back of the ramps near a point that stand higher than `from`, for those who are beside them */
export function jumpWalls(x: number, z: number, from: number, hit: (ax: number, az: number, bx: number, bz: number) => boolean): boolean {
  for (const { j, s, c } of dirs) {
    if (Math.abs(x - j.x) > 24 || Math.abs(z - j.z) > 24 || j.foot > from) continue;
    const px = (along: number, side: number) => j.x + (along - j.length) * s + side * c;
    const pz = (along: number, side: number) => j.z + (along - j.length) * c - side * s;
    for (let i = 0; i < PIECES; i++) {
      const [a, b] = [(j.length * i) / PIECES, (j.length * (i + 1)) / PIECES];
      if (heightOn(j, b) < from) continue;
      for (const e of [-j.half, j.half]) if (hit(px(a, e), pz(a, e), px(b, e), pz(b, e))) return true;
    }
    if (j.foot + j.rise >= from && hit(px(j.length, -j.half), pz(j.length, -j.half), px(j.length, j.half), pz(j.length, j.half))) return true;
  }
  return false;
}

/** So wide (m, to each side) the run-up is kept free of parked cars, and so far before the foot of each ramp */
const FREE = 3.8;
const RUN_UP = 135;
export function isOnRunUp(x: number, z: number, y: number): boolean {
  return JUMPS.some((j) => {
    if (Math.abs(x - j.x) > 160 || Math.abs(z - j.z) > 160 || Math.abs(y - j.foot) > 3) return false;
    const along = (x - j.x) * Math.sin(j.yaw) + (z - j.z) * Math.cos(j.yaw);
    return along < 6 && along > -RUN_UP - j.length && Math.abs((x - j.x) * Math.cos(j.yaw) - (z - j.z) * Math.sin(j.yaw)) < FREE;
  });
}
