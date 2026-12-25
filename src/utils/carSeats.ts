import { packTable } from '../data/packCar';
import type { ObjectKind } from '../types';

/**
 * Where people sit in each car. Seat 0 is the driver's, 1 the one next to them, 2+ the rear bench.
 * Car space as in cockpitSpecs.ts: +X = driver side, +Z = front, Y = 0 on the ground.
 */

type Vec3 = [number, number, number];

export interface SeatSpec {
  /** Hip joints' centre (m). It sinks a little into the cushion, which hides the gap between the two */
  hip: Vec3;
  /** Size of the figure: the roof decides */
  scale: number;
  /** Backwards lean of the torso (rad) */
  recline: number;
  /** Steering wheel centre as modelled in the GLB, when it is not where the cockpit view has its own */
  wheel?: Vec3;
  /** The model has no seats: bring one along */
  seat?: boolean;
}

interface CarSeats {
  driver: SeatSpec;
  /** No place for a passenger */
  single?: boolean;
  /** Rear bench; `x`: one entry per place, the ones by the doors first */
  rear?: { x: number[]; y: number; z: number; scale: number; recline: number };
}

const MX5: CarSeats = { driver: { hip: [0.34, 0.43, -0.26], scale: 0.73, recline: 0.12 } };
// Sitting on the floor with the legs stretched out
const KART: CarSeats = { single: true, driver: { hip: [0, 0.17, -0.4], scale: 0.84, recline: 0.3, wheel: [0, 0.52, 0.12] } };
/** Measured on each GLB: cushion, backrest, roof above the head, wheel */
const CARS: Partial<Record<ObjectKind, CarSeats>> = {
  mazda_mx5_na: MX5,
  mazda_mx5_na_stock: { driver: { hip: [0.35, 0.387, -0.43], scale: 0.8, recline: 0.12, wheel: [0.35, 0.747, 0.12] } },
  mazda_mx5_nb: MX5,
  bmw_e46_compact: {
    driver: { hip: [0.36, 0.5, -0.17], scale: 0.82, recline: 0.08, wheel: [0.36, 0.81, 0.33] },
    rear: { x: [-0.37, 0.37, 0], y: 0.59, z: -0.93, scale: 0.69, recline: 0.1 },
  },
  bmw_e46_coupe: {
    driver: { hip: [0.38, 0.47, -0.18], scale: 0.81, recline: 0.08, wheel: [0.38, 0.785, 0.35] },
    rear: { x: [-0.37, 0.37, 0], y: 0.57, z: -0.96, scale: 0.67, recline: 0.1 },
  },
  subaru_forester_mk2: {
    driver: { hip: [0.36, 0.73, 0.07], scale: 0.71, recline: 0.12 },
    rear: { x: [-0.38, 0.38, 0], y: 0.79, z: -0.77, scale: 0.67, recline: 0.12 },
  },
  nissan_cube: {
    driver: { hip: [0.36, 0.56, 0.05], scale: 0.86, recline: 0.14 },
    rear: { x: [-0.38, 0.38, 0], y: 0.74, z: -0.81, scale: 0.75, recline: 0.12 },
  },
  bmw_f11_laweta: {
    driver: { hip: [0.38, 0.51, -0.08], scale: 0.86, recline: 0.14, seat: true },
    rear: { x: [-0.42, 0.42, 0], y: 0.54, z: -0.9, scale: 0.8, recline: 0.14 },
  },
  gokart_rental: KART,
  gokart_racing: KART,
  trabant: {
    driver: { hip: [0.32, 0.48, -0.14], scale: 0.77, recline: 0.12, seat: true },
    rear: { x: [-0.3, 0.3], y: 0.48, z: -0.88, scale: 0.73, recline: 0.12 },
  },
  mini_cooper_2000: {
    driver: { hip: [0.35, 0.43, -0.11], scale: 0.85, recline: 0.1, wheel: [0.35, 0.82, 0.35] },
    rear: { x: [-0.32, 0.32], y: 0.47, z: -1.03, scale: 0.76, recline: 0.1 },
  },
  range_rover_p38: {
    driver: { hip: [0.4, 0.89, -0.1], scale: 0.74, recline: 0.1 },
    rear: { x: [-0.42, 0.42, 0], y: 0.95, z: -0.96, scale: 0.7, recline: 0.12 },
  },
  mazda_rx7_fc: { driver: { hip: [0.37, 0.43, -0.2], scale: 0.74, recline: 0.2, wheel: [0.37, 0.755, 0.27] } },
  nissan_300zx: { driver: { hip: [0.385, 0.42, -0.19], scale: 0.73, recline: 0.2, wheel: [0.385, 0.745, 0.29] } },
  mazda_929_hb: {
    driver: { hip: [0.37, 0.5, -0.13], scale: 0.79, recline: 0.14, wheel: [0.37, 0.8, 0.36] },
    rear: { x: [-0.32, 0.32], y: 0.51, z: -0.88, scale: 0.68, recline: 0.12 },
  },
  lexus_is200: {
    driver: { hip: [-0.352, 0.447, -0.139], scale: 0.79, recline: 0.12, wheel: [-0.352, 0.807, 0.411] },
    rear: { x: [-0.36, 0.36, 0], y: 0.47, z: -0.92, scale: 0.68, recline: 0.12 },
  },
  // Two seats, the engine is right behind them
  honda_nsx: { driver: { hip: [0.337, 0.36, -0.12], scale: 0.72, recline: 0.24, wheel: [0.337, 0.699, 0.396] } },
  // Behind their own steering wheel, or like in the E46, whose cockpit the ones without a cabin borrow
  ...packTable(({ cockpit: [x, y, z], wheel: w }): CarSeats => ({
    driver: w ? { hip: [w[0], w[1] - 0.36, w[2] - 0.55], scale: 0.78, recline: 0.12, wheel: [w[0], w[1], w[2]] } : { hip: [0.36 + x, 0.47 + y, -0.2 + z], scale: 0.78, recline: 0.12, wheel: [0.36 + x, 0.805 + y, 0.3 + z] },
  })),
};

