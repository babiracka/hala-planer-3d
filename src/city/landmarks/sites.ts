import { applySites, box, inside, type Site } from './footprints';
import type { CityTile, Ring } from '../tileFormat';
import { withKarmelkowaYard } from './karmelkowaYard';
import { isUnderpassRamp } from '../underpass';
import { arc, carParkSite, widened, type CarPark } from './carPark';
import { castoramaRing, dominikanskaPark, koronaPark, magnoliaPark, PASAZ_EXIT, pasazPark, pasazRoom, rampRings, wroclaviaPark } from './carParks';
import { CELLARS } from './cellarParks';
import { AISLES, boxAt, FENCE, FENCE_HEIGHT, FIELD_Y, fencePieces, HULL, LEVEL, BRIDGE_LEGS, MASTS, NEW_STREETS, PARKED, PAVED, ASPHALT, TERMINAL, toWorld, TOWER, VEHICLE_SIZE, VEHICLES, world } from '../../airport/plan';
import { FIELDS } from '../../airport/fields';
import { KART_HALLS, kartHallSite } from './kartHalls';
import { MALLS } from './mallPlans';
import { MILL, mill, millBays, millBox, millPark, millRing } from './millPlan';
import type { LandmarkId } from './model';
import { AREA } from '../tileFormat';
import { REDZIN, redzinAt } from './redzinPlan';
import { HALINA, HALINA_CENTRE, halinaRing } from '../../utils/halina';
import { ALL_PROPERTIES, propertyLocalToWorld, type GarageProperty } from '../../haliniarstwo/properties';
import { isHaliniarstwoOn } from '../../haliniarstwo/enabled';
import { EXTRA_PAINT_BAYS } from '../../utils/paintContainer';
import { ARENA, arenaGrounds, arenaStairs, arenaWells, between, bridgeAnchors, BRIDGE, CATHEDRAL_PORCH, grown, inTruss, joined, mastLegs, MILENIJNY, milenijnyRect, NEEDLE, needleLegs, OLYMPIC, olympicColumns, olympicFence, olympicGrounds, SEDESOWCE, shedColumns, shift, square, strip, TRZON, UNI_GATES, ZWIERZYNIECKI, zwierzynieckiRect } from './plans';

/** Where the landmarks are and what they replace; the models themselves load when one gets near */
export interface LandmarkPlace {
  id: LandmarkId;
  /** The point its model is built around (`new Kit`) */
  x: number;
  z: number;
  /** Height of the parts that show through the haze from afar (m above its ground), and how far (m) */
  tall?: { from: number; reach: number };
  site: Site;
}

const [gx, gz, hx, hz] = ARENA.gate.pts;
const gateWall = (from: number, to: number) => strip(gx + (hx - gx) * 0.085, gz + (hz - gz) * 0.085, gx + (hx - gx) * 0.9, gz + (hz - gz) * 0.9, from, to);

/** `walls`: outline of the building around the car park and the rooms in it, `height` metres high */
const parked = (p: CarPark, walls: Ring[], height: number, level: { x: number; z: number; rx: number; rz: number }): Partial<Site> => {
  let built: ReturnType<typeof carParkSite> | undefined;
  return {
    open: true, park: () => (built ??= carParkSite(p)), solid: walls.length ? [{ rings: walls, y: p.ground, height }] : [],
    taken: [...p.floors.map((f) => f.ring), ...rampRings(p), ...p.gaps.filter((g) => g.y === 0).map((g) => arc(g.x, g.z, 17, 0, 330, 11))], level: { ...level, fade: 22, y: p.ground },
  };
};

/** Rectangle on the Rędzin Bridge: along it and across */
const redzin = (s0: number, s1: number, t0: number, t1: number): Ring => [...redzinAt(s0, t0), ...redzinAt(s1, t0), ...redzinAt(s1, t1), ...redzinAt(s0, t1)];
const redzinBays = (from: number, to: number): number[] => Array.from({ length: Math.floor((to - from) / REDZIN.bay) }, (_, i) => from + (i + 1) * REDZIN.bay);

/** A car park below the ground: takes nothing away from the map above it */
const cellar = (id: keyof typeof CELLARS): LandmarkPlace => {
  const { x, z } = CELLARS[id];
  let built: ReturnType<typeof carParkSite> | undefined;
  return { id, x, z, site: { within: [x, z, x + 0.01, z, x, z + 0.01], park: () => (built ??= carParkSite(CELLARS[id])) } };
};

