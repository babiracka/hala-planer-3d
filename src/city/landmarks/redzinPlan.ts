/**
 * Rędzin Bridge (A8 over the Oder): one H-shaped pylon, 122 m, and two decks hung on 160 stays. Measures from
 * J. Biliszczuk et al., "Most autostradowy przez Odrę", Nowoczesne Budownictwo Inżynieryjne 2/2009.
 * `s` runs along the motorway to the south, `t` to its western side, both from the axis of the pylon.
 * No dependencies and only erasable TypeScript: scripts/city/lift-redzin.mjs runs this file as is.
 */
export const REDZIN = {
  x: -13798.76, z: 8347.66, ux: 0.736921, uz: 0.675979,
  /** Roadway at the pylon, and the ground its foundation ends at */
  deck: -0.6, ground: -15.1,
  /** Middle of either deck, half of its width, half of the median between them */
  lane: 9, half: 9.6, median: 1.65,
  /** Piers of the main bridge */
  piers: [-306, -256, 256, 306],
  /** Piers of the viaducts that follow it: one in every so many metres */
  bay: 58,
  /** Abutments: way to them and height of the roadway there */
  north: -864, south: 942, northY: -7.54, southY: -8.75,
  /** Radius of the crest */
  radius: 25000,
} as const;

/** Half of the pylon, from the outside in: height above the foundation, outer and inner edge, depth along the road */
export const LEG: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 20.6, 13.6, 7], [9, 23.6, 19.5, 6.2], [11.5, 24.5, 21.3, 6], [27, 21, 17.3, 5.5], [42, 17.9, 13.8, 5], [57, 15.2, 10.6, 4.5], [66, 13.5, 8.6, 4.1], [71, 12.6, 7.4, 4],
  [76, 12.1, 7.05, 4], [90, 12.2, 7.05, 4], [106, 12.75, 7.05, 4], [122, 13.55, 7.05, 4],
];

export const redzinAt = (s: number, t: number): [number, number] => [REDZIN.x + REDZIN.ux * s - REDZIN.uz * t, REDZIN.z + REDZIN.uz * s + REDZIN.ux * t];
export const redzinOf = (x: number, z: number): [number, number] => { const [a, b] = [x - REDZIN.x, z - REDZIN.z]; return [a * REDZIN.ux + b * REDZIN.uz, b * REDZIN.ux - a * REDZIN.uz]; };

/** Height of the roadway: a crest on the pylon, then straight down to the abutments */
export function redzinRoad(s: number): number {
  const [end, y] = s < 0 ? [-REDZIN.north, REDZIN.northY] : [REDZIN.south, REDZIN.southY];
  const crest = end - Math.sqrt(end * end - 2 * REDZIN.radius * (REDZIN.deck - y));
  const a = Math.abs(s);
  return REDZIN.deck - (a < crest ? (a * a) / 2 : crest * (a - crest / 2)) / REDZIN.radius;
}
