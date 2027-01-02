import { packTable } from '../data/packCar';
import { CATALOG } from '../types';
import type { ObjectKind } from '../types';
import type { CarDriftSpec } from './driftPhysics';
import { bodyKitAero, fittedVariant, bodyKitExtraHeight, BodyKitFields, bodyKitPrice, DEFAULT_BODY_KIT, KIT_FINISHES, KIT_PARTS, kitFinishKey } from './bodyKit';
import { carStylePrice, CarStyleFields, cleanBannerText, DEFAULT_STYLE, OWN_TEXT, STYLE_KEYS, STYLE_OPTIONS, StyleChoiceKey } from './carStyle';
import { bodyLowMm } from './bodyClearance';
import { fittedEngine, swapPowerRatio } from './engineSwaps';
import { BLOW_OFF_PRICE, fittedIntake, INTAKE, INTAKE_OPTIONS, takesBlowOff } from './intakes';
import { diffLock } from './tireModel';
import type { DifferentialKind } from './tireModel';
import {
  brakeSetup, damping, DEFAULT_SETUP, fittedBoost, GEARBOX_OPTIONS, migrateSetup, pressureDrag, pressureGrip, pressureStiffness,
  SETUP_KEYS, SETUP_LIMITS, SetupFields,
} from './carSetup';
import { PAINT_FINISHES, sanitizePaintFinish } from './paintFinish';
import type { PaintFinish } from './paintFinish';
import { RIM_COLORS } from './rimDesigns';
import { DEFAULT_WHEEL_FIELDS, fittedDesign, rideFloorMm, tireStretchAmount, WHEEL_LIMITS, WheelFields, wheelTrackMm } from './wheelFitment';

/**
 * Warsztat modyfikacji aut. Wszystkie wartości to ODCHYŁKI od stanu fabrycznego, dzięki czemu
 * tuning pozostaje poprawny także po zmianie rodzaju auta przy tym samym id (inne fabryczne opony).
 * Brak pola `tuning` w obiekcie = auto fabryczne.
 */
export interface CarTuning extends BodyKitFields, WheelFields, CarStyleFields, SetupFields {
  /** Zmiana prześwitu (mm). Ujemna = obniżenie */
  rideHeightMm: number;
  /** Pochylenie kół (stopnie). Ujemne = góra koła do środka auta */
  camberFrontDeg: number;
  camberRearDeg: number;
  /** Zbieżność (stopnie). Dodatnia = toe-in (przód koła do środka), ujemna = toe-out */
  toeFrontDeg: number;
  toeRearDeg: number;
  /** Dystanse (mm na stronę) */
  spacerFrontMm: number;
  spacerRearMm: number;
  /** Opony: zmiana szerokości (mm), profilu (punkty %), średnicy felgi (cale) */
  tireWidthDeltaMm: number;
  tireProfileDelta: number;
  rimDeltaIn: number;
  /** Naciąg: opona węższa od felgi */
  tireStretch: boolean;
  /** Silnik */
  engineStage: 0 | 1 | 2 | 3;
  /** Kept for older versions of the game: true exactly when `intake` is the turbo */
  turbo: boolean;
  exhaust: 0 | 1 | 2;
  /** Inny silnik: pozycja na liście w engineSwaps.ts (0 = fabryczny) */
  engineSwap: number;
  /** Dyferencjał osi napędzanej (AWD: tylnej): 0 otwarty (fabryka), 1 szpera, 2 spaw */
  differential: DifferentialKind;
  /** Mieszanka opon: 0 seryjna, 1 sport, 2 drift, 3 rajdowa, 4 A/T */
  tireCompound: 0 | 1 | 2 | 3 | 4;
  /** Rodzaj lakieru z lakierni (paintFinish.ts), 0 = akrylowy */
  paintFinish: PaintFinish;
  /** Twardość sprężyn z przodu (% względem fabryki), tył: `springRateRear` */
  springRate: number;
  /** Kept for older versions of the game: half the difference between `arbFront` and `arbRear` */
  rollBalance: number;
  /** Dolot: pozycja na liście w intakes.ts (0 = fabryczny) */
  intake: number;
  /** Blow off (działa tylko przy turbo) */
  blowOff: boolean;
}

export const DEFAULT_TUNING: Readonly<CarTuning> = Object.freeze({
  rideHeightMm: 0,
  camberFrontDeg: 0,
  camberRearDeg: 0,
  toeFrontDeg: 0,
  toeRearDeg: 0,
  spacerFrontMm: 0,
  spacerRearMm: 0,
  tireWidthDeltaMm: 0,
  tireProfileDelta: 0,
  rimDeltaIn: 0,
  tireStretch: false,
  engineStage: 0,
  turbo: false,
  exhaust: 0,
  ...DEFAULT_BODY_KIT,
  engineSwap: 0,
  differential: 0,
  tireCompound: 0,
  paintFinish: 0,
  springRate: 0,
  rollBalance: 0,
  ...DEFAULT_WHEEL_FIELDS,
  ...DEFAULT_STYLE,
  intake: 0,
  blowOff: false,
  ...DEFAULT_SETUP,
});

type NumericKey = {
  [K in keyof CarTuning]: CarTuning[K] extends number ? K : never;
}[keyof CarTuning];

export interface NumericRange {
  min: number;
  max: number;
  step: number;
}

const variantRange = (count: number): NumericRange => ({ min: 0, max: count - 1, step: 1 });

/** Every kit part's variant and finish: 0..n-1 */
const BODY_KIT_LIMITS = Object.fromEntries(
  KIT_PARTS.flatMap((p) => [
    [p.id, variantRange(p.variants.length)],
    [kitFinishKey(p.id), variantRange(KIT_FINISHES.length)],
  ])
) as Record<keyof BodyKitFields, NumericRange>;