const kartHall = (id: keyof typeof KART_HALLS, level?: { x: number; z: number; rx: number; rz: number }): LandmarkPlace => {
  const { park } = KART_HALLS[id];
  let built: ReturnType<typeof carParkSite> | undefined;
  return { id, x: park.x, z: park.z, site: kartHallSite(KART_HALLS[id], () => (built ??= carParkSite(park)), level) };
};

const [AIRPORT, TOWER_AT] = [toWorld(915, -500), toWorld(...TOWER)];

export const LANDMARKS: readonly LandmarkPlace[] = [
  cellar('nfmPark'), cellar('pkpPark'), cellar('kartPitlane'),
  kartHall('kartLemans'), kartHall('kartTop1', { x: -7041, z: 10135, rx: 46, rz: 27 }), kartHall('kartBuforowa', { x: -4481, z: 1088, rx: 42, rz: 56 }),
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
        { rings: [square(OLYMPIC.betting.x - 0.3, OLYMPIC.betting.z - 1.1, 1.2)], y: OLYMPIC.ground, height: 3 },
      ],
      passages: [{ half: OLYMPIC.gate.half, pts: OLYMPIC.gate.pts }],
      grounds: olympicGrounds(),
      clear: [...OLYMPIC.west[1], -9940, -1400, ...OLYMPIC.east[1], -10190, -1390],
    },
  },
  {
    id: 'centennial', x: -8588, z: -102, tall: { from: 14, reach: 3200 },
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
    id: 'cathedral', x: -9295, z: 2100, tall: { from: 14, reach: 3600 },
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
  {
    id: 'redzinski', x: REDZIN.x, z: REDZIN.z, tall: { from: 34, reach: 5500 },
    site: {
      // The map has the pylon as a house across the motorway
      within: redzin(-8, 8, -29, 29), open: true,
      solid: [
        ...[-1, 1].map((e) => ({ rings: [redzin(-3.6, 3.6, e * 13.2, e * 21.4)], y: REDZIN.ground, height: 8 })),
        ...REDZIN.piers.flatMap((s) => [-1, 1].map((e) => ({ rings: [redzin(s - 1, s + 1, e * (REDZIN.lane - 3), e * (REDZIN.lane + 3))], y: REDZIN.ground, height: 8 }))),
      ],
      spans: [{
        within: redzin(REDZIN.north, REDZIN.south, -70, 70), x: REDZIN.x, z: REDZIN.z, ux: REDZIN.ux, uz: REDZIN.uz,
        at: [...redzinBays(REDZIN.piers[3], REDZIN.south - 20), ...redzinBays(-REDZIN.piers[0], -REDZIN.north - 20).map((s) => -s)],
      }],
    },
  },
  {
    id: 'sedesowce', x: SEDESOWCE.x, z: SEDESOWCE.z, tall: { from: 18, reach: 3200 },
    site: {
      within: joined(SEDESOWCE.towers.map((t) => grown(t.outline, 1))),
      // The map leaves the space under the first balconies open: only the foot stops cars
      solid: SEDESOWCE.towers.map((t) => ({ rings: [[...t.core]], y: t.ground, height: 4 })),
    },
  },
  {
    id: 'university', x: -9230, z: 2978, tall: { from: 24, reach: 2400 },
    site: {
      within: [-9280, 2903.7, -9266.5, 2895.4, -9246, 2930.6, -9234, 2918.6, -9236.8, 2909.2, -9219.4, 2908.9, -9215.9, 2922.6, -9236.5, 2942.4, -9230, 2952.3, -9208.6, 2991.3, -9201, 3004.6, -9200, 3009.5, -9181, 3047.3, -9193.8, 3055, -9217.2, 3014.8, -9225.5, 3001.2, -9250.8, 2956],
      closed: true,
      passages: [UNI_GATES.carriage, UNI_GATES.foot].map((g) => ({ half: g.half, pts: [...g.pts] })),
    },
  },
  {
    id: 'renoma', x: -8070, z: 3067,
    site: { within: [-8120, 3057, -8116, 3129, -8110, 3136.2, -8055, 3149.2, -8047, 3144, -8034, 3091, -8021.6, 2993.6, -8058, 2979, -8064, 2979, -8083.8, 2985, -8092, 3046.8, -8104, 3046.3, -8103.4, 3058.8], closed: true },
  },
  {
    id: 'nfm', x: -8432, z: 3454,
    site: { within: [-8485.8, 3480, -8431, 3396.8, -8418, 3405, -8379, 3421.2, -8412, 3475.6, -8417.6, 3473, -8429, 3498.2, -8443.5, 3511.4], keep: [[-8485, 3412, 12]] },
  },
  {
    id: 'elizabeth', x: -8958, z: 3207, tall: { from: 24, reach: 3000 },
    site: { within: [-8951.6, 3243, -8936, 3245.6, -8934, 3229.4, -8939.8, 3227, -8939.6, 3213, -8934, 3207, -8933.8, 3198, -8936, 3194, -8935.6, 3178.8, -8939, 3174.6, -8950, 3168.8, -8957, 3168.2, -8969.6, 3171.6, -8977, 3173.4, -8979.6, 3201, -8978.4, 3222.6, -8984.6, 3224.6, -8983.4, 3235.6, -8967, 3239], closed: true },
  },
  { id: 'krucza', x: -6950, z: 4208, site: { within: [-6956, 4234, -6966.6, 4186.6, -6943.4, 4181.8, -6933.4, 4229.2] } },
  { id: 'inzynierska', x: -6961, z: 6005, site: { within: [-6962.4, 5976.6, -6948.8, 5979.2, -6959.7, 6033.6, -6973.3, 6031] } },
  { id: 'karmelkowa', x: -4105, z: 7230, site: { within: [-4118.8, 7236, -4099.8, 7210.2, -4087.4, 7219.2, -4110.4, 7250.9, -4123, 7241.6] } },
  // Physics of the malls with a car park: their outline up to its roof, and the floors, ramps and railings themselves
  {
    id: 'wroclavia', x: -7287, z: 2843, site: {
      within: joined([grown(MALLS.wroclavia, 1), square(-7338, 2698, 11), square(-7249, 2698, 11)]), closed: true,
      ...parked(wroclaviaPark, [MALLS.wroclavia, box(-7326.4, 2693.3, -7260, 2702.8)], 18.1, { x: -7293, z: 2700, rx: 65, rz: 25 }),
      passages: [
        { half: 3.5, pts: [-7275.3, 2944, -7275.2, 2934] },
        { half: 3, pts: [-7298, 2685, -7298, 2698] }, { half: 3, pts: [-7289, 2685, -7289, 2698] },
        { half: 4, pts: [-7334, 2697.7, -7320, 2697.7] }, { half: 4, pts: [-7252, 2697, -7266, 2697] },
        { half: 3.4, pts: [-7345.2, 2703, -7345.2, 2716] }, { half: 3.4, pts: [-7241.8, 2703, -7241.8, 2716] },
      ],
    },
  },
  { id: 'magnolia', x: -9658, z: 6098, site: { within: grown(MALLS.magnolia, 1), closed: true } },
  { id: 'magnoliaDeck', x: magnoliaPark.x, z: magnoliaPark.z, site: { within: widened(magnoliaPark.floors[0].ring, 1), closed: true, clear: widened(magnoliaPark.floors[0].ring, 9), ...parked(magnoliaPark, [castoramaRing], 7, { x: -9505, z: 6321, rx: 106, rz: 66 }) } },
  {
    id: 'pasaz', x: -9169, z: 1181, site: {
      within: grown(MALLS.pasaz, 1), closed: true, ...parked(pasazPark, [MALLS.pasaz, pasazRoom], 20, { x: -9210, z: 1245, rx: 78, rz: 65 }),
      passages: [{ half: 3.5, pts: [-9132, 1262.2, -9150, 1254.2] }, { half: 3.6, pts: [-9272, 1180, -9259, 1194] },
        { half: 2.8, pts: [PASAZ_EXIT[0] + 1.2, PASAZ_EXIT[1] - 2.9, PASAZ_EXIT[0] - 1.2, PASAZ_EXIT[1] + 2.9] }],
    },
  },
  // The hotel next door stays
  {
    id: 'dominikanska', x: -8645, z: 2500, site: {
      within: grown(MALLS.dominikanska, 1), keep: [[-8678, 2551, 5], [-8669, 2540, 5], [-8675, 2580, 6]], closed: true,
      ...parked(dominikanskaPark, [MALLS.dominikanska], 15.6, { x: -8649, z: 2550, rx: 24, rz: 34 }),
      passages: [{ half: 3.8, pts: [-8636, 2579.5, -8647, 2550.5] }, { half: 15.8, pts: [-8653, 2541, -8652.8, 2541] }],
    },
  },
  { id: 'korona', x: -12545, z: -649, site: { within: grown(MALLS.korona, 1), closed: true } },
  { id: 'koronaGarage', x: koronaPark.x, z: koronaPark.z, site: { within: widened(koronaPark.floors[0].ring, 1), closed: true, clear: widened(koronaPark.floors[0].ring, 3), ...parked(koronaPark, [], 0, { x: -12594, z: -821, rx: 52, rz: 40 }) } },
  {
    id: 'mill', x: MILL.x, z: MILL.z, tall: { from: 14, reach: 2400 },
    site: {
      // The blocks of the map go on stopping cars
      within: millBox(-32.6, -0.4, 145.6, 43.4),
      solid: [
        { rings: [square(...mill(MILL.chimney.s, MILL.chimney.d), 1.7)], y: MILL.ground, height: 30 },
        { rings: [millBox(...MILL.ramp)], y: MILL.ground, height: 1.1 },
        ...MILL.fences.flatMap((f) => f.slice(1).map((b, i) => ({ rings: [strip(...f[i], ...b, -0.15, 0.15)], y: MILL.ground, height: 2 }))),
        ...MILL.pond.map((a, i) => ({ rings: [strip(...mill(...a), ...mill(...MILL.pond[(i + 1) % MILL.pond.length]), -0.1, 0.1)], y: MILL.ground, height: 1.2 })),
        ...MILL.masts.map((m) => ({ rings: [square(...mill(...m), 0.3)], y: MILL.ground, height: 5 })),
      ],
      grounds: [
        { kind: AREA.sand, ring: millRing(...MILL.yard), color: 0xb3a78f },
        ...millBays().lines.map((ring) => ({ kind: AREA.plaza, ring, color: 0xeeeeea })),
      ],
      clear: millRing(...MILL.yard),
      // The terrain grid is too coarse for the pond: two pits with next to no water in them
      level: { x: -12320, z: -170, rx: 45, rz: 65, fade: 25, y: -12.1 },
      park: millPark,
    },
  },
  {
    id: 'magdalena', x: -8740, z: 2867, tall: { from: 22, reach: 2200 },
    site: { within: [-8768, 2897, -8760, 2902, -8731, 2906, -8728, 2903, -8713, 2839.5, -8757, 2829, -8767, 2853], closed: true },
  },
  {
    id: 'piasek', x: -9330, z: 2461, tall: { from: 22, reach: 2400 },
    // The former abbey next to it stays
    site: { within: [-9319.5, 2484, -9312, 2462, -9308, 2449, -9302.6, 2451, -9296.5, 2439, -9306.5, 2419, -9326, 2418, -9333, 2422, -9364, 2490.5, -9332.5, 2506, -9328, 2499], keep: [[-9292.5, 2482.3, 8]], closed: true },
  },
  {
    id: 'holyCross', x: -9375, z: 2261, tall: { from: 26, reach: 3200 },
    site: { within: [-9352.5, 2253, -9364, 2249, -9363, 2231, -9377, 2225, -9391, 2234, -9398.5, 2257, -9394, 2274, -9392.5, 2293, -9387, 2296.5, -9359.5, 2297, -9357, 2272, -9352, 2266], closed: true },
  },
  { id: 'waterTower', x: -5995.1, z: 3966, tall: { from: 22, reach: 2800 }, site: { within: [-6008, 3969, -6002.5, 3952, -5990, 3950.5, -5982, 3961, -5986, 3979, -6002, 3978] } },
  {
    id: 'trzonolinowiec', x: TRZON.x, z: TRZON.z,
    // One can drive under the hanging floors
    site: { within: grown(TRZON.body, 2), open: true, closed: true, solid: [{ rings: [[...TRZON.core]], y: TRZON.ground, height: 40 }], clear: grown(TRZON.body, 2) },
  },
  {
    id: 'marketHall', x: -9085, z: 2515,
    site: { within: [-9079, 2551, -9082, 2561, -9121, 2552.5, -9104.5, 2487.5, -9099.5, 2489, -9095.5, 2472, -9088, 2469, -9066, 2474, -9062, 2482, -9045.5, 2487.5, -9051, 2511, -9064, 2508, -9063, 2522, -9072, 2521, -9073, 2528, -9062.5, 2531, -9066, 2544.5], closed: true },
  },
  { id: 'opera', x: -8302, z: 3157, site: { within: [-8273, 3125, -8283, 3121.5, -8282.5, 3117, -8303, 3112, -8305, 3116.5, -8313.8, 3114, -8331.5, 3193.5, -8297, 3203], closed: true } },
  { id: 'nationalMuseum', x: -8934, z: 1994, site: { within: [-8889.5, 1964.5, -8942, 1942, -8952, 1947, -8980, 2022, -8924.5, 2047], closed: true } },
  {
    id: 'panorama', x: -8841.4, z: 2218,
    site: { within: [-8831, 2151, -8861, 2150, -8863, 2186, -8873.5, 2191, -8867, 2199, -8862, 2202, -8866, 2219, -8859, 2236, -8864.5, 2250, -8857, 2259, -8849.5, 2252, -8850, 2241, -8835, 2241, -8817, 2222, -8820, 2205, -8832.5, 2196], closed: true },
  },
  {
    // Only the pylons and the stays; the roadways are those of the map
    id: 'milenijny', x: MILENIJNY.x, z: MILENIJNY.z, tall: { from: 24, reach: 3200 },
    site: {
      within: joined(MILENIJNY.pylons.map((s) => milenijnyRect(s - 3, s + 3, -11, 11))),
      solid: MILENIJNY.pylons.flatMap((s) => [-1, 1].map((e) => ({ rings: [milenijnyRect(s - 1.6, s + 1.6, e * (MILENIJNY.side - 0.85), e * (MILENIJNY.side + 0.85))], y: -9.6, height: 8 }))),
      spans: [{ within: milenijnyRect(-25, 280, -14, 14), x: MILENIJNY.x, z: MILENIJNY.z, ux: MILENIJNY.ux, uz: MILENIJNY.uz, at: [-17, 272] }],
    },
  },
  {
    id: 'michal', x: -10053, z: 1820, tall: { from: 26, reach: 3200 },
    site: { within: [-10028, 1804, -10038, 1796, -10046, 1787, -10055, 1781, -10062, 1788, -10076, 1792, -10076, 1820, -10069, 1840, -10073, 1848, -10066, 1857, -10038, 1857, -10031, 1850, -10036, 1822, -10028, 1815], closed: true },
  },
  {
    id: 'wojciech', x: -8735, z: 2564, tall: { from: 24, reach: 2600 },
    site: { within: [-8764, 2598, -8757, 2565, -8752, 2551, -8744, 2529, -8729, 2524, -8711, 2529, -8711, 2538, -8715, 2560, -8712, 2573, -8715, 2584, -8728, 2588, -8732, 2600, -8735, 2604], closed: true },
  },
  { id: 'wojewodzki', x: -8852, z: 1838, site: { within: [-8932, 1904, -8873, 1930, -8841, 1872, -8823, 1849, -8771, 1798, -8811, 1748, -8860, 1792, -8893, 1832], closed: true } },
  {
    // The canopies behind it stay
    id: 'swiebodzki', x: -8500, z: 3960,
    site: { within: [-8562, 3919, -8546, 3915, -8547, 3898, -8536, 3887, -8512, 3887, -8503, 3904, -8485, 3904, -8469, 3988, -8403, 3980, -8399, 4013, -8440, 4014, -8447, 4027, -8466, 4030.5, -8485, 4009, -8500, 3929, -8510, 3916.5, -8537.4, 3921.6, -8530, 3976, -8524, 3976, -8514.5, 4056.5, -8535, 4061, -8555, 3983], closed: true },
  },
  { id: 'nadodrze', x: -10505, z: 3131, site: { within: [-10487, 3084, -10506.5, 3080, -10527, 3180, -10518, 3182, -10503, 3177, -10487, 3127], closed: true } },
  {
    id: 'poczta', x: -8600, z: 2224, tall: { from: 26, reach: 2200 },
    site: { within: [-8527, 2237, -8640, 2193, -8665, 2190, -8672, 2215, -8668, 2242, -8649, 2243, -8649, 2223, -8641, 2215, -8613, 2226, -8619, 2247, -8584, 2253, -8577, 2239, -8550, 2250, -8549, 2259, -8534, 2260], closed: true },
  },
  { id: 'grobla', x: -8266.8, z: 1249.6, tall: { from: 22, reach: 2000 }, site: { within: [-8245, 1237, -8279, 1228, -8289, 1262, -8255, 1271], closed: true } },
  {
    // Two towers; the canopies between them are those of the map
    id: 'kredka', x: -9387, z: 617, tall: { from: 26, reach: 4000 },
    site: { within: joined([[-9397, 612, -9405, 597.5, -9424, 597, -9436, 615, -9428, 630, -9408, 630], [-9339.5, 621, -9346, 608, -9365, 608, -9375, 623, -9368, 636, -9350, 636]]) },
  },
  {
    // Its deck stays that of the map
    id: 'zwierzyniecki', x: (ZWIERZYNIECKI.from[0] + ZWIERZYNIECKI.to[0]) / 2, z: (ZWIERZYNIECKI.from[1] + ZWIERZYNIECKI.to[1]) / 2,
    site: {
      within: zwierzynieckiRect(0, 58.6, -10, 10),
      solid: [
        ...[-1, 1].map((e) => ({ rings: [zwierzynieckiRect(0, 58.6, e * ZWIERZYNIECKI.side - 0.3, e * ZWIERZYNIECKI.side + 0.3)], y: ZWIERZYNIECKI.deck, height: 1.6 })),
        ...[-2.2, 60.8].flatMap((s) => [-1, 1].map((e) => ({ rings: [zwierzynieckiRect(s - 1.3, s + 1.3, e * ZWIERZYNIECKI.obelisk - 1.3, e * ZWIERZYNIECKI.obelisk + 1.3)], y: ZWIERZYNIECKI.deck, height: 8 }))),
      ],
    },
  },
  { id: 'afrykarium', x: -8308, z: 28, site: { within: [-8300, -59, -8245, -33, -8268, 12, -8276, 32, -8217, 41, -8219, 59, -8286, 50, -8319, 116, -8371, 90], closed: true } },
  {
    // With the walkways to the aircraft, which the map has as houses
    id: 'airport', x: AIRPORT[0], z: AIRPORT[1],
    site: {
      within: world([[795, -575], [1032, -575], [1032, -405], [795, -405]]), open: true, closed: true,
      solid: [
        { rings: [world([[TERMINAL.s0, TERMINAL.back + 12], [TERMINAL.s1, TERMINAL.back + 12], [TERMINAL.s1, TERMINAL.front], [TERMINAL.s0, TERMINAL.front]])], y: FIELD_Y, height: 15 },
        ...BRIDGE_LEGS.map(([s, q]) => ({ rings: [world(boxAt(s, q, 0, 0.9, 0.9))], y: FIELD_Y, height: 3 })),
      ],
    },
  },
  { id: 'airportTower', x: TOWER_AT[0], z: TOWER_AT[1], tall: { from: 14, reach: 2600 }, site: { within: square(TOWER_AT[0], TOWER_AT[1], 10) } },
  // Markings, lights and signs, a stretch of the runway each
  ...FIELDS.map(({ id, from, to }) => { const [x, z] = toWorld((from + to) / 2, -60); return { id, x, z, site: { within: [x, z, x + 0.01, z, x, z + 0.01] } }; }),
];

