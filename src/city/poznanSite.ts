/**
 * Where Tor Poznań really stands (Przeźmierowo, 155 km from the hall), worked out from OpenStreetMap
 * (© OpenStreetMap contributors). Also used by scripts/city/regions.mjs: after a change here the tiles in
 * public/city/poznan have to be built again. No dependencies: Node runs this file as is.
 *
 * The circuit of utils/poznanTrack.ts fits its mapped raceway without any turning (the real start straight runs
 * 0.2° off the Z axis) and without scaling: the centrelines lie 3 m apart in the middle case, 14 m at most.
 */

/** Middle of the start straight: moving it moves the circuit with its surfaces, collisions, lights, timing and signs */
export const POZNAN_ORIGIN = { x: -153724, z: 25202 } as const;

/**
 * Real ground of the circuit above that of the hall (m); it varies by 3.3 m along the lap, here it is level. The game
 * keeps the circuit at height 0: the ground here is raised by as much, along the road from Wrocław little by little.
 */
export const POZNAN_LEVEL = -41;

/**
 * The circuit's own level ground, x0, z0, x1, z1: the tiles have only its surroundings there. Tight around its barriers, because ul. Bukowska
 * passes 10 m from it in the south (X +661 from the origin).
 */
export const POZNAN_PLATE: readonly [number, number, number, number] = [
  POZNAN_ORIGIN.x - 58, POZNAN_ORIGIN.z - 512, POZNAN_ORIGIN.x + 655, POZNAN_ORIGIN.z + 488,
];

/**
 * The real way in for the GPS, offsets from the origin: from the edge of the plate, on a viaduct over the straight between
 * turns 13 and 14 and through the infield to the paddock. The tiles have the road itself and carry on with it to
 * ul. Rzemieślnicza in the west.
 */
export const POZNAN_ACCESS_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [304.8, 488], [306.3, 473.3], [308.3, 460.7], [327, 359], [328.3, 347.1], [327.1, 335], [321.9, 318.9], [300.5, 276.5],
  [296.3, 261.5], [272.7, 212.9], [264.6, 209.7], [247.6, 201.5], [230.9, 208.7], [206.6, 217.9], [193.5, 220.9], [181, 218],
  [172.1, 213], [157.4, 208.4], [140.3, 206.6], [125.1, 205.7], [112.8, 202.6], [104.8, 196.8], [96.6, 188.4], [89.4, 173.4],
  [87.7, 159], [89.7, 141.9], [97.6, 86.8], [100.8, 47.3], [104.6, 36.1], [70.1, 30],
];

/** Piers of that viaduct stand behind the rails: where it crosses the centreline, its direction, and metres from there */
export const POZNAN_VIADUCT = { x: POZNAN_ORIGIN.x + 315.5, z: POZNAN_ORIGIN.z + 420.7, ux: 0.1831, uz: -0.9831, at: [-27, 27], reach: 70 } as const;

/** Welcome board beside the way in, where it begins to climb */
export const POZNAN_ENTRANCE = { x: POZNAN_ORIGIN.x + 316, z: POZNAN_ORIGIN.z + 519 } as const;
