import type { Ring } from '../city/tileFormat';
import type { SolidBox } from '../fuel/stations';

/**
 * Vehicle registration offices ("urząd komunikacji"), each in the very building it has in reality and behind its real
 * main door (entrance nodes of OpenStreetMap, © OpenStreetMap contributors). The hall is carved out of the ground floor
 * the way an archway is (`officePassages`); what stands in it is here, how it looks is in OfficeHalls.tsx.
 * No three.js or React: the tile worker reads this too.
 * Local axes: 0 is the wall of the building with the door in its middle, +Z looks at the street, the hall is at -Z.
 */
export interface Office {
  id: string; name: string; address: string; x: number; z: number; rotY: number;
  /** Floor, above the yard of the hall (m): the highest ground under it */
  y: number;
}
export const OFFICES: readonly Office[] = [
  { id: 'zapolskiej', name: 'Urząd Miejski Wrocławia', address: 'Gabrieli Zapolskiej 4', x: -7773.6, z: 3405.87, rotY: -0.469, y: -10.5 },
  { id: 'kosciuszki', name: 'Starostwo Powiatowe', address: 'Tadeusza Kościuszki 131', x: -7659.27, z: 1967.2, rotY: -1.7583, y: -11.02 },
];

/** Half of the hall's width, its glass front, the back wall, the ceiling */
export const ROOM = { half: 5.5, front: -0.5, back: -9, height: 3.2 } as const;
/** From the door down to the pavement (m) */
export const RAMP = 2.4;
/** Half of the front door */
export const DOOR = 1;
/** The counter with its windows: its middle along Z, and how deep it is */
export const COUNTER = { z: -6.7, depth: 0.7 } as const;
/** Middles of the windows along X, number 1 first as seen from the door */
export const WINDOWS = [-4.1, -1.4, 1.4, 4.1] as const;
/** Individual plates are bought at this one */
export const PLATE_WINDOW = 2;
export const RECEPTION = { x: -3.3, z: -2.9, w: 2.4, l: 0.7 } as const;
/** Rows of chairs: middle and length */
export const CHAIRS: ReadonlyArray<readonly [x: number, z: number, w: number]> = [[2.9, -2.6, 2.8], [2.9, -4.1, 2.8]];

interface Part { x: number; z: number; w: number; l: number }
const FRONT: readonly Part[] = [-1, 1].map((s) => ({ x: (s * (ROOM.half + DOOR)) / 2, z: ROOM.front, w: ROOM.half - DOOR, l: 0.16 }));
const PARTS: readonly Part[] = [
  ...FRONT,
  { x: 0, z: COUNTER.z, w: ROOM.half * 2, l: COUNTER.depth },
  { ...RECEPTION },
  // So that nobody walks in behind the receptionist
  { x: RECEPTION.x - RECEPTION.w / 2 - 0.5, z: RECEPTION.z, w: 1, l: 0.5 },
  ...CHAIRS.map(([x, z, w]) => ({ x, z, w, l: 0.5 })),
  { x: 5.1, z: -1.1, w: 0.5, l: 0.5 }, // a plant
  { x: -1.5, z: -1.2, w: 0.4, l: 0.4 }, // ticket machine
];

export function toWorld(o: Office, lx: number, lz: number): { x: number; z: number } {
  const [c, n] = [Math.cos(o.rotY), Math.sin(o.rotY)];
  return { x: o.x + lx * c + lz * n, z: o.z - lx * n + lz * c };
}
const localX = (o: Office, x: number, z: number): number => (x - o.x) * Math.cos(o.rotY) - (z - o.z) * Math.sin(o.rotY);
const localZ = (o: Office, x: number, z: number): number => (x - o.x) * Math.sin(o.rotY) + (z - o.z) * Math.cos(o.rotY);

const REACH = 16;
/** Asked for every height in the city, so cheap */
export function officeNear(x: number, z: number): Office | null {
  for (let i = 0; i < OFFICES.length; i++) if (Math.abs(x - OFFICES[i].x) < REACH && Math.abs(z - OFFICES[i].z) < REACH) return OFFICES[i];
  return null;
}