/** The airfield itself: level ground, pavement, the fence and what stands about. Takes no blocks away, its outline is only a diagonal */
const [NW, SE] = [[Math.min(...FENCE.map((p) => toWorld(...p)[0])), Math.min(...FENCE.map((p) => toWorld(...p)[1]))], [Math.max(...FENCE.map((p) => toWorld(...p)[0])), Math.max(...FENCE.map((p) => toWorld(...p)[1]))]];
const AIRFIELD_SITE: Site = {
  within: [NW[0], NW[1], SE[0], SE[1], SE[0], SE[1] - 0.01],
  grounds: [
    ...PAVED.map((r) => ({ kind: AREA.built, ring: world(r), color: 0x98968f, under: true })),
    ...ASPHALT.map((r) => ({ kind: AREA.built, ring: world(r), color: 0x5c5d5f })),
  ],
  clear: world(FENCE),
  // The service road of the apron is a viaduct on the map. In front of the stunt ramp the bays stay empty: the jump needs room for a mistake
  taken: [world(FENCE), world([[666, -565], [687, -565], [687, -474], [666, -474]])],
  renewed: { within: world(NEW_STREETS), lanes: AISLES.map(world) },
  rails: fencePieces(12).map(([a, b]) => { const [ax, az] = toWorld(...a); const [bx, bz] = toWorld(...b); return { ax, az, bx, bz, lo: FIELD_Y - 1, hi: FIELD_Y + FENCE_HEIGHT }; }),
  solid: [
    ...PARKED.map(([s, q, turn]) => ({ rings: [world(boxAt(s, q, turn, HULL.length, HULL.width))], y: FIELD_Y, height: 5 })),
    ...VEHICLES.map(([kind, s, q, turn]) => ({ rings: [world(boxAt(s, q, turn, VEHICLE_SIZE[kind][0] / 2, VEHICLE_SIZE[kind][1] / 2))], y: FIELD_Y, height: 2.5 })),
    ...MASTS.map(([s, q]) => ({ rings: [world(boxAt(s, q, 0, 0.5, 0.5))], y: FIELD_Y, height: 20 })),
  ],
  plain: { ring: world(LEVEL), fade: 70, y: FIELD_Y },
};

