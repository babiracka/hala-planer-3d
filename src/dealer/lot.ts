import type { SolidBox } from '../fuel/stations';
import type { SceneObject } from '../types';
import { offerOf } from './past';

/**
 * The used-car lot: a real one from OpenStreetMap (Klecińska 151, © OpenStreetMap contributors) under a made-up name.
 * It stands on the nearest ground clear of houses, trees, lamps and car parks, 26 m from the mapped point.
 * Local axes: the street is at +Z. A leaf module.
 */
export const LOT = { id: 'komis', name: 'Komis Igła i Syn', address: 'Klecińska 151', x: -8421, z: 7447, rotY: 0.351 } as const;
const [COS, SIN] = [Math.cos(LOT.rotY), Math.sin(LOT.rotY)];
export const toWorld = (lx: number, lz: number): { x: number; z: number } => ({ x: LOT.x + lx * COS + lz * SIN, z: LOT.z - lx * SIN + lz * COS });
const toLocal = (x: number, z: number): [number, number] => {
  const [dx, dz] = [x - LOT.x, z - LOT.z];
  return [dx * COS - dz * SIN, dx * SIN + dz * COS];
};

/** Cars stand side by side, noses to the street */
export const SLOTS: ReadonlyArray<readonly [x: number, z: number]> = [-10.5, -6.7, -2.9, 0.9, 4.7].map((x) => [x, -2.5]);
/** x, z, width, length */
export const OFFICE = [10, -4.5, 4.6, 4] as const;
export const SIGN = [10.4, 5, 4, 0.3] as const;
/** `ahead`: in front of the car that stands there */
export const slotPlace = (slot: number, ahead = false): { x: number; z: number; rotY: number } => ({ ...toWorld(SLOTS[slot][0], SLOTS[slot][1] + (ahead ? 5.8 : 0)), rotY: LOT.rotY });

/** In front of the cars: where GPS leads, and where one comes back to after a test drive */
export const lotGoal = (): { x: number; z: number; name: string; radius: number } => ({ ...toWorld(3, 5), name: LOT.name, radius: 12 });

/** On the plot, or on the strip between it and the street */
export function isOnLot(x: number, z: number): boolean {
  const [lx, lz] = toLocal(x, z);
  return Math.abs(lx) < 13 && lz > -8 && lz < 11;
}
const REACH = 2;
/** The slot whose car one can touch, -1 = none */
export function slotAt(x: number, z: number): number {
  const [lx, lz] = toLocal(x, z);
  let best = REACH;
  let found = -1;
  SLOTS.forEach(([sx, sz], i) => {
    const d = Math.hypot(Math.max(0, Math.abs(lx - sx) - 0.9), Math.max(0, Math.abs(lz - sz) - 2.3));
    if (d < best) { best = d; found = i; }
  });
  return found;
}

// --- Which cars are out -------------------------------------------------------------------------

/** Offers whose car is in the layout: sold, or on a test drive. So a room agrees on it without a word */
let taken: ReadonlySet<string> = new Set();
export function noteLayout(objects: readonly SceneObject[]): void {
  const next = new Set(objects.map((o) => offerOf(o.id)).filter(Boolean));
  if (next.size === taken.size && [...next].every((id) => taken.has(id))) return;
  taken = next;
  // At once: the car that is driven away stands where the one on show was, and would be thrown out of it
  build();
}
export const isTaken = (offerId: string): boolean => taken.has(offerId);

// --- What is solid ------------------------------------------------------------------------------

const box = ([lx, lz, width, length]: readonly [number, number, number, number]): SolidBox => ({ ...toWorld(lx, lz), rotY: LOT.rotY, width, length });
const FIXED: readonly SolidBox[] = [box(OFFICE), box(SIGN)];
let solids: readonly SolidBox[] = FIXED;
interface ShownCar { id: string; width: number; length: number }
let shown: ReadonlyArray<ShownCar | null> = [];
function build(): void {
  solids = [...FIXED, ...shown.flatMap((s, i) => (s && !isTaken(s.id) ? [box([SLOTS[i][0], SLOTS[i][1], s.width, s.length])] : []))];
}
/** The cars as they are drawn: offer, width and length by slot, null = nothing there */
export function setLotCars(cars: ReadonlyArray<ShownCar | null>): void {
  shown = cars;
  build();
}
const NONE: readonly SolidBox[] = [];
export const lotSolids = (x: number, z: number): readonly SolidBox[] => (Math.abs(x - LOT.x) < 24 && Math.abs(z - LOT.z) < 24 ? solids : NONE);
