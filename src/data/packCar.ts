import type { CarDriftSpec } from '../utils/driftPhysics';
import type { LampBox } from '../utils/carLights';
import { PACK_CARS, PACK_CAR_KINDS, type PackCarKind } from './packCars';

/** Sound and character of the engine, see PACK_ENGINES in utils/engineModel.ts */
export type PackEngine = 'i3t' | 'i4' | 'i4t' | 'i4d' | 'i6t' | 'v6' | 'v6t' | 'v6d' | 'v8' | 'v8t' | 'v8d' | 'v10' | 'b6t' | 'ev';

/** One car of the TrafficTool pack: what the game's per-car tables need to know (scripts/assetto/pack-cars.mjs) */
export interface PackCar {
  name: string;
  short: string;
  width: number;
  length: number;
  height: number;
  color: string;
  hp: number;
  gears: number;
  engine: PackEngine;
  /** Rev limiter */
  rpm: number;
  tyre: { widthMm: number; profile: number; rimIn: number };
  turnRadius: number;
  drift: CarDriftSpec;
  lights: { head?: LampBox[]; tail: LampBox[]; stop?: LampBox[]; reverse?: LampBox[] };
  /** Middle of the cabin's own steering wheel and its lean (rad), or null when the model has no cabin */
  wheel: [number, number, number, number] | null;
  /** For those without a cabin: how far the E46 cockpit moves to fit: out to the side, up, forward (m) */
  cockpit: [number, number, number];
  /** Box round the left door mirror of the model */
  mirror: LampBox | null;
  /** Painted in a livery: the body keeps its texture, only the rest takes the chosen colour */
  livery: boolean;
}

/** The pack's share of a per-car table */
export function packTable<T>(value: (car: PackCar, kind: PackCarKind) => T): Record<PackCarKind, T> {
  return Object.fromEntries(PACK_CAR_KINDS.map((k) => [k, value(PACK_CARS[k], k)])) as Record<PackCarKind, T>;
}
