import type { ObjectKind } from '../types';
import type { CarTuning, NumericRange, TireSize } from './carTuning';
import { bodyLowMm, flareEdgeMm } from './bodyClearance';
import { RIM_COLORS, RIM_DESIGNS, RimDesign } from './rimDesigns';

/**
 * Rim width (J), offset (ET) and lip depth of each axle, and where that puts the wheel against the
 * fender. The one place these are turned into millimetres: the model (carTuningPose), the physics
 * (carTuning) and the workshop panel all read them from here. Pure numbers, no three.js; carTuning
 * imports this file, so only types may come from there.
 */
export interface WheelFields {
  /** Rim width against the factory rim (inches) */
  rimWidthFrontIn: number;
  rimWidthRearIn: number;
  /** Offset against the factory rim (mm). Negative = wheel further out */
  etFrontMm: number;
  etRearMm: number;
  /** How much deeper the centre sits than on the factory rim (mm) */
  lipFrontMm: number;
  lipRearMm: number;
  /** Rim pattern: position in RIM_DESIGNS + 1 (0 = factory rims) */
  rimDesign: number;
  /** Position in RIM_COLORS (only for the patterns above) */
  rimColor: number;
}

export const DEFAULT_WHEEL_FIELDS: Readonly<WheelFields> = {
  rimWidthFrontIn: 0,
  rimWidthRearIn: 0,
  etFrontMm: 0,
  etRearMm: 0,
  lipFrontMm: 0,
  lipRearMm: 0,
  rimDesign: 0,
  rimColor: 0,
};

const RIM_WIDTH: NumericRange = { min: -2, max: 6, step: 0.5 };
const ET: NumericRange = { min: -75, max: 30, step: 5 };
const LIP: NumericRange = { min: 0, max: 120, step: 5 };

export const WHEEL_LIMITS: Record<keyof WheelFields, NumericRange> = {
  rimWidthFrontIn: RIM_WIDTH,
  rimWidthRearIn: RIM_WIDTH,
  etFrontMm: ET,
  etRearMm: ET,
  lipFrontMm: LIP,
  lipRearMm: LIP,
  rimDesign: { min: 0, max: RIM_DESIGNS.length, step: 1 },
  rimColor: { min: 0, max: RIM_COLORS.length - 1, step: 1 },
};

/** Factory rims: width (J) and offset (mm). Only the labels depend on them */
const STOCK_RIMS: Partial<Record<ObjectKind, { widthIn: number; etMm: number }>> = {
  mazda_mx5_nb: { widthIn: 6, etMm: 40 },
  mazda_mx5_na: { widthIn: 6, etMm: 40 },
  mazda_mx5_na_stock: { widthIn: 6, etMm: 45 },
  bmw_e46_coupe: { widthIn: 7, etMm: 47 },
  bmw_e46_compact: { widthIn: 7, etMm: 47 },
  subaru_forester_mk2: { widthIn: 6.5, etMm: 48 },
  nissan_cube: { widthIn: 5.5, etMm: 45 },
  bmw_f11_laweta: { widthIn: 8, etMm: 30 },
  gokart_rental: { widthIn: 5, etMm: 0 },
  gokart_racing: { widthIn: 5, etMm: 0 },
  trabant: { widthIn: 4, etMm: 30 },
  honda_civic_67: { widthIn: 4, etMm: 35 },
  mini_cooper_2000: { widthIn: 5.5, etMm: 45 },
  range_rover_p38: { widthIn: 7, etMm: 57 },
  mazda_rx7_fc: { widthIn: 7, etMm: 40 },
  nissan_300zx: { widthIn: 7.5, etMm: 45 },
  mazda_929_hb: { widthIn: 5.5, etMm: 35 },
  lexus_is200: { widthIn: 8.5, etMm: 38 },
  honda_nsx: { widthIn: 8, etMm: 55 },
};
const MAX_RIM_IN = 12;

export function getStockRim(kind: ObjectKind): { widthIn: number; etMm: number } {
  return STOCK_RIMS[kind] ?? { widthIn: 6.5, etMm: 40 };
}

const INCH_MM = 25.4;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function fittedDesign(t: WheelFields): RimDesign | null {
  return RIM_DESIGNS[t.rimDesign - 1] ?? null;
}

/** Change of the rim width (inches), kept in a sensible range after a change of the car's kind too */
function widthDelta(kind: ObjectKind, t: WheelFields, front: boolean): number {
  const stock = getStockRim(kind).widthIn;
  return Math.min(front ? t.rimWidthFrontIn : t.rimWidthRearIn, MAX_RIM_IN - stock);
}

