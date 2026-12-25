/**
 * Where Tor Krzywa really stands (the old airfield by Osła, 98 km west of the hall), worked out from OpenStreetMap
 * (© OpenStreetMap contributors). Also used by scripts/city/regions.mjs: after a change here the tiles in
 * public/city/krzywa have to be built again. No dependencies: Node runs this file as is.
 *
 * The track of utils/raceTrack.ts is moved here without any turning (the real one lies 0.6° off): the centrelines are
 * within 3 m of the mapped ones.
 */

/** What the coordinates of the track, its paddock and its props count from */
export const KRZYWA_ORIGIN = { x: -27685, z: 94247 } as const;

/**
 * Real ground of the track above that of the hall (m). The game keeps the track at height 0: the ground here is lowered
 * by as much, along the road from Wrocław little by little.
 */
export const KRZYWA_LEVEL = 78;

/** The track's own ground, x0, z0, x1, z1: left out of the tiles */
export const KRZYWA_PLATE: readonly [number, number, number, number] = [
  KRZYWA_ORIGIN.x + 40, KRZYWA_ORIGIN.z - 446, KRZYWA_ORIGIN.x + 246, KRZYWA_ORIGIN.z + 308,
];
