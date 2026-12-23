import { applySites, box, inside, type Site } from './footprints';
import type { CityTile } from '../tileFormat';
import type { LandmarkId } from './model';
import { ARENA, arenaGrounds, arenaStairs, arenaWells, between, bridgeAnchors, BRIDGE, CATHEDRAL_PORCH, inTruss, mastLegs, NEEDLE, needleLegs, OLYMPIC, olympicColumns, olympicFence, olympicGrounds, shedColumns, shift, square, strip } from './plans';

/** Where the landmarks are and what they replace; the models themselves load when one gets near */
export interface LandmarkPlace {
  id: LandmarkId;
  x: number;
  z: number;
  /** Height of the parts that show through the haze from afar (m above its ground), and how far (m) */
  tall?: { from: number; reach: number };
  site: Site;
}

const [gx, gz, hx, hz] = ARENA.gate.pts;
const gateWall = (from: number, to: number) => strip(gx + (hx - gx) * 0.085, gz + (hz - gz) * 0.085, gx + (hx - gx) * 0.9, gz + (hz - gz) * 0.9, from, to);

export const LANDMARKS: readonly LandmarkPlace[] = [
  {
    id: 'skyTower', x: -7040, z: 3890, tall: { from: 35, reach: 6500 },
    site: { within: [-7046, 3776, -7116, 3882, -7112, 3900, -7050, 3938, -7020, 3932, -7006, 3978, -6990, 3991, -6968, 3989, -6922, 3856, -6946, 3834, -7024, 3783] },
  },
  {
    id: 'station', x: -7560, z: 2700,
    site: {
      within: [-7606, 2802, -7593, 2714, -7602, 2713, -7601, 2693, -7589, 2693, -7576, 2606, -7540, 2608, -7518, 2612, -7500, 2512, -7413, 2525, -7451, 2752, -7518, 2743, -7524, 2805],
      closed: true,
      keep: [[-7545, 2820, 20]],
      solid: [
        ...shedColumns().map((r) => ({ rings: [r], y: -5, height: 6 })),
        // Porch of the main entrance
        { rings: [[-7591.5, 2708.7, -7599, 2707.1, -7597.4, 2696.3, -7590, 2696.5]], y: -7, height: 14 },
      ],
      clear: [-7660, 2682, -7660, 2724, -7600, 2724, -7600, 2682],
    },
  },
  {
    id: 'arena', x: ARENA.x, z: ARENA.z,
    site: {
      within: ARENA.esplanade,
      open: true,
      closed: true,
      solid: [
        { rings: [ARENA.esplanade, ARENA.outline, ...arenaWells()], y: ARENA.ground, height: 5.7 },
        { rings: [ARENA.outline, ARENA.inner], y: ARENA.ground, height: 39 },
        { rings: [gateWall(3.7, 4.2)], y: ARENA.ground, height: 5 },
        { rings: [gateWall(-4.2, -3.7)], y: ARENA.ground, height: 5 },
        ...arenaStairs().map((r) => ({ rings: [r], y: ARENA.ground, height: 5 })),
      ],
      passages: [{ half: ARENA.gate.half, pts: [gx + (gx - hx) * 0.1, gz + (gz - hz) * 0.1, hx, hz] }],
      grounds: arenaGrounds(),
      clear: ARENA.esplanade,
      level: { x: ARENA.x, z: ARENA.z, rx: 135, rz: 112, fade: 30, y: ARENA.ground },
    },
  },
  {
    id: 'olympic', x: OLYMPIC.x, z: OLYMPIC.z, tall: { from: 28, reach: 2600 },
    site: {
      within: [-10206, -1386, -10204, -1358, -10196, -1343, -10181, -1326.5, -10165, -1312, -10140, -1300, -10070, -1297, -10020, -1304, -9960, -1318, -9928, -1350, -9880, -1358, -9850, -1370, -9850, -1452, -9885, -1460, -9940, -1462, -9960, -1475, -10000, -1481, -10080, -1481, -10150, -1462, -10190, -1425],
      open: true,
      solid: [
        ...OLYMPIC.walls.map((w) => ({ rings: [between(w, shift(w, 0.5))], y: OLYMPIC.ground, height: 9 })),
        ...[OLYMPIC.west, OLYMPIC.east].map(([a, b]) => ({ rings: [between(a, b)], y: OLYMPIC.ground, height: 9 })),
        ...[OLYMPIC.tower, OLYMPIC.towerBase, OLYMPIC.northGate, ...OLYMPIC.gateSides, OLYMPIC.middle, ...OLYMPIC.halls].map((r) => ({ rings: [r], y: OLYMPIC.ground, height: 10 })),
        ...[3.1, -3.4].map((d) => { const [ax, az, bx, bz] = OLYMPIC.gate.pts; return { rings: [strip(ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25, ax * 0.2 + bx * 0.8, az * 0.2 + bz * 0.8, d, d + 0.3)], y: OLYMPIC.ground, height: 5 }; }),
        ...olympicColumns().map(([x, z]) => ({ rings: [square(x, z, 0.35)], y: OLYMPIC.ground, height: 5 })),
        ...olympicFence().map((r) => ({ rings: [between(r, shift(r, 0.2))], y: OLYMPIC.field, height: 1.2 })),
        ...mastLegs().map(([x, z]) => ({ rings: [square(x, z, 0.4)], y: OLYMPIC.ground, height: 12 })),
      ],
      passages: [{ half: OLYMPIC.gate.half, pts: OLYMPIC.gate.pts }],
      grounds: olympicGrounds(),
      clear: [...OLYMPIC.west[1], -9940, -1400, ...OLYMPIC.east[1], -10190, -1390],
    },
  },
  {
    id: 'centennial', x: -8600, z: -60, tall: { from: 14, reach: 3200 },
    site: {
      within: [-8606, -33, -8618, -29.5, -8631, -40, -8641, -70, -8645, -84, -8653, -108, -8653, -117, -8662, -121, -8655, -145, -8637, -146, -8612, -156, -8587, -167, -8573, -168, -8569, -176, -8546, -169, -8541, -161, -8536, -134, -8523, -100, -8523, -88, -8515, -84, -8513, -75, -8521, -59.5, -8537, -58, -8565, -49, -8590, -38],
      solid: needleLegs().map((r) => ({ rings: [r], y: NEEDLE.ground, height: 5 })),
      clear: square(NEEDLE.x, NEEDLE.z, 13),
    },
  },
  {
    id: 'townHall', x: -8738, z: 3076, tall: { from: 20, reach: 2400 },
    site: { within: [-8732.9, 3106.5, -8729, 3098.5, -8725.8, 3087, -8721.5, 3078, -8717, 3067, -8713.5, 3056.5, -8719, 3053.5, -8727, 3054.5, -8748.2, 3046.2, -8758.4, 3071.5, -8764.8, 3086.8, -8758.8, 3089.2, -8761, 3095, -8751, 3099.2, -8736, 3105.5], keep: [[-8767, 3089, 8]] },
  },
  {
    id: 'cathedral', x: -9295, z: 2110, tall: { from: 14, reach: 3600 },
    site: {
      within: [-9303, 2133, -9271, 2128.5, -9271, 2110, -9281, 2048, -9286, 2033, -9318, 2033, -9334, 2046, -9334, 2058, -9323, 2065, -9313, 2108, -9313, 2120],
      solid: [{ rings: [CATHEDRAL_PORCH], y: -8.8, height: 9 }],
    },
  },
  {
    id: 'grunwaldzki', x: (BRIDGE.from[0] + BRIDGE.to[0]) / 2, z: (BRIDGE.from[1] + BRIDGE.to[1]) / 2,
    // The hidden piers of the map go on stopping cars, everything above the deck is out of their way
    site: { within: box(-8838, 1580, -8755, 1708), solid: bridgeAnchors().map((r) => ({ rings: [r], y: BRIDGE.deck, height: 1.4 })) },
  },
];

const SITES = LANDMARKS.map((l) => l.site);

/** The tile as the game wants it: the plain blocks make room for the models */
export const withLandmarks = (tile: CityTile, ix: number, iz: number): CityTile => applySites(tile, ix, iz, SITES);

/** In or right in front of a gateway through a landmark, or in the steel of one: no place for a street lamp of the map */
export const isGateway = (x: number, z: number): boolean => inTruss(x, z) || SITES.some((s) => s.passages?.some(({ half, pts: [ax, az, bx, bz] }) => inside(x, z, strip(ax * 1.1 - bx * 0.1, az * 1.1 - bz * 0.1, bx, bz, -half - 0.5, half + 0.5))));

/** On the grounds of a landmark, which has its own things standing about */
export const isLandmark = (x: number, z: number): boolean => SITES.some((s) => inside(x, z, s.within));