/** The old hall takes the eastern end of a long building; its model is HalinaHall.tsx, its walls are in turningPath.ts and geometry.ts */
const HALINA_WALL = { x: HALINA.X_MIN - HALINA.WALL_T, z: HALINA.Z_MIN - HALINA.WALL_T, end: HALINA.Z_MAX + HALINA.WALL_T };
const HALINA_YARD = halinaRing(HALINA.GRAVEL_X_MIN, HALINA.GRAVEL_Z_MIN, HALINA.X_MIN, HALINA.GRAVEL_Z_MAX);
const HALINA_SITE: Site = {
  within: halinaRing(HALINA_WALL.x - 1, HALINA_WALL.z - 1, HALINA_WALL.x + 9.6, HALINA_WALL.z + 35),
  // Not quite as deep as on the map (8.6 m), to leave the side door free
  rest: halinaRing(HALINA_WALL.x, HALINA_WALL.end + 0.02, HALINA_WALL.x + 8.1, HALINA_WALL.z + 34.04),
  grounds: [{ kind: AREA.sand, ring: HALINA_YARD, color: 0x8c8474 }],
  clear: halinaRing(HALINA.GRAVEL_X_MIN - 1, HALINA.GRAVEL_Z_MIN, HALINA.X_MAX + 1.5, HALINA.GRAVEL_Z_MAX),
  taken: [HALINA_YARD, halinaRing(HALINA.X_MIN, HALINA.Z_MIN, HALINA.X_MAX, HALINA.Z_MAX)],
  // The ground falls by 40 cm under the floor
  level: { x: HALINA_CENTRE.x, z: HALINA_CENTRE.z, rx: 12, rz: 12, fade: 20, y: -5.15 },
};

