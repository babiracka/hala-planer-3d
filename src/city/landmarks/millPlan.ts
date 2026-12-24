import type { Rail, Plate, Ring } from '../tileFormat';

/**
 * Młyn Sułkowice, al. Poprzeczna 33-35: the mill of 1890 and the yard where the KSW group meets. Outlines from
 * OpenStreetMap, the yard from the aerial photo. Numbers only: the tile worker reads this file.
 *
 * Everything is measured along the row of buildings: `s` metres from the west end of the tall part towards the
 * street, `d` metres southwards from the common line of the northern walls.
 */
const [WX, WZ, UX, UZ] = [-12340.5, -90.3, -0.49622, -0.8682];
export const mill = (s: number, d: number): [number, number] => [WX + UX * s - UZ * d, WZ + UZ * s + UX * d];
export const millRing = (...p: ReadonlyArray<readonly [number, number]>): Ring => p.flatMap(([s, d]) => mill(s, d));
export const millBox = (s0: number, d0: number, s1: number, d1: number): Ring => millRing([s0, d0], [s1, d0], [s1, d1], [s0, d1]);

export const MILL = {
  x: -12360, z: -165, ground: -11.95,
  chimney: { s: 88, d: 35.7, r: 1.95, height: 37 },
  /** Loading ramp under the southern canopy */
  ramp: [36, 32, 79, 35] as const,
  /** Fence along the street, open at the gates */
  fences: [
    [[-12418.2, -226.4], [-12385.8, -231.3], [-12378, -232.7], [-12370.6, -233.8]],
    [[-12361.6, -235.3], [-12350.4, -237.2], [-12336.4, -239.5], [-12323.2, -241.7]],
  ] as ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  /** Posts of the arch over the main gate */
  gate: [[-12370.6, -233.8], [-12361.6, -235.3]] as ReadonlyArray<readonly [number, number]>,
  /** Railing around the pond */
  pond: [[74.6, 49.6], [71.4, 70.4], [55, 67.6], [32.6, 62.6], [29, 58.4], [31.8, 46], [37.4, 42.2], [65.8, 48.2]] as ReadonlyArray<readonly [number, number]>,
  masts: [[79, 54], [113.5, 46.5], [96, 88]] as ReadonlyArray<readonly [number, number]>,
  tents: [[79, 58.5], [78.6, 63.5], [78.2, 68.5]] as ReadonlyArray<readonly [number, number]>,
  yard: [[76, 46], [111.6, 45], [112.5, 31], [135, 31], [139, 45], [135.6, 53], [122.6, 88], [100, 92], [82, 86], [75, 70]] as ReadonlyArray<readonly [number, number]>,
};

/** Middles of the light the masts throw on the yard: a few steps from each towards its middle */
export const millLights = (): Array<[number, number]> => MILL.masts.map(([s, d]) => mill(s + (100 - s) * 0.3, d + (62 - d) * 0.3));

const BAY = 2.8;
const LONG = 5.2;
/** Rows of bays: a bay's middle, the step to the next one and the way the cars point (s, d); `open` ones are left for the guests */
const ROWS = [
  // Under the banner on the silo: the best places
  { from: [113.8, 34.6], step: [1, 0], nose: [0, -1], n: 7, open: true },
  // Along the street, noses to the fence
  { from: [131.6, 56.4], step: [-0.348, 0.9375], nose: [0.9375, 0.348], n: 11, open: false },
  // Back to back in the middle
  { from: [94, 58], step: [0, 1], nose: [1, 0], n: 8, open: true },
  { from: [99.4, 58], step: [0, 1], nose: [-1, 0], n: 8, open: true },
] as const;

/** Lines between the bays, and those on which somebody already stands (x, z, heading, on the ground) */
export function millBays(): { lines: Ring[]; taken: number[] } {
  const lines: Ring[] = [];
  const taken: number[] = [];
  for (const r of ROWS) {
    const [a, b, c, e] = [r.step[0], r.step[1], r.nose[0], r.nose[1]];
    for (let i = 0; i <= r.n; i++) {
      const [s, d] = [r.from[0] + a * BAY * (i - 0.5), r.from[1] + b * BAY * (i - 0.5)];
      const corner = (l: number, w: number): [number, number] => [s + (c * LONG * l) / 2 + a * w, d + (e * LONG * l) / 2 + b * w];
      lines.push(millRing(corner(-1, -0.06), corner(1, -0.06), corner(1, 0.06), corner(-1, 0.06)));
      if (i === r.n || r.open) continue;
      const [x, z] = mill(r.from[0] + a * BAY * i, r.from[1] + b * BAY * i);
      const [fx, fz] = [UX * c - UZ * e, UZ * c + UX * e];
      taken.push(x, z, Math.atan2(fx, fz), NaN);
    }
  }
  return { lines, taken };
}

export const millPark = (): { plates: Plate[]; rails: Rail[]; bays: number[] } => ({ plates: [], rails: [], bays: millBays().taken });