/** Every looks-only choice: 0..n-1 */
const STYLE_LIMITS = Object.fromEntries(STYLE_KEYS.map((k) => [k, variantRange(STYLE_OPTIONS[k].length)])) as Record<
  StyleChoiceKey,
  NumericRange
>;

/** Twarde limity (walidacja importu / linku / multiplayera i suwaki w menu) */
export const TUNING_LIMITS: Record<NumericKey, NumericRange> = {
  // Per car the floor is higher: see fittedRideHeightMm
  rideHeightMm: { min: -160, max: 60, step: 5 },
  camberFrontDeg: { min: -8, max: 2, step: 0.5 },
  camberRearDeg: { min: -8, max: 2, step: 0.5 },
  // Real alignment is ±0.5°; the range is exaggerated so the wheels visibly point in / out
  toeFrontDeg: { min: -5, max: 5, step: 0.25 },
  toeRearDeg: { min: -5, max: 5, step: 0.25 },
  spacerFrontMm: { min: 0, max: 130, step: 5 },
  spacerRearMm: { min: 0, max: 130, step: 5 },
  tireWidthDeltaMm: { min: -40, max: 80, step: 10 },
  tireProfileDelta: { min: -30, max: 15, step: 5 },
  rimDeltaIn: { min: -2, max: 4, step: 1 },
  engineStage: { min: 0, max: 3, step: 1 },
  exhaust: { min: 0, max: 2, step: 1 },
  ...BODY_KIT_LIMITS,
  engineSwap: { min: 0, max: 3, step: 1 },
  differential: { min: 0, max: 2, step: 1 },
  tireCompound: { min: 0, max: 4, step: 1 },
  paintFinish: variantRange(PAINT_FINISHES.length),
  springRate: { min: -40, max: 80, step: 10 },
  rollBalance: { min: -5, max: 5, step: 1 },
  ...WHEEL_LIMITS,
  ...STYLE_LIMITS,
  intake: { min: 0, max: INTAKE_OPTIONS.length - 1, step: 1 },
  ...SETUP_LIMITS,
};

/**
 * Cars whose coilovers only go down (recognised by id, never by label). Raising above the
 * factory height is refused with LOWER_ONLY_ERROR. Wąski's silver Miata; his Forester
 * (`car-waski`) raises and lowers normally.
 */
export const LOWER_ONLY_CAR_IDS: readonly string[] = ['car-waski-miata'];
export const LOWER_ONLY_ERROR = 'gwint kręci się w jedną stronę';

export function isLowerOnlyCar(carId: string): boolean {
  return LOWER_ONLY_CAR_IDS.includes(carId);
}

/** Zakres prześwitu dla konkretnego auta (rozpoznawane po id, nie po etykiecie) */
export function getRideHeightRange(carId: string): NumericRange {
  const r = TUNING_LIMITS.rideHeightMm;
  return isLowerOnlyCar(carId) ? { ...r, max: 0 } : r;
}

export interface TireSize {
  widthMm: number;
  profile: number;
  rimIn: number;
}

/** Fabryczne rozmiary opon */
export const STOCK_TIRES: Partial<Record<ObjectKind, TireSize>> = {
  mazda_mx5_nb: { widthMm: 195, profile: 50, rimIn: 15 },
  mazda_mx5_na: { widthMm: 195, profile: 50, rimIn: 15 },
  mazda_mx5_na_stock: { widthMm: 185, profile: 60, rimIn: 14 },
  bmw_e46_coupe: { widthMm: 205, profile: 55, rimIn: 16 },
  bmw_e46_compact: { widthMm: 205, profile: 55, rimIn: 16 },
  subaru_forester_mk2: { widthMm: 215, profile: 60, rimIn: 16 },
  nissan_cube: { widthMm: 185, profile: 65, rimIn: 15 },
  bmw_f11_laweta: { widthMm: 245, profile: 45, rimIn: 18 },
  gokart_rental: { widthMm: 150, profile: 42, rimIn: 6 },
  gokart_racing: { widthMm: 150, profile: 42, rimIn: 6 },
  trabant: { widthMm: 145, profile: 80, rimIn: 13 },
  mini_cooper_2000: { widthMm: 175, profile: 65, rimIn: 15 },
  range_rover_p38: { widthMm: 235, profile: 70, rimIn: 16 },
  mazda_rx7_fc: { widthMm: 205, profile: 55, rimIn: 16 },
  nissan_300zx: { widthMm: 225, profile: 50, rimIn: 16 },
  mazda_929_hb: { widthMm: 185, profile: 70, rimIn: 14 },
  lexus_is200: { widthMm: 245, profile: 25, rimIn: 19 },
  // The rear ones; the front is 205/50 R15
  honda_nsx: { widthMm: 225, profile: 50, rimIn: 16 },
  ...packTable((c) => c.tyre),
};

const FALLBACK_TIRE: TireSize = { widthMm: 195, profile: 55, rimIn: 15 };