/** Le Mans Bielany (utils/kartTracks.ts) lies on a car park, whose aisles make room for it */
const BIELANY_YARD: Ring = [-1512.3, 7739.5, -1459.5, 7739.5, -1459.5, 7817, -1505, 7817, -1512.3, 7802];
const BIELANY_SITE: Site = {
  within: [-1512, 7740, -1511.99, 7740, -1512, 7740.01],
  grounds: [{ kind: AREA.plaza, ring: BIELANY_YARD, color: 0xa39d92 }],
  clear: BIELANY_YARD, taken: [BIELANY_YARD],
  level: { x: -1486, z: 7778, rx: 38, rz: 50, fade: 20, y: 6.5 },
};

/** Cut out the original sealed OSM dummy blocks where our enterable Wrocław garages & halls stand */
function propertyRectRing(p: GarageProperty, padX: number, padZ: number): Ring {
  const hx = p.length / 2 + padX;
  const hz = p.width / 2 + padZ;
  const c0 = propertyLocalToWorld(p, -hx, -hz);
  const c1 = propertyLocalToWorld(p, hx, -hz);
  const c2 = propertyLocalToWorld(p, hx, hz);
  const c3 = propertyLocalToWorld(p, -hx, hz);
  return [c0.x, c0.z, c1.x, c1.z, c2.x, c2.z, c3.x, c3.z];
}

