/**
 * Where GoKart Poznań really stands: a former part of the Cinema City Kinepolis car park in Poznań, fitted to
 * OpenStreetMap (© OpenStreetMap contributors) within 7 cm. The track has metres of its own (utils/kartLine.ts); this is
 * where they lie in the world. Also used by scripts/city/regions.mjs: after a change here the tiles in
 * public/city/gokart have to be built again. No dependencies: Node runs this file as is.
 */

/** Zero of the track's own metres, and its turn (rad) */
export const GOKART_AT = { x: -149231.59, z: 13079.51 } as const;
export const GOKART_TURN = -0.68067;

const [S, C] = [Math.sin(GOKART_TURN), Math.cos(GOKART_TURN)];
export const gokartToWorld = ([x, z]: readonly [number, number]): [number, number] => [GOKART_AT.x + x * C - z * S, GOKART_AT.z + x * S + z * C];

/** The fenced ground: x from the grass at the street to the car park of the cinema, z along both */
const GROUND = { x0: -16, x1: 23.5, z0: -55, z1: 39 } as const;

/** Metres from that ground, 0 on it. The tiles are level at height 0 there and around it */
export function gokartDistance(x: number, z: number): number {
  const [dx, dz] = [x - GOKART_AT.x, z - GOKART_AT.z];
  const [lx, lz] = [dx * C + dz * S, dz * C - dx * S];
  return Math.hypot(Math.max(GROUND.x0 - lx, 0, lx - GROUND.x1), Math.max(GROUND.z0 - lz, 0, lz - GROUND.z1));
}