/** What the rim gains on each side of the wheel's middle (mm) */
export function rimHalfGainMm(kind: ObjectKind, t: WheelFields, front: boolean): number {
  return (widthDelta(kind, t, front) * INCH_MM) / 2;
}

/** How far the wheel moves out of the arch (mm): spacers and a lower ET do the same thing */
export function wheelTrackMm(t: CarTuning, front: boolean): number {
  return front ? t.spacerFrontMm - t.etFrontMm : t.spacerRearMm - t.etRearMm;
}

/** Real rim width (J). The factory rim follows the tyre halfway, as it did before it had its own setting */
export function rimWidthIn(kind: ObjectKind, stock: TireSize, tire: TireSize, t: CarTuning, front: boolean): number {
  const fitted = (getStockRim(kind).widthIn + (tire.widthMm - stock.widthMm) / 2 / INCH_MM) * (t.tireStretch ? 1.1 : 1);
  return fitted + widthDelta(kind, t, front);
}

/** 0 = straight sidewalls, 1 = full stretch. Comes from the toggle or from a rim too wide for the tyre */
export function tireStretchAmount(kind: ObjectKind, stock: TireSize, tire: TireSize, t: CarTuning, front: boolean): number {
  if (t.tireStretch) return 1;
  const delta = widthDelta(kind, t, front);
  if (delta <= 0) return 0;
  const over = rimWidthIn(kind, stock, tire, t, front) * INCH_MM - (tire.widthMm - 25);
  return clamp(over / 40, 0, 1) * Math.min(delta, 1);
}

/** Free space between the centre and the brake on the factory rim, and on the patterns (mm) */
const LIP_ROOM = { factory: 20, design: 30 };

/** How much deeper the lip can get: a wider rim and a lower ET make room, the brake takes it */
function maxLipMm(kind: ObjectKind, t: WheelFields, front: boolean): number {
  const design = fittedDesign(t);
  const room =
    (design ? LIP_ROOM.design : LIP_ROOM.factory) + rimHalfGainMm(kind, t, front) - (front ? t.etFrontMm : t.etRearMm);
  return Math.floor(clamp(room, 0, design ? design.lipExtraMm : LIP.max) / LIP.step) * LIP.step;
}

/** Lip depth that really fits (mm over the factory rim or over the pattern's usual lip) */
export function lipExtraMm(kind: ObjectKind, t: WheelFields, front: boolean): number {
  return Math.min(front ? t.lipFrontMm : t.lipRearMm, maxLipMm(kind, t, front));
}

/** Slider ranges for this car. Saves and links keep WHEEL_LIMITS, so nothing stored gets lost */
export function getWheelRanges(kind: ObjectKind, t: WheelFields): Record<keyof WheelFields, NumericRange> {
  const width = { ...RIM_WIDTH, max: Math.min(RIM_WIDTH.max, MAX_RIM_IN - getStockRim(kind).widthIn) };
  return {
    ...WHEEL_LIMITS,
    rimWidthFrontIn: width,
    rimWidthRearIn: width,
    lipFrontMm: { ...LIP, max: maxLipMm(kind, t, true) },
    lipRearMm: { ...LIP, max: maxLipMm(kind, t, false) },
  };
}

/**
 * Factory wheel in its arch, measured on the models (mm): how far the tyre's side stands inside the
 * fender edge above it, and the gap from the top of the tyre up to that edge. Cars without an entry
 * get no readout.
 */
const ARCHES: Partial<Record<ObjectKind, { front: [number, number]; rear: [number, number] }>> = {
  mazda_mx5_nb: { front: [50, 60], rear: [32, 95] },
  mazda_mx5_na: { front: [14, 26], rear: [13, 26] },
  mazda_mx5_na_stock: { front: [28, 52], rear: [21, 67] },
  bmw_e46_coupe: { front: [-27, 31], rear: [-8, 11] },
  bmw_e46_compact: { front: [-26, 33], rear: [-7, 8] },
  subaru_forester_mk2: { front: [-2, 74], rear: [-2, 89] },
  nissan_cube: { front: [1, 47], rear: [11, 57] },
  bmw_f11_laweta: { front: [11, 62], rear: [17, 42] },
  trabant: { front: [62, 31], rear: [62, -14] },
  mini_cooper_2000: { front: [4, 13], rear: [10, -17] },
  mazda_rx7_fc: { front: [4, 36], rear: [19, 36] },
  nissan_300zx: { front: [0, 37], rear: [19, 37] },
  mazda_929_hb: { front: [19, 45], rear: [28, 45] },
  lexus_is200: { front: [-9, 0], rear: [-4, 0] },
  honda_nsx: { front: [15, 30], rear: [13, 48] },
};