/** Height of the ground in the middle of each hall, from the city tiles: theirs falls by up to half a metre under the floor. Redo after moving one */
const HALL_GROUND: Record<string, number> = {
  'hala-zerniki-1': -11.27, 'hala-zerniki-2': -10.33, 'hala-zerniki-3': -10.28,
  'hala-kowale-1': -11.76, 'hala-kowale-2': -12.46, 'hala-kowale-3': -12.63,
  'hala-siechnice-1': -7.5, 'hala-siechnice-2': -7.8, 'hala-siechnice-3': -7.24,
  'hala-fabryczna-1': -10, 'hala-fabryczna-2': -8.44, 'hala-fabryczna-3': -10.35,
  // The first two share a square of the height grid
  'hala-krzyki-1': -8.8, 'hala-krzyki-2': -8.8, 'hala-krzyki-3': -9.25,
  'hala-bielany-1': 6.03, 'hala-bielany-2': 6.9, 'hala-bielany-3': 6.56,
};

const RENTABLE_BUILDING_SITES: Site[] = ALL_PROPERTIES
  .filter((p) => !p.isMainHall && p.kind !== 'parking' && p.district !== 'Smardzów')
  .map((p): Site => {
    const footprint = propertyRectRing(p, 1.4, 1.4);
    return { within: footprint, cut: true, clear: propertyRectRing(p, 5.0, 2.5), taken: [footprint],
      // No lawn: its grass would grow through the floor
      grounds: [{ kind: AREA.plaza, ring: footprint }],
      flat: p.id in HALL_GROUND ? { ring: propertyRectRing(p, 0, 0), y: HALL_GROUND[p.id] } : undefined,
    };
  });