const cache = new Map<ObjectKind, SeatSpec[]>();

/** All seats of a car, the driver's first. The same objects every time */
export function getCarSeats(kind: ObjectKind): readonly SeatSpec[] {
  let seats = cache.get(kind);
  if (!seats) {
    const { driver, rear, single } = CARS[kind] ?? CARS.bmw_e46_compact!;
    const { hip, scale, recline, seat } = driver;
    seats = [driver, { hip: [-hip[0], hip[1], hip[2]], scale, recline, seat }];
    if (single) seats.length = 1;
    for (const x of rear?.x ?? []) {
      seats.push({ hip: [x, rear!.y, rear!.z], scale: rear!.scale, recline: rear!.recline, seat });
    }
    cache.set(kind, seats);
  }
  return seats;
}

export function passengerSeatCount(kind: ObjectKind): number {
  return getCarSeats(kind).length - 1;
}

/** A passenger's place in the room's roster: `seat` 1 = next to the driver */
export interface Ride {
  carId: string;
  seat: number;
}

/** Untrusted -> clean, or null */
export function sanitizeRide(raw: unknown): Ride | null {
  if (!raw || typeof raw !== 'object') return null;
  const { carId, seat } = raw as Record<string, unknown>;
  if (typeof carId !== 'string' || !carId || carId.length > 128) return null;
  if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 1 || seat > 7) return null;
  return { carId, seat };
}

/** Lowest free passenger seat (1..count), or null when the car is full */
export function firstFreeSeat(count: number, rides: Iterable<Ride | null | undefined>, carId: string): number | null {
  const taken = new Set<number>();
  for (const r of rides) if (r?.carId === carId) taken.add(r.seat);
  for (let s = 1; s <= count; s++) if (!taken.has(s)) return s;
  return null;
}