/** Lowest point of a slammed car above the road (mm) */
const GROUND_MM = 15;
/** Every car could always go this low (mm), so no save may end up higher */
const ALWAYS_MM = -80;

const outerMm = (s: TireSize) => s.rimIn * INCH_MM + (2 * s.widthMm * s.profile) / 100;

/**
 * Ride height that fits under this car (mm): the stored one, stopped just before the body, its kit parts
 * included, reaches the road. `wheelRiseMm` = how much the fitted wheels lift the car.
 */
export function rideFloorMm(kind: ObjectKind, stock: TireSize, tire: TireSize, t: CarTuning, min: number): number {
  const low = bodyLowMm(kind, t);
  if (low === null) return ALWAYS_MM;
  const rise = (outerMm(tire) - outerMm(stock)) / 2;
  return clamp(Math.ceil((GROUND_MM - low - rise) / 5) * 5, min, ALWAYS_MM);
}

/** Spacer of an axle that puts the wheel level with the fender, or with the flare over it (mm) */
export function flushSpacerMm(
  kind: ObjectKind,
  stock: TireSize,
  tire: TireSize,
  t: CarTuning,
  front: boolean,
  range: NumericRange
): number | null {
  const poke = pokeMm(kind, stock, tire, t, front);
  if (poke === null) return null;
  const spacer = (front ? t.spacerFrontMm : t.spacerRearMm) - poke;
  return clamp(Math.round(spacer / range.step) * range.step, range.min, range.max);
}

/** Half width of the wheel (tyre or rim lip, whichever is wider) */
function halfMm(tireWidthMm: number, rimIn: number): number {
  return Math.max(tireWidthMm / 2, (rimIn * INCH_MM) / 2 + 9);
}

/** Top of the wheel against the fender edge (mm), positive = sticks out; null for cars without measurements */
export function pokeMm(kind: ObjectKind, stock: TireSize, tire: TireSize, t: CarTuning, front: boolean): number | null {
  const arch = ARCHES[kind]?.[front ? 'front' : 'rear'];
  if (!arch) return null;
  const half = halfMm(tire.widthMm, rimWidthIn(kind, stock, tire, t, front));
  const stockHalf = halfMm(stock.widthMm, getStockRim(kind).widthIn);
  const camber = ((front ? t.camberFrontDeg : t.camberRearDeg) * Math.PI) / 180;
  const edge = flareEdgeMm(kind, t, front) ?? arch[0];
  return wheelTrackMm(t, front) + half - stockHalf + (Math.sin(camber) * outerMm(tire)) / 2 - edge;
}

export interface WheelFit {
  /** Top of the wheel against the fender edge (mm), positive = sticks out */
  pokeMm: number;
  warning: string | null;
}

/** Where the wheel stands in its arch, and whether it touches when the body sinks or the wheels turn */
export function wheelFit(
  kind: ObjectKind,
  stock: TireSize,
  tire: TireSize,
  t: CarTuning,
  front: boolean,
  suspTravel: number
): WheelFit | null {
  const arch = ARCHES[kind]?.[front ? 'front' : 'rear'];
  const poke = pokeMm(kind, stock, tire, t, front);
  if (!arch || poke === null) return null;
  const half = halfMm(tire.widthMm, rimWidthIn(kind, stock, tire, t, front));
  const stockHalf = halfMm(stock.widthMm, getStockRim(kind).widthIn);
  const out = wheelTrackMm(t, front) + half - stockHalf;
  const gap = arch[1] + t.rideHeightMm - (outerMm(tire) - outerMm(stock)) / 2;
  const inward = half - stockHalf - wheelTrackMm(t, front);
  let warning: string | null = null;
  // The factory car clears its arches, whatever the model measures
  if (out > 0 && poke > -8 && gap < suspTravel * 1000) warning = 'Ociera o błotnik przy ugięciu';
  else if (front && out > 25 && poke > 0) warning = 'Ociera o nadkole przy skręcie';
  else if (gap < 10 && gap < arch[1]) warning = t.rideHeightMm < ALWAYS_MM ? 'Rant schowany w nadkolu' : 'Koło dotyka nadkola';
  else if (inward > 35) warning = front ? 'Przy skręcie ociera od środka' : 'Ociera od środka';
  return { pokeMm: Math.round(poke), warning };
}