/** No trees, parked cars or lamps of the map where a hall's paint container stands */
const PAINT_BAY_SITES: Site[] = EXTRA_PAINT_BAYS.map((b): Site => {
  const ring = box(b.backX - 1, b.centerZ - b.innerWidth / 2 - 1, b.mouthX + 5, b.centerZ + b.innerWidth / 2 + 1);
  return { within: ring, cut: true, clear: ring, taken: [ring] };
});
RENTABLE_BUILDING_SITES.push(...PAINT_BAY_SITES);

const BASE_SITES = [...LANDMARKS.map((l) => l.site), HALINA_SITE, BIELANY_SITE, AIRFIELD_SITE];
/** Right on the main thread; the tile worker does not know the mode and is told by `setRentableSites` */
let SITES = isHaliniarstwoOn() ? [...BASE_SITES, ...RENTABLE_BUILDING_SITES] : BASE_SITES;
export function setRentableSites(on: boolean): void {
  if (on !== SITES.length > BASE_SITES.length) SITES = on ? [...BASE_SITES, ...RENTABLE_BUILDING_SITES] : BASE_SITES;
}

/** The tile as the game wants it: the plain blocks make room for the models */
export const withLandmarks = (tile: CityTile, ix: number, iz: number): CityTile => withKarmelkowaYard(applySites(tile, ix, iz, SITES), ix, iz);

