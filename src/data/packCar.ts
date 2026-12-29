import type { PackDial } from './packDials';
import type { CarDriftSpec } from '../utils/driftPhysics';
import type { LampBox } from '../utils/carLights';
import type { GlbCarConfig } from '../components/objects/GlbCarModel';
import type { ExhaustTip } from '../utils/exhaustTips';
import { MOD_CARS, MOD_CAR_KINDS, type ModCarKind } from './modCars';
import { PACK_CARS, PACK_CAR_KINDS, type PackCarKind } from './packCars';
import { STREET_CARS, STREET_CAR_KINDS, type StreetCarKind } from './streetCars';

/** Sound and character of the engine, see PACK_ENGINES in utils/engineModel.ts */
export type PackEngine = 'i2' | 'i3t' | 'i4' | 'i4t' | 'i4d' | 'b4t' | 'i6' | 'i6t' | 'v6' | 'v6t' | 'v6d' | 'v8' | 'v8t' | 'v8d' | 'v10' | 'v12' | 'b6' | 'b6t' | 'r2' | 'r2t' | 'ev';

/** One converted car: what the game's per-car tables need to know (scripts/assetto/pack-cars.mjs and mod-cars.mjs, streetCars.ts) */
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
  lights: { head?: LampBox[]; headParts?: readonly [string, string]; tail: LampBox[]; stop?: LampBox[]; reverse?: LampBox[] };
  /** Middle of the cabin's own steering wheel and its lean (rad), or null when the model has no cabin */
  wheel: [number, number, number, number] | null;
  /** For those without a cabin: how far the E46 cockpit moves to fit: out to the side, up, forward (m) */
  cockpit: [number, number, number];
  /** Box round the left door mirror of the model */
  mirror: LampBox | null;
  /** Its painted instruments, which the live dials cover */
  dials?: { speed?: PackDial; rpm?: PackDial };
  /** Painted in a livery: the body keeps its texture, only the rest takes the chosen colour */
  livery: boolean;
  /** The rear lamps are only drawn on the texture of the body */
  lampsOnBody?: boolean;
  /** Pop-up headlights */
  popup?: GlbCarConfig['popup'];
  exhaust?: ExhaustTip[];
}

export type ConvertedCarKind = PackCarKind | ModCarKind | StreetCarKind;
const CONVERTED_CARS: Readonly<Record<ConvertedCarKind, PackCar>> = { ...PACK_CARS, ...MOD_CARS, ...STREET_CARS };
const CONVERTED_KINDS: readonly ConvertedCarKind[] = [...PACK_CAR_KINDS, ...MOD_CAR_KINDS, ...STREET_CAR_KINDS];

/** Converted cars the test holds for */
export function packKinds(test: (car: PackCar) => boolean): ConvertedCarKind[] {
  return CONVERTED_KINDS.filter((k) => test(CONVERTED_CARS[k]));
}

/** The converted cars' share of a per-car table */
export function packTable<T>(value: (car: PackCar, kind: ConvertedCarKind) => T): Record<ConvertedCarKind, T> {
  return Object.fromEntries(CONVERTED_KINDS.map((k) => [k, value(CONVERTED_CARS[k], k)])) as Record<ConvertedCarKind, T>;
}
