import type { SolidBox } from '../fuel/stations';
import mapped from './stations.json';

/**
 * Police stations: the building with its cells and, next to it, the car park with the cars taken from those who were
 * arrested. Real places from OpenStreetMap (scripts/city/build-police.mjs). A leaf module without React or three.js.
 * Local axes: the front with the gate is at +Z, the building on the left (-X), the car park on the right.
 */
export interface PoliceStation { id: string; name: string; x: number; z: number; rotY: number; /** Floor, above the yard of the hall (m) */ y: number }
export const POLICE_STATIONS: readonly PoliceStation[] = (mapped as Array<[string, string, number, number, number, number]>)
  // A little above the ground, which is not quite level
  .map(([id, name, x, z, rotY, y]) => ({ id, name, x, z, rotY, y: y + 0.1 }));

/** Half of the level plot, and how far its edge slopes down to the ground around it (m) */
export const PLOT = { x: 14, z: 8.5, slope: 2 } as const;
/** Outer walls of the building */
export const HOUSE = { x0: -14, x1: -1, z0: -7, z1: 5, height: 3.1 } as const;
export const WALL = 0.24;
/** Wall with the bars of the cells, and the one between them and the front room */
export const BARS_Z = -3.4;
const HALL_Z = -0.8;
/** Walls between the cells */
export const CELL_X = [-13.8, -9.6, -5.4, -1.2] as const;
/** Width of a cell's door, in the middle of its bars */
export const CELL_DOOR = 1.1;
export const CELLS = 3;
export const cellMiddle = (cell: number): number => (CELL_X[cell] + CELL_X[cell + 1]) / 2;
export const DESK = { x: -8.2, z: 1.7, width: 3.4, depth: 0.7 } as const;

/** Middle, width along X, length along Z, and what it is */
export interface Part { x: number; z: number; w: number; l: number; kind: 'outer' | 'inner' | 'bars' | 'fence' | 'bunk' | 'toilet' | 'desk' | 'bench' | 'locker' | 'post' }
/** From one end to the other along one of the axes */
const alongX = (kind: Part['kind'], x0: number, x1: number, z: number, thick = WALL): Part => ({ kind, x: (x0 + x1) / 2, z, w: x1 - x0, l: thick });
const alongZ = (kind: Part['kind'], x: number, z0: number, z1: number, thick = WALL): Part => ({ kind, x, z: (z0 + z1) / 2, w: thick, l: z1 - z0 });
const H = WALL / 2;

/** Openings one walks through: the front door, the one to the car park, the one to the cells */
export const DOORS = { front: [-4.6, -3], side: [2.2, 3.8], cells: [-4.4, -3] } as const;
export const PARTS: readonly Part[] = [
  alongX('outer', HOUSE.x0, HOUSE.x1, HOUSE.z0 + H),
  alongZ('outer', HOUSE.x0 + H, HOUSE.z0 + WALL, HOUSE.z1 - WALL),
  alongX('outer', HOUSE.x0, DOORS.front[0], HOUSE.z1 - H),
  alongX('outer', DOORS.front[1], HOUSE.x1, HOUSE.z1 - H),
  alongZ('outer', HOUSE.x1 - H, HOUSE.z0 + WALL, DOORS.side[0]),
  alongZ('outer', HOUSE.x1 - H, DOORS.side[1], HOUSE.z1 - WALL),
  alongX('inner', HOUSE.x0 + WALL, DOORS.cells[0], HALL_Z),
  alongX('inner', DOORS.cells[1], HOUSE.x1 - WALL, HALL_Z),
  alongZ('inner', CELL_X[1], HOUSE.z0 + WALL, BARS_Z, 0.16),
  alongZ('inner', CELL_X[2], HOUSE.z0 + WALL, BARS_Z, 0.16),
  ...Array.from({ length: CELLS }, (_, i) => i).flatMap((i): Part[] => [
    alongX('bars', CELL_X[i], cellMiddle(i) - CELL_DOOR / 2, BARS_Z, 0.08),
    alongX('bars', cellMiddle(i) + CELL_DOOR / 2, CELL_X[i + 1], BARS_Z, 0.08),
    { kind: 'bunk', x: CELL_X[i] + 0.6, z: -5.6, w: 0.85, l: 2 },
    { kind: 'toilet', x: CELL_X[i + 1] - 0.5, z: -6.4, w: 0.42, l: 0.6 },
  ]),
  { kind: 'desk', x: DESK.x, z: DESK.z, w: DESK.width, l: DESK.depth },
  { kind: 'bench', x: -11.6, z: 4.35, w: 2.4, l: 0.5 },
  { kind: 'locker', x: -12.2, z: -0.4, w: 2.4, l: 0.5 },
  // Around the car park; the gate is open
  alongX('fence', HOUSE.x1, PLOT.x, -PLOT.z + 0.15, 0.1),
  alongZ('fence', HOUSE.x1 + 0.05, -PLOT.z + 0.15, HOUSE.z0, 0.1),
  alongZ('fence', PLOT.x - 0.15, -PLOT.z + 0.15, PLOT.z - 0.15, 0.1),
  alongX('fence', 7.6, PLOT.x - 0.15, PLOT.z - 0.15, 0.1),
  { kind: 'post', x: 7.5, z: PLOT.z - 0.15, w: 0.3, l: 0.3 },
  { kind: 'post', x: -0.6, z: PLOT.z - 0.15, w: 0.3, l: 0.3 },
];