/** For the map, which otherwise shows the blocks as they are: only makes room for the old hall, and paves the airfield */
export const withHalina = (tile: CityTile, ix: number, iz: number): CityTile => applySites(tile, ix, iz, [HALINA_SITE, AIRFIELD_SITE]);

/** In or right in front of a gateway through a landmark, in the steel of one, in a car park or on the ramp of an underpass: no place for a street lamp of the map */
export const isGateway = (x: number, z: number): boolean => inTruss(x, z) || isUnderpassRamp(x, z, 0.4) || SITES.some((s) => ((s.plates || s.park) && (inside(x, z, s.within) || s.taken?.some((r) => inside(x, z, r)))) || s.passages?.some(({ half, pts: [ax, az, bx, bz] }) => inside(x, z, strip(ax * 1.1 - bx * 0.1, az * 1.1 - bz * 0.1, bx, bz, -half - 0.5, half + 0.5))));

/** On the grounds of a landmark, which has its own things standing about, or on the ramp of an underpass */
export const isLandmark = (x: number, z: number): boolean => isUnderpassRamp(x, z, 0.4) || SITES.some((s) => inside(x, z, s.within));

/** The same with the space around it that has to stay open: nothing may be added there */
export const isLandmarkGround = (x: number, z: number): boolean => isLandmark(x, z) || SITES.some((s) => (s.clear && inside(x, z, s.clear)) || s.taken?.some((r) => inside(x, z, r)));