/** Ways through the walls of a tile, to be added to those of the map: `ox`, `oz` is its middle */
export function officePassages(ox: number, oz: number, half: number): Array<{ half: number; pts: Ring }> {
  return OFFICES.filter((o) => Math.abs(o.x - ox) < half && Math.abs(o.z - oz) < half).map((o) => {
    const [a, b] = [toWorld(o, 0, 0.8), toWorld(o, 0, ROOM.back - 0.1)];
    return { half: ROOM.half + 0.1, pts: [a.x - ox, a.z - oz, b.x - ox, b.z - oz] };
  });
}

const isOnFloor = (o: Office, x: number, z: number): boolean => {
  const [lx, lz] = [Math.abs(localX(o, x, z)), localZ(o, x, z)];
  return lz <= RAMP && lz >= ROOM.back - 0.2 && lx <= (lz > 0 ? DOOR + 0.6 : ROOM.half + 0.2);
};
/** No grass grows there */
export const isInOffice = (x: number, z: number): boolean => { const o = officeNear(x, z); return o !== null && isOnFloor(o, x, z); };

/** The level floor of a hall and the ramp before its door; elsewhere `ground` itself */
export function officeHeight(x: number, z: number, ground: number): number {
  const o = officeNear(x, z);
  if (!o || !isOnFloor(o, x, z)) return ground;
  const lz = localZ(o, x, z);
  return lz <= 0 ? o.y : Math.max(ground, o.y + ((ground - o.y) * lz) / RAMP);
}

const boxOf = (o: Office, p: Part): SolidBox => ({ ...toWorld(o, p.x, p.z), rotY: o.rotY, width: p.w, length: p.l });
const NONE: readonly SolidBox[] = [];
const walls = new Map(OFFICES.map((o) => [o, PARTS.map((p) => boxOf(o, p))]));
/** For somebody on foot; the outer walls are those of the tile */
export const officeWalls = (x: number, z: number): readonly SolidBox[] => { const o = officeNear(x, z); return o ? walls.get(o)! : NONE; };

/** The whole hall */
export const officeHall = (o: Office): SolidBox =>
  boxOf(o, { x: 0, z: (ROOM.front + ROOM.back) / 2, w: ROOM.half * 2 + 0.2, l: ROOM.front - ROOM.back + 0.2 });
const blocks = new Map(OFFICES.map((o) => [o, [officeHall(o)]]));
/** For a car: no drive-through */
export const officeBlocks = (x: number, z: number): readonly SolidBox[] => { const o = officeNear(x, z); return o ? blocks.get(o)! : NONE; };

export type Desk = 'reception' | 'plates' | 'other' | 'closed';
/** The desk somebody on foot stands at */
export function deskAt(x: number, z: number): { office: Office; desk: Desk } | null {
  const office = officeNear(x, z);
  if (!office) return null;
  const [lx, lz] = [localX(office, x, z), localZ(office, x, z)];
  if (lz > ROOM.front || lz < COUNTER.z || Math.abs(lx) > ROOM.half) return null;
  if (lz < COUNTER.z + 1.7) {
    const at = WINDOWS.findIndex((w) => Math.abs(w - lx) < 1.3);
    return at < 0 ? null : { office, desk: at === PLATE_WINDOW ? 'plates' : at === WINDOWS.length - 1 ? 'closed' : 'other' };
  }
  return Math.hypot(Math.max(0, Math.abs(lx - RECEPTION.x) - RECEPTION.w / 2), lz - RECEPTION.z) < 1.6 ? { office, desk: 'reception' } : null;
}

export const nearestOffice = (x: number, z: number): Office =>
  OFFICES.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
export const officeGoal = (o: Office) => ({ ...toWorld(o, 0, 3.5), name: `Urząd komunikacji, ${o.address}`, radius: 12 });