const turned = (s: PoliceStation, lx: number, lz: number): { x: number; z: number } => {
  const [c, n] = [Math.cos(s.rotY), Math.sin(s.rotY)];
  return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
};
const localX = (s: PoliceStation, x: number, z: number): number => (x - s.x) * Math.cos(s.rotY) - (z - s.z) * Math.sin(s.rotY);
const localZ = (s: PoliceStation, x: number, z: number): number => (x - s.x) * Math.sin(s.rotY) + (z - s.z) * Math.cos(s.rotY);

// --- finding the one around a point: asked for every height in the city, so cheap ------------------

const CELL = 64;
const REACH = Math.hypot(PLOT.x, PLOT.z) + 12;
const cells = new Map<number, PoliceStation>();
const cellKey = (i: number, j: number): number => (i + 8192) * 16384 + j + 8192;
for (const s of POLICE_STATIONS) {
  for (let i = Math.floor((s.x - REACH) / CELL); i <= Math.floor((s.x + REACH) / CELL); i++) {
    for (let j = Math.floor((s.z - REACH) / CELL); j <= Math.floor((s.z + REACH) / CELL); j++) cells.set(cellKey(i, j), s);
  }
}
/** The station that may have a part near a point: they are far apart */
export const policeStationNear = (x: number, z: number): PoliceStation | null => cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? null;

/** The level plot under a station: `ground` turned into its floor, sloping at the edge */
export function policePlotHeight(x: number, z: number, ground: number): number {
  const s = policeStationNear(x, z);
  if (!s) return ground;
  const out = Math.max(Math.abs(localX(s, x, z)) - PLOT.x, Math.abs(localZ(s, x, z)) - PLOT.z);
  if (out >= PLOT.slope) return ground;
  return out <= 0 ? s.y : s.y + ((ground - s.y) * out) / PLOT.slope;
}
export function isOnPolicePlot(x: number, z: number): boolean {
  const s = policeStationNear(x, z);
  return s !== null && Math.abs(localX(s, x, z)) < PLOT.x + PLOT.slope && Math.abs(localZ(s, x, z)) < PLOT.z + PLOT.slope;
}

// --- what is solid ----------------------------------------------------------------------------------

const boxOf = (s: PoliceStation, p: Omit<Part, 'kind'>): SolidBox => ({ ...turned(s, p.x, p.z), rotY: s.rotY, width: p.w, length: p.l });
const walls = new Map<PoliceStation, SolidBox[]>();
const blocks = new Map<PoliceStation, SolidBox[]>();
const NONE: readonly SolidBox[] = [];
/** Cell whose door is shut for us (jail.ts), -1 = none */
let shut = -1;
let shutAt: PoliceStation | null = null;
export function setShutCell(s: PoliceStation | null, cell: number): void { shutAt = s; shut = cell; }

/** For somebody on foot */
export function policeWalls(x: number, z: number): readonly SolidBox[] {
  const s = policeStationNear(x, z);
  if (!s) return NONE;
  let list = walls.get(s);
  if (!list) walls.set(s, (list = PARTS.map((p) => boxOf(s, p))));
  return s === shutAt && shut >= 0 ? [...list, boxOf(s, { x: cellMiddle(shut), z: BARS_Z, w: CELL_DOOR, l: 0.08 })] : list;
}
/** The building as one block */
export const policeHouse = (s: PoliceStation): SolidBox =>
  boxOf(s, { x: (HOUSE.x0 + HOUSE.x1) / 2, z: (HOUSE.z0 + HOUSE.z1) / 2, w: HOUSE.x1 - HOUSE.x0, l: HOUSE.z1 - HOUSE.z0 });
/** For a car: the whole building is one block, and the fence is as thick as it takes not to jump over it */
export function policeBlocks(x: number, z: number): readonly SolidBox[] {
  const s = policeStationNear(x, z);
  if (!s) return NONE;
  let list = blocks.get(s);
  if (!list) {
    blocks.set(s, (list = [
      policeHouse(s),
      ...PARTS.filter((p) => p.kind === 'fence' || p.kind === 'post').map((p) => boxOf(s, p)),
    ]));
  }
  return list;
}

// --- places -------------------------------------------------------------------------------------------

export const nearestPoliceStation = (x: number, z: number): PoliceStation =>
  POLICE_STATIONS.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));

/** Where one stands in a cell, looking at its door. A walker's yaw of 0 looks at -Z */
export const cellPlace = (s: PoliceStation, cell: number): { x: number; z: number; yaw: number } =>
  ({ ...turned(s, cellMiddle(cell), -5.2), yaw: s.rotY + Math.PI });
/** Heads for the way out of the cells already */
export const officerPlace = (s: PoliceStation): { x: number; z: number; rotY: number } => ({ ...turned(s, DESK.x, DESK.z - 0.75), rotY: s.rotY });

/** Middles of the marked places along the fence, noses to the aisle */
export const BAYS: ReadonlyArray<readonly [x: number, z: number]> = [4.9, 1.8, -1.3, -4.4, -7].map((z) => [10.9, z] as const);
/** Places for a car taken in. With a trailer only the aisle is long enough: straight to the gate */
export function impoundPlaces(s: PoliceStation, trailer: boolean): Array<{ x: number; z: number; rotY: number }> {
  if (trailer) return [{ ...turned(s, 3.5, 4.6), rotY: s.rotY }];
  return BAYS.map(([x, z]) => ({ ...turned(s, x, z), rotY: s.rotY - Math.PI / 2 }));
}
/** Where GPS leads: the street end of the gate */
export const policeStationGoal = (s: PoliceStation): { x: number; z: number; name: string } => ({ ...turned(s, 3.5, PLOT.z + 1), name: s.name });