/** Factory sizes below the minimum (go-karts) are allowed for that car */
const TIRE_ABS = {
  widthMm: { min: 125, max: 305 },
  profile: { min: 25, max: 85 },
  rimIn: { min: 12, max: 20 },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function snap(v: number, range: NumericRange): number {
  const s = Math.round((v - range.min) / range.step) * range.step + range.min;
  // Kill floating point noise (0.30000000000000004)
  return clamp(Math.round(s * 1000) / 1000, range.min, range.max);
}

export function getStockTire(kind: ObjectKind): TireSize {
  return STOCK_TIRES[kind] ?? FALLBACK_TIRE;
}

/** Rzeczywisty rozmiar opony po tuningu (zawsze w sensownych granicach, także po zmianie rodzaju auta) */
export function getTireSize(kind: ObjectKind, t: CarTuning | undefined): TireSize {
  const stock = getStockTire(kind);
  if (!t) return stock;
  return {
    widthMm: clamp(stock.widthMm + t.tireWidthDeltaMm, Math.min(TIRE_ABS.widthMm.min, stock.widthMm), TIRE_ABS.widthMm.max),
    profile: clamp(stock.profile + t.tireProfileDelta, Math.min(TIRE_ABS.profile.min, stock.profile), TIRE_ABS.profile.max),
    rimIn: clamp(stock.rimIn + t.rimDeltaIn, Math.min(TIRE_ABS.rimIn.min, stock.rimIn), TIRE_ABS.rimIn.max),
  };
}

/**
 * Slider ranges of the tyre rows for this car: only steps that really change the wheel (`getTireSize`
 * stops at TIRE_ABS). Saves and links keep using TUNING_LIMITS, so older values still load.
 */
export function getTireRanges(
  kind: ObjectKind
): Record<'tireWidthDeltaMm' | 'tireProfileDelta' | 'rimDeltaIn', NumericRange> {
  const stock = getStockTire(kind);
  const fit = (r: NumericRange, abs: { min: number; max: number }, value: number): NumericRange => ({
    ...r,
    min: Math.max(r.min, Math.min(abs.min - value, 0)),
    max: Math.min(r.max, abs.max - value),
  });
  return {
    tireWidthDeltaMm: fit(TUNING_LIMITS.tireWidthDeltaMm, TIRE_ABS.widthMm, stock.widthMm),
    tireProfileDelta: fit(TUNING_LIMITS.tireProfileDelta, TIRE_ABS.profile, stock.profile),
    rimDeltaIn: fit(TUNING_LIMITS.rimDeltaIn, TIRE_ABS.rimIn, stock.rimIn),
  };
}

export function tireOuterDiameterMm(s: TireSize): number {
  return s.rimIn * 25.4 + (2 * s.widthMm * s.profile) / 100;
}

/**
 * Ride height as fitted (mm). Saves and links keep the value they were given; a car whose body or kit
 * parts would reach the road is held just above it.
 */
export function fittedRideHeightMm(kind: ObjectKind, t: CarTuning): number {
  const floor = rideFloorMm(kind, getStockTire(kind), getTireSize(kind, t), t, TUNING_LIMITS.rideHeightMm.min);
  return Math.max(t.rideHeightMm, floor);
}

/** Room left under the lowest part of a car at rest (mm) */
function clearanceMm(kind: ObjectKind, t: CarTuning): number {
  const rise = (tireOuterDiameterMm(getTireSize(kind, t)) - tireOuterDiameterMm(getStockTire(kind))) / 2;
  return (bodyLowMm(kind, t) ?? 100) + fittedRideHeightMm(kind, t) + rise;
}

/**
 * Roof height of a tuned car (m): factory height + ride height + half the change of wheel diameter.
 * Used for the lift ceiling check.
 */
export function tunedCarHeight(kind: ObjectKind, t: CarTuning | undefined): number {
  const base = CATALOG[kind].height;
  if (!t) return base;
  // A wing or roof spoiler can stand higher than the roof
  const kit = bodyKitExtraHeight(kind, base, t);
  const wheelRise = (tireOuterDiameterMm(getTireSize(kind, t)) - tireOuterDiameterMm(getStockTire(kind))) / 2000;
  return base + kit + fittedRideHeightMm(kind, t) / 1000 + wheelRise;
}

export function formatTireSize(s: TireSize): string {
  return `${s.widthMm}/${s.profile} R${s.rimIn}`;
}

/** Fill defaults for an object's tuning (undefined = stock) */
export function resolveTuning(t: CarTuning | undefined): CarTuning {
  return t ?? DEFAULT_TUNING;
}

export function isStockTuning(t: CarTuning): boolean {
  return (Object.keys(DEFAULT_TUNING) as Array<keyof CarTuning>).every((k) => t[k] === DEFAULT_TUNING[k]);
}

export function tuningEquals(a: CarTuning | undefined, b: CarTuning | undefined): boolean {
  if (a === b) return true;
  const ra = resolveTuning(a);
  const rb = resolveTuning(b);
  return (Object.keys(DEFAULT_TUNING) as Array<keyof CarTuning>).every((k) => ra[k] === rb[k]);
}

/**
 * Untrusted tuning (localStorage, plik JSON, link, multiplayer) -> poprawny CarTuning albo undefined (fabryka).
 * Zła wartość pola nie kasuje reszty: zostaje wartość fabryczna tylko dla tego pola.
 */
export function sanitizeTuning(raw: unknown, carId: string): CarTuning | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = migrateSetup(raw as Record<string, unknown>);
  const out: CarTuning = { ...DEFAULT_TUNING };
  for (const key of Object.keys(TUNING_LIMITS) as NumericKey[]) {
    const v = o[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const range = key === 'rideHeightMm' ? getRideHeightRange(carId) : TUNING_LIMITS[key];
    (out as unknown as Record<string, number>)[key] = snap(v, range);
  }
  // `|| 0`: no negative zero
  out.rollBalance = Math.round((out.arbFront - out.arbRear) / 2) || 0;
  out.tireStretch = o.tireStretch === true;
  // An unknown finish is acrylic, not the last one on the list
  out.paintFinish = sanitizePaintFinish(o.paintFinish);
  out.blowOff = o.blowOff === true;
  // Saves from before the choice of intakes: the turbo came with its blow-off
  if (o.turbo === true && o.intake === undefined) {
    out.intake = INTAKE.turbo;
    out.blowOff = true;
  }
  out.turbo = out.intake === INTAKE.turbo;
  // A finish without its part would make an untouched car count as modified
  for (const p of KIT_PARTS) if (out[p.id] === 0) out[kitFinishKey(p.id)] = 0;
  if (out.banner === 0) out.bannerColor = 0;
  out.bannerText = out.banner === OWN_TEXT ? cleanBannerText(o.bannerText) : '';
  // A pattern from a newer version of the game is the factory rim, not the last one on the list
  if (typeof o.rimDesign === 'number' && o.rimDesign > TUNING_LIMITS.rimDesign.max) out.rimDesign = 0;
  if (typeof o.rimColor === 'number' && o.rimColor > TUNING_LIMITS.rimColor.max) out.rimColor = 0;
  if (out.rimDesign === 0) out.rimColor = 0;
  return isStockTuning(out) ? undefined : out;
}

/** Order of fields in the compact share-link tuple (append only, never reorder) */
const TUPLE_KEYS: Array<keyof CarTuning> = [
  'rideHeightMm',
  'camberFrontDeg',
  'camberRearDeg',
  'toeFrontDeg',
  'toeRearDeg',
  'spacerFrontMm',
  'spacerRearMm',
  'tireWidthDeltaMm',
  'tireProfileDelta',
  'rimDeltaIn',
  'tireStretch',
  'engineStage',
  'turbo',
  'exhaust',
  'frontLip',
  'frontLipFinish',
  'rearLip',
  'rearLipFinish',
  'sideSkirts',
  'sideSkirtsFinish',
  'hoodScoop',
  'hoodScoopFinish',
  'wing',
  'wingFinish',
  'spoiler',
  'spoilerFinish',
  'engineSwap',
  'differential',
  'tireCompound',
  'springRate',
  'rollBalance',
  'rimWidthFrontIn',
  'rimWidthRearIn',
  'etFrontMm',
  'etRearMm',
  'lipFrontMm',
  'lipRearMm',
  'rimDesign',
  'rimColor',
  'paintFinish',
  'fenders',
  'fendersFinish',
  'banner',
  'bannerColor',
  'sideDecal',
  'rearDecal',
  'windowTint',
  'caliper',
  'neon',
  'bannerText',
  'intake',
  'blowOff',
  ...SETUP_KEYS,
  'trim',
  'trimFinish',
];
/** Fields whose absence means something else than the factory value (see migrateSetup) are always written */
const TUPLE_MIN = TUPLE_KEYS.indexOf('arbRear') + 1;

export type TuningTuple = Array<number | string>;

export function encodeTuningTuple(t: CarTuning): TuningTuple {
  let length = TUPLE_KEYS.length;
  while (length > TUPLE_MIN && t[TUPLE_KEYS[length - 1]] === DEFAULT_TUNING[TUPLE_KEYS[length - 1]]) length--;
  return TUPLE_KEYS.slice(0, length).map((k) => {
    const v = t[k];
    return typeof v === 'boolean' ? (v ? 1 : 0) : v;
  });
}

export function decodeTuningTuple(raw: unknown, carId: string): CarTuning | undefined {
  if (!Array.isArray(raw)) return undefined;
  const obj: Record<string, unknown> = {};
  TUPLE_KEYS.forEach((k, i) => {
    const v = raw[i];
    obj[k] = typeof DEFAULT_TUNING[k] === 'boolean' ? v === 1 || v === true : v;
  });
  return sanitizeTuning(obj, carId);
}

/** Applies a patch with clamping. Returns undefined when the result is stock. */
export function patchTuning(
  current: CarTuning | undefined,
  patch: Partial<CarTuning>,
  carId: string
): CarTuning | undefined {
  return sanitizeTuning({ ...resolveTuning(current), ...patch }, carId);
}

// ---------------------------------------------------------------------------
// Engine catalogue (UI labels, prices, physics multipliers)
// ---------------------------------------------------------------------------

export const ENGINE_STAGES = [
  { label: 'Fabryka', hint: 'Seryjna mapa', price: 0, accel: 1, vmax: 1 },
  { label: 'Stage 1', hint: 'Remap ECU, filtr stożkowy', price: 1200, accel: 1.1, vmax: 1.04 },
  { label: 'Stage 2', hint: 'Downpipe, intercooler, mapa', price: 3800, accel: 1.22, vmax: 1.08 },
  { label: 'Stage 3', hint: 'Wałki, wtryski, kute tłoki', price: 9500, accel: 1.36, vmax: 1.13 },
] as const;

export const EXHAUST_OPTIONS = [
  { label: 'Seryjny', hint: 'Cicho i kulturalnie', price: 0, accel: 1, vmax: 1 },
  { label: 'Sportowy', hint: 'Tłumik środkowy out', price: 1500, accel: 1.03, vmax: 1.01 },
  { label: 'Prosta rura', hint: 'Sąsiedzi już dzwonią', price: 2400, accel: 1.06, vmax: 1.02 },
] as const;

export const DIFFERENTIAL_OPTIONS = [
  { label: 'Otwarty', hint: 'Fabryka: w poślizgu buksuje jedno koło', price: 0 },
  { label: 'Szpera', hint: 'Trakcja na wyjściu, drift pod kontrolą', price: 4200 },
  { label: 'Spaw', hint: 'Najłatwiejszy drift, bez asysty skrętu', price: 350 },
] as const;

/** Same parts in the front axle: they pull the car out of a corner instead of pushing it sideways */
export const FWD_DIFFERENTIAL_OPTIONS = [
  DIFFERENTIAL_OPTIONS[0],
  { ...DIFFERENTIAL_OPTIONS[1], hint: 'Wyciąga przodem z zakrętu' },
  { ...DIFFERENTIAL_OPTIONS[2], hint: 'Ciągnie prosto, ciasno skręca niechętnie' },
] as const;

/**
 * `offroad`: share of the grip lost on gravel and grass that the tyre gives back (and of their drag it takes away),
 * `weather`: the same for rain and snow. Positions are saved: only add at the end.
 */
export const TIRE_COMPOUNDS = [
  { label: 'Seryjna', hint: 'Fabryczna mieszanka', price: 0, front: 1, rear: 1, breakaway: 1, offroad: 0, weather: 0 },
  { label: 'Sport', hint: 'Półslick: trzyma się toru', price: 2200, front: 1.14, rear: 1.14, breakaway: 0.6, offroad: 0, weather: 0 },
  { label: 'Drift', hint: 'Tył puszcza, ze szperą bez asysty skrętu', price: 900, front: 1.05, rear: 0.88, breakaway: 1.15, offroad: 0, weather: 0 },
  { label: 'Rajdowa', hint: 'Najlepsza na szuter i trawę, na asfalcie pływa', price: 2600, front: 0.9, rear: 0.9, breakaway: 0.9, offroad: 0.7, weather: 0.2 },
  { label: 'A/T', hint: 'Na wszystko: teren, deszcz i śnieg', price: 1600, front: 0.95, rear: 0.95, breakaway: 0.95, offroad: 0.4, weather: 0.35 },
] as const;

/** A front-wheel-drive car always keeps the steering assist */
export const FWD_TIRE_COMPOUNDS = [
  TIRE_COMPOUNDS[0],
  TIRE_COMPOUNDS[1],
  { ...TIRE_COMPOUNDS[2], hint: 'Przód trzyma, tył puszcza' },
  TIRE_COMPOUNDS[3],
  TIRE_COMPOUNDS[4],
] as const;

/** Approximate engine power (KM) for the stats bar */
export const STOCK_POWER_HP: Partial<Record<ObjectKind, number>> = {
  mazda_mx5_nb: 140,
  mazda_mx5_na: 115,
  mazda_mx5_na_stock: 131,
  bmw_e46_coupe: 170,
  bmw_e46_compact: 143,
  subaru_forester_mk2: 125,
  nissan_cube: 110,
  bmw_f11_laweta: 381,
  trabant: 26,
  gokart_rental: 9,
  gokart_racing: 45,
  mini_cooper_2000: 116,
  range_rover_p38: 136,
  mazda_rx7_fc: 200,
  nissan_300zx: 283,
  mazda_929_hb: 120,
  lexus_is200: 155,
  honda_nsx: 290,
  ...packTable((c) => c.hp),
};

/** Fully tuned factory engine; what an engine swap adds on top of this mostly ends up as wheelspin */
const FULL_TUNE_ACCEL = 1.66;

function partsPower(kind: ObjectKind, t: CarTuning): number {
  const intake = INTAKE_OPTIONS[fittedIntake(kind, t.engineSwap, t.intake)];
  return ENGINE_STAGES[t.engineStage].accel * EXHAUST_OPTIONS[t.exhaust].accel * intake.accel * (1 + 0.25 * fittedBoost(kind, t));
}

/** Pull and top speed of the fitted engine with its parts, relative to the factory car */
export function engineMultipliers(kind: ObjectKind, t: CarTuning): { accel: number; vmax: number } {
  const swap = swapPowerRatio(kind, t.engineSwap);
  const accel = partsPower(kind, t) * Math.pow(swap, 0.6);
  return {
    accel: accel > FULL_TUNE_ACCEL ? FULL_TUNE_ACCEL + (accel - FULL_TUNE_ACCEL) * 0.2 : accel,
    vmax:
      ENGINE_STAGES[t.engineStage].vmax *
      EXHAUST_OPTIONS[t.exhaust].vmax *
      INTAKE_OPTIONS[fittedIntake(kind, t.engineSwap, t.intake)].vmax *
      (1 + 0.06 * fittedBoost(kind, t)) *
      Math.pow(swap, 0.2),
  };
}

export function estimatePowerHp(kind: ObjectKind, t: CarTuning): number {
  const base = STOCK_POWER_HP[kind] ?? 120;
  return Math.round(base * swapPowerRatio(kind, t.engineSwap) * partsPower(kind, t));
}

/** Workshop bill in PLN (just for fun) */
export function tuningPrice(kind: ObjectKind, t: CarTuning): number {
  let p = ENGINE_STAGES[t.engineStage].price + EXHAUST_OPTIONS[t.exhaust].price;
  p += fittedEngine(kind, t.engineSwap)?.price ?? 0;
  p += INTAKE_OPTIONS[fittedIntake(kind, t.engineSwap, t.intake)].price;
  if (t.blowOff && takesBlowOff(kind, t.engineSwap, t.intake)) p += BLOW_OFF_PRICE;
  if (t.rideHeightMm !== 0) p += 2800; // gwintowane zawieszenie
  if (t.springRate !== 0 || t.springRateRear !== 0) p += 900;
  if (t.arbFront !== 0 || t.arbRear !== 0) p += 750;
  if (t.bumpFront || t.bumpRear || t.reboundFront || t.reboundRear) p += 2400;
  if (t.steerAngleDeg !== 0) p += 1900;
  if (t.casterDeg !== 0 || t.ackermann !== 0) p += 650;
  if (t.brakeForce !== 0 || t.brakeBias !== 0) p += 1600;
  if (t.handbrakeForce !== 0) p += 700;
  p += GEARBOX_OPTIONS[t.gearbox].price;
  if (t.camberFrontDeg !== 0 || t.camberRearDeg !== 0) p += 450;
  if (t.toeFrontDeg !== 0 || t.toeRearDeg !== 0) p += 200;
  p += (t.spacerFrontMm + t.spacerRearMm) * 12;
  if (t.tireWidthDeltaMm !== 0 || t.tireProfileDelta !== 0 || t.rimDeltaIn !== 0) p += 2600;
  if (t.tireStretch) p += 300;
  const design = fittedDesign(t);
  if (design) p += design.price + RIM_COLORS[t.rimColor].price;
  // Factory rims get widened and re-drilled
  else if (t.rimWidthFrontIn || t.rimWidthRearIn || t.etFrontMm || t.etRearMm || t.lipFrontMm || t.lipRearMm) p += 1800;
  p += bodyKitPrice(kind, t) + carStylePrice(t);
  p += DIFFERENTIAL_OPTIONS[t.differential].price + TIRE_COMPOUNDS[t.tireCompound].price;
  return p;
}

// ---------------------------------------------------------------------------
// Physics
// ---------------------------------------------------------------------------

/** Cornering grip from static camber: best at -3°, less and less beyond it, positive camber always hurts */
function camberGrip(deg: number): number {
  if (deg > 0) return 1 - 0.05 * deg;
  return 1.1 - (0.1 / 9) * (deg + 3) ** 2;
}

/** Braking and pulling away use the whole tread, a tilted tyre stands on its edge: share of grip lost */
function camberEdgeLoss(deg: number): number {
  const a = Math.abs(deg);
  return 0.012 * a + 0.003 * a * a;
}

/** Cornering grip per unit of load transfer saved or added (transfer relative to the factory car, squared) */
const LOAD_SENSITIVITY = 0.2;
/** Lowest rear : front cornering grip the suspension may set up without a locked axle (no drift on the gas, ever) */
const OPEN_DIFF_BALANCE = 0.92;
/** ...and the least cornering grip it may leave the rear axle */
const OPEN_DIFF_REAR = 0.92;
/** Same for how quickly the rear tyres build up their grip: a lazy rear axle slides on for ever */
const OPEN_DIFF_STIFFNESS = 1;

/** Track change per side (mm) the handling sees: spacers and a lower ET widen it the same way */
function trackMm(t: CarTuning, front: boolean): number {
  return clamp(wheelTrackMm(t, front), -30, 70);
}

/** Everything the suspension tab does to the car. All factors are exactly 1 (or 0) for the factory setup. */
/** Below the old limit every millimetre counts for a quarter: a slammed car is harsh, but still drives */
const SLAM_FROM_MM = 80;
const SLAM_SHARE = 0.25;
/** Damping ratio of the stiffest track suspension: the body settles at once, without a second swing */
const TRACK_ZETA = 0.85;

function suspensionSetup(t: CarTuning, rideMm: number, fwd: boolean, holdsDrift: boolean, tyres: { front: number; rear: number }) {
  const low = -rideMm <= SLAM_FROM_MM ? -rideMm : SLAM_FROM_MM + (-rideMm - SLAM_FROM_MM) * SLAM_SHARE;
  const springFront = t.springRate / 100;
  const springRear = t.springRateRear / 100;
  const spring = (springFront + springRear) / 2;
  // The stiffer end carries more of the load transfer
  const balance = clamp((t.arbFront - t.arbRear) / 2 + 2.5 * (springFront - springRear), -8, 8);
  const bars = (t.arbFront + t.arbRear) / 2;
  const damp = (damping(t, true) + damping(t, false)) / 2;
  // 0..1.5: too low for its springs, the car rides on the bump stops
  const bottoming = Math.max(0, low - 50 - 25 * spring) / 30;
  const cg = 1 - low / 280;
  const rollFront = (1 + 0.05 * balance) / (1 + 0.004 * trackMm(t, true));
  const rollRear = (1 - 0.05 * balance) / (1 + 0.004 * trackMm(t, false));
  const loadGrip = (roll: number) => LOAD_SENSITIVITY * (1 - (cg * roll * (1 - 0.08 * spring)) ** 2);
  const loadGripFront = loadGrip(rollFront);
  const loadGripRear = loadGrip(rollRear);
  const contact = 1 - 0.09 * bottoming;
  const toeF = t.toeFrontDeg;
  const toeR = t.toeRearDeg;
  let front = contact * camberGrip(t.camberFrontDeg) * (1 - 0.004 * toeF * toeF) * (1 - 0.003 * Math.max(0, t.casterDeg) ** 2);
  // Rear toe-in calms the rear, toe-out makes it nervous
  let rear = contact * camberGrip(t.camberRearDeg) * (1 + 0.03 * toeR - 0.004 * toeR * toeR);
  const stiffFront = clamp(1 + low * 0.001 + 0.1 * springFront - 0.05 * toeF, 0.7, 1.35);
  let stiffRear = clamp(1 + low * 0.001 + 0.1 * springRear + 0.06 * toeR, 0.7, 1.4);
  if (!holdsDrift) {
    // Tyres that already let the tail go leave less room for the suspension
    stiffRear = Math.max(stiffRear, stiffFront * OPEN_DIFF_STIFFNESS);
    rear = Math.max(rear, Math.min(1, OPEN_DIFF_REAR / tyres.rear) / (1 + loadGripRear));
    const grip = (rear * (1 + loadGripRear)) / (front * (1 + loadGripFront));
    front *= Math.min(1, grip / Math.min(1, (OPEN_DIFF_BALANCE * tyres.front) / tyres.rear));
  }
  return {
    front,
    rear,
    rollFront,
    rollRear,
    loadGripFront,
    loadGripRear,
    cg,
    // Short, stiff springs: the car takes a set at once
    loadRate: clamp(1 + low * 0.004 + 0.5 * spring + 0.04 * bars, 0.6, 1.8),
    // Front toe-out = sharper turn-in
    steerRate: clamp(1 + low * 0.002 + 0.2 * springFront - 0.07 * toeF - 0.025 * t.casterDeg, 0.65, 1.45),
    inertia: clamp(1 - low * 0.0008 - 0.08 * spring + 0.045 * toeF, 0.78, 1.25),
    stiffFront,
    stiffRear,
    roughLoss: clamp(
      low * 0.004 + 0.2 * spring + 0.08 * bottoming + 0.012 * bars + 0.02 * damp + 0.04 * (t.pressureFront + t.pressureRear) / 2,
      -0.25,
      0.5
    ),
    toeDrag: 0.02 * (toeF * toeF + toeR * toeR) + pressureDrag(t),
    brake:
      contact *
      (1 - 0.004 * (toeF * toeF + toeR * toeR)) *
      (1 + Math.min(low, 50) * 0.0006) *
      (1 - 0.65 * camberEdgeLoss(t.camberFrontDeg) - 0.35 * camberEdgeLoss(t.camberRearDeg)),
    // Stiff springs do not let the driven axle squat
    traction: contact * (1 - 0.06 * (fwd ? springFront : springRear)),
    // What the eye sees: the same springs and height that move the load
    lean: clamp(((1 - low / 200) / (1 + (spring > 0 ? 1.3 : 0.8) * spring)) * (1 - (bars > 0 ? 0.08 : 0.06) * bars), 0.2, 1.7),
    freq: clamp(1 + low / 300, 0.85, 1.3) * Math.sqrt(1 + spring),
  };
}

/** Grip of both axles in hard cornering, load transfer included */
export function corneringGrip(s: CarDriftSpec): { front: number; rear: number } {
  return { front: s.frontGrip * (1 + (s.loadGripFront ?? 0)), rear: s.rearGrip * (1 + (s.loadGripRear ?? 0)) };
}

/**
 * What the build is good at, 0 = grip (racing) .. 1 = drift. Only a locked axle pushes it past the middle:
 * without one no other part makes the car drift. Front-wheel drive always stays on the grip side.
 */
export function driftCharacter(base: CarDriftSpec, tuned: CarDriftSpec): number {
  const lock = base.drivetrain === 'FWD' ? 0 : diffLock(tuned);
  const now = corneringGrip(tuned);
  const looseRear = now.front / now.rear / (base.frontGrip / base.rearGrip) - 1;
  const breakaway = tuned.throttleOversteer / Math.max(base.throttleOversteer, 0.01) - 1;
  const grip = (now.front + now.rear) / (base.frontGrip + base.rearGrip) - 1;
  const score = 0.3 + 0.32 * lock + 0.9 * looseRear + 0.35 * breakaway - 0.5 * grip;
  return clamp(score, 0.04, lock > 0 ? 0.97 : 0.42);
}

/** Fields that change how the car drives: a sticker does not make a new entry in the spec cache */
/** Air under a lowered car: grip per (m/s)^2 on each axle at the best height, for any body */
const GROUND_DOWNFORCE = 8e-6;
/** This much lower (mm) the floor works best */
const GROUND_BEST_MM = 50;
/** Skirts keep the air under the car: a diffuser and a splitter get this much more out of it */
const SKIRT_SEAL = 1.2;

/**
 * What the whole build does to the air. A lower car has less drag and more downforce from under the body, until it
 * scrapes the road and the air no longer gets through; a lifted one loses both. Wide tyres and spacers stick out.
 * `drag` is a multiplier, the rest is grip per (m/s)^2; a factory car gets exactly 1, 0, 0.
 */
export function tuningAero(kind: ObjectKind, t: CarTuning): { drag: number; front: number; rear: number } {
  const kit = bodyKitAero(kind, t);
  const low = clamp(-fittedRideHeightMm(kind, t) / GROUND_BEST_MM, -1, 1);
  const flow = clamp((clearanceMm(kind, t) - 20) / 40, 0, 1);
  const skirts = fittedVariant(kind, KIT_PARTS.find((p) => p.id === 'sideSkirts')!, t) > 0 ? SKIRT_SEAL : 1;
  const under = (low > 0 ? 1 + 0.35 * low : 1 + 0.4 * low) * (0.5 + 0.5 * flow) * skirts;
  const floor = Math.max(0, low) * flow * GROUND_DOWNFORCE;
  const wide = 0.0004 * t.tireWidthDeltaMm + 0.0003 * (trackMm(t, true) + trackMm(t, false));
  return {
    drag: kit.drag + (low > 0 ? -0.04 : -0.06) * low + wide,
    front: kit.frontDown + kit.frontUnder * (under - 1) + floor,
    rear: kit.rearDown + kit.rearUnder * (under - 1) + floor,
  };
}

const DRIVING_KEYS = TUPLE_KEYS.filter((k) => !(k in DEFAULT_STYLE));

const driftSpecCache = new WeakMap<CarDriftSpec, Map<string, CarDriftSpec>>();

/**
 * Factory drift spec + tuning -> tuned drift spec (cheap; cached per tuning value).
 * Engine: acceleration & top speed. Tyres: grip & cornering stiffness, overall diameter = gearing.
 * Suspension: see `suspensionSetup`.
 */
export function applyTuningToDriftSpec(
  base: CarDriftSpec,
  kind: ObjectKind,
  tuning: CarTuning | undefined
): CarDriftSpec {
  if (!tuning) return base;
  // Kit parts set how low the car may sit
  const key = `${kind}|${bodyLowMm(kind, tuning)}|${DRIVING_KEYS.map((k) => Number(tuning[k])).join()}`;
  let perBase = driftSpecCache.get(base);
  if (!perBase) {
    perBase = new Map();
    driftSpecCache.set(base, perBase);
  }
  const hit = perBase.get(key);
  if (hit) return hit;

  const t = tuning;
  const eng = engineMultipliers(kind, t);
  const aero = tuningAero(kind, t);
  const stock = getStockTire(kind);
  const tire = getTireSize(kind, t);
  // Bigger wheel = longer gearing: more top speed, less pull
  const gearing = tireOuterDiameterMm(tire) / tireOuterDiameterMm(stock);
  const widthGrip = 1 + ((tire.widthMm - stock.widthMm) / 100) * 0.25;
  const stiff = 1 + ((stock.profile - tire.profile) / 100) * 0.6;
  const stretchFront = tireStretchAmount(kind, stock, tire, t, true);
  const stretchRear = tireStretchAmount(kind, stock, tire, t, false);
  const stretchGrip = (amount: number) => 1 - 0.14 * amount;
  const stretchStiff = (amount: number) => 1 + 0.08 * amount;
  const mix = TIRE_COMPOUNDS[t.tireCompound];
  const holdsDrift = base.drivetrain !== 'FWD' && t.differential !== 0;
  const airFront = pressureGrip(t.pressureFront);
  // Hard rear tyres alone must not turn a car with an open differential into a drifter
  const airRear = holdsDrift ? pressureGrip(t.pressureRear) : Math.max(pressureGrip(t.pressureRear), airFront * 0.97);
  const compound = { front: mix.front * airFront, rear: mix.rear * airRear };
  const fwd = base.drivetrain === 'FWD';
  const ride = fittedRideHeightMm(kind, t);
  const slammed = ride < -SLAM_FROM_MM;
  const clearance = clearanceMm(kind, t) / 1000;
  const susp = suspensionSetup(t, ride, fwd, holdsDrift, mix);
  const brakes = brakeSetup(t);
  const dampFront = damping(t, true);
  const dampRear = damping(t, false);
  // Stiffer and shorter springs come with dampers to match, in place of the tired factory ones
  const firm = clamp(0.12 * (dampFront + dampRear) + 0.006 * Math.max(0, t.springRate + t.springRateRear) + 0.004 * clamp(-ride, 0, SLAM_FROM_MM), -0.6, 1);
  const maxSteerDrift = clamp(base.maxSteerDrift * (1 + 0.004 * trackMm(t, true)) + (t.steerAngleDeg * Math.PI) / 180, 0.45, 1.15);
  const trackLean = 1 - (trackMm(t, true) + trackMm(t, false)) * 0.002;

  const tuned: CarDriftSpec = {
    ...base,
    engineAccel: (base.engineAccel * eng.accel) / gearing,
    maxSpeedOutside: base.maxSpeedOutside * eng.vmax * gearing,
    // Power alone sets the outdoor top speed, so the longer gearing pays off as a slightly higher V-max
    aeroDrag: (base.aeroDrag * aero.drag) / gearing,
    downforceFront: (base.downforceFront ?? 0) + aero.front,
    downforceRear: (base.downforceRear ?? 0) + aero.rear,
    maxReverseSpeed: base.maxReverseSpeed,
    frontGrip: base.frontGrip * widthGrip * stretchGrip(stretchFront) * compound.front * susp.front,
    rearGrip: base.rearGrip * widthGrip * stretchGrip(stretchRear) * compound.rear * susp.rear,
    rollFront: susp.rollFront,
    rollRear: susp.rollRear,
    loadGripFront: susp.loadGripFront,
    loadGripRear: susp.loadGripRear,
    loadRate: susp.loadRate,
    steerRate: susp.steerRate,
    roughLoss: susp.roughLoss,
    toeDrag: susp.toeDrag,
    // A go-kart has a solid rear axle to begin with
    differential: t.differential || base.differential || 0,
    driftTyres: t.tireCompound === 2,
    // An off-roader's own share and that of its tyres add up, but never past concrete
    offroad: 1 - (1 - (base.offroad ?? 0)) * (1 - mix.offroad),
    weatherGrip: mix.weather,
    throttleOversteer: base.throttleOversteer * mix.breakaway,
    traction: widthGrip * stretchGrip(fwd ? stretchFront : stretchRear) * (fwd ? compound.front : compound.rear) * susp.traction * (1 - camberEdgeLoss(fwd ? t.camberFrontDeg : t.camberRearDeg)),
    cgScale: (base.cgScale ?? 1) * susp.cg,
    // Wider front track clears the arches at full lock
    maxSteerDrift,
    maxSteerNormal: Math.min(base.maxSteerNormal, maxSteerDrift),
    selfSteer: 1 + 0.06 * t.casterDeg,
    ackermann: t.ackermann / 100,
    diveRate: 1 + 0.05 * (t.bumpFront + t.reboundRear),
    squatRate: 1 + 0.05 * (t.reboundFront + t.bumpRear),
    leanRate: 1 + 0.05 * (dampFront + dampRear),
    dampBalance: 0.05 * (dampFront - dampRear),
    brakeLossFront: brakes.frontLoss,
    brakeLossRear: brakes.rearLoss,
    handbrake: t.handbrakeForce / 100,
    diffAccel: t.diffAccel / 100,
    diffDecel: t.diffDecel / 100,
    diffPreload: t.diffPreload / 60,
    rearShift: t.awdSplit / 100,
    // Every bit of brake force goes through the same rubber
    brakeDecel: base.brakeDecel * widthGrip * stretchGrip((stretchFront + stretchRear) / 2) * ((compound.front + compound.rear) / 2) * susp.brake * brakes.power,
    frontStiffness: base.frontStiffness * stiff * stretchStiff(stretchFront) * pressureStiffness(t.pressureFront) * susp.stiffFront,
    rearStiffness: base.rearStiffness * stiff * stretchStiff(stretchRear) * pressureStiffness(t.pressureRear) * susp.stiffRear,
    inertiaFactor: base.inertiaFactor * susp.inertia,
    rollFactor: base.rollFactor * susp.lean * trackLean,
    pitchFactor: base.pitchFactor * susp.lean,
    // A lowered car rides on shorter springs (bump stops come sooner)
    suspFreqHz: base.suspFreqHz * susp.freq,
    suspZeta: base.suspZeta * (1 + 0.05 * (dampFront + dampRear)),
    bodyZeta: firm > 0 ? base.suspZeta + Math.max(0, TRACK_ZETA - base.suspZeta) * firm : base.suspZeta * (1 + firm),
    // Slammed: the stops come before the body reaches the road (the bumpers stick out past the wheels)
    suspTravel: slammed
      ? Math.min(base.suspTravel * 0.6, Math.max(0.008, clearance * 0.6))
      : base.suspTravel * clamp(1 + ride / 200, 0.6, 1.3),
    scrapeClearance: slammed ? clearance : undefined,
  };
  perBase.set(key, tuned);
  return tuned;
}
