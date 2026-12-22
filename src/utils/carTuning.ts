import { CATALOG } from '../types';
import type { ObjectKind } from '../types';
import type { CarDriftSpec } from './driftPhysics';
import { bodyKitAero, bodyKitExtraHeight, BodyKitFields, bodyKitPrice, DEFAULT_BODY_KIT, KIT_FINISHES, KIT_PARTS, kitFinishKey } from './bodyKit';
import { fittedEngine, swapPowerRatio } from './engineSwaps';
import { DIFF_LOCK } from './tireModel';
import type { DifferentialKind } from './tireModel';
import { RIM_COLORS } from './rimDesigns';
import { DEFAULT_WHEEL_FIELDS, fittedDesign, tireStretchAmount, WHEEL_LIMITS, WheelFields, wheelTrackMm } from './wheelFitment';

/**
 * Warsztat modyfikacji aut. Wszystkie wartości to ODCHYŁKI od stanu fabrycznego, dzięki czemu
 * tuning pozostaje poprawny także po zmianie rodzaju auta przy tym samym id (inne fabryczne opony).
 * Brak pola `tuning` w obiekcie = auto fabryczne.
 */
export interface CarTuning extends BodyKitFields, WheelFields {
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
  turbo: boolean;
  exhaust: 0 | 1 | 2;
  /** Inny silnik: pozycja na liście w engineSwaps.ts (0 = fabryczny) */
  engineSwap: number;
  /** Dyferencjał osi napędzanej (AWD: tylnej): 0 otwarty (fabryka), 1 szpera, 2 spaw */
  differential: DifferentialKind;
  /** Mieszanka opon: 0 seryjna, 1 sport, 2 drift */
  tireCompound: 0 | 1 | 2;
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
  ...DEFAULT_WHEEL_FIELDS,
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

/** Twarde limity (walidacja importu / linku / multiplayera i suwaki w menu) */
export const TUNING_LIMITS: Record<NumericKey, NumericRange> = {
  rideHeightMm: { min: -80, max: 60, step: 5 },
  camberFrontDeg: { min: -8, max: 2, step: 0.5 },
  camberRearDeg: { min: -8, max: 2, step: 0.5 },
  // Real alignment is ±0.5°; the range is exaggerated so the wheels visibly point in / out
  toeFrontDeg: { min: -5, max: 5, step: 0.25 },
  toeRearDeg: { min: -5, max: 5, step: 0.25 },
  spacerFrontMm: { min: 0, max: 35, step: 5 },
  spacerRearMm: { min: 0, max: 35, step: 5 },
  tireWidthDeltaMm: { min: -40, max: 80, step: 10 },
  tireProfileDelta: { min: -30, max: 15, step: 5 },
  rimDeltaIn: { min: -2, max: 4, step: 1 },
  engineStage: { min: 0, max: 3, step: 1 },
  exhaust: { min: 0, max: 2, step: 1 },
  ...BODY_KIT_LIMITS,
  engineSwap: { min: 0, max: 3, step: 1 },
  differential: { min: 0, max: 2, step: 1 },
  tireCompound: { min: 0, max: 2, step: 1 },
  ...WHEEL_LIMITS,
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
  bmw_e46_coupe: { widthMm: 205, profile: 55, rimIn: 16 },
  bmw_e46_compact: { widthMm: 205, profile: 55, rimIn: 16 },
  subaru_forester_mk2: { widthMm: 215, profile: 60, rimIn: 16 },
  nissan_cube: { widthMm: 185, profile: 65, rimIn: 15 },
  bmw_f11_laweta: { widthMm: 245, profile: 45, rimIn: 18 },
  trabant: { widthMm: 145, profile: 80, rimIn: 13 },
  mini_cooper_2000: { widthMm: 175, profile: 65, rimIn: 15 },
};

const FALLBACK_TIRE: TireSize = { widthMm: 195, profile: 55, rimIn: 15 };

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
    widthMm: clamp(stock.widthMm + t.tireWidthDeltaMm, TIRE_ABS.widthMm.min, TIRE_ABS.widthMm.max),
    profile: clamp(stock.profile + t.tireProfileDelta, TIRE_ABS.profile.min, TIRE_ABS.profile.max),
    rimIn: clamp(stock.rimIn + t.rimDeltaIn, TIRE_ABS.rimIn.min, TIRE_ABS.rimIn.max),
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
    min: Math.max(r.min, abs.min - value),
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
 * Roof height of a tuned car (m): factory height + ride height + half the change of wheel diameter.
 * Used for the lift ceiling check.
 */
export function tunedCarHeight(kind: ObjectKind, t: CarTuning | undefined): number {
  const base = CATALOG[kind].height;
  if (!t) return base;
  // A wing or roof spoiler can stand higher than the roof
  const kit = bodyKitExtraHeight(kind, base, t);
  const wheelRise = (tireOuterDiameterMm(getTireSize(kind, t)) - tireOuterDiameterMm(getStockTire(kind))) / 2000;
  return base + kit + t.rideHeightMm / 1000 + wheelRise;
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
  const o = raw as Record<string, unknown>;
  const out: CarTuning = { ...DEFAULT_TUNING };
  for (const key of Object.keys(TUNING_LIMITS) as NumericKey[]) {
    const v = o[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const range = key === 'rideHeightMm' ? getRideHeightRange(carId) : TUNING_LIMITS[key];
    (out as unknown as Record<string, number>)[key] = snap(v, range);
  }
  out.tireStretch = o.tireStretch === true;
  out.turbo = o.turbo === true;
  // A finish without its part would make an untouched car count as modified
  for (const p of KIT_PARTS) if (out[p.id] === 0) out[kitFinishKey(p.id)] = 0;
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
  'rimWidthFrontIn',
  'rimWidthRearIn',
  'etFrontMm',
  'etRearMm',
  'lipFrontMm',
  'lipRearMm',
  'rimDesign',
  'rimColor',
];

export type TuningTuple = number[];

export function encodeTuningTuple(t: CarTuning): TuningTuple {
  return TUPLE_KEYS.map((k) => {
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

export const TURBO_OPTION = { label: 'Turbo / większa turbina', price: 6500, accel: 1.15, vmax: 1.06 };

export const EXHAUST_OPTIONS = [
  { label: 'Seryjny', hint: 'Cicho i kulturalnie', price: 0, accel: 1, vmax: 1 },
  { label: 'Sportowy', hint: 'Tłumik środkowy out', price: 1500, accel: 1.03, vmax: 1.01 },
  { label: 'Prosta rura', hint: 'Sąsiedzi już dzwonią', price: 2400, accel: 1.06, vmax: 1.02 },
] as const;

export const DIFFERENTIAL_OPTIONS = [
  { label: 'Otwarty', hint: 'Fabryka: w poślizgu buksuje jedno koło', price: 0 },
  { label: 'Szpera', hint: 'Trakcja na wyjściu, drift pod kontrolą', price: 4200 },
  { label: 'Spaw', hint: 'Najłatwiejszy drift, ciasno skręca niechętnie', price: 350 },
] as const;

/** Same parts in the front axle: they pull the car out of a corner instead of pushing it sideways */
export const FWD_DIFFERENTIAL_OPTIONS = [
  DIFFERENTIAL_OPTIONS[0],
  { ...DIFFERENTIAL_OPTIONS[1], hint: 'Wyciąga przodem z zakrętu' },
  { ...DIFFERENTIAL_OPTIONS[2], hint: 'Ciągnie prosto, ciasno skręca niechętnie' },
] as const;

export const TIRE_COMPOUNDS = [
  { label: 'Seryjna', hint: 'Fabryczna mieszanka', price: 0, front: 1, rear: 1, breakaway: 1 },
  { label: 'Sport', hint: 'Półslick: trzyma się toru', price: 2200, front: 1.14, rear: 1.14, breakaway: 0.6 },
  { label: 'Drift', hint: 'Przód trzyma, tył puszcza', price: 900, front: 1.05, rear: 0.88, breakaway: 1.15 },
] as const;

/** Approximate engine power (KM) for the stats bar */
export const STOCK_POWER_HP: Partial<Record<ObjectKind, number>> = {
  mazda_mx5_nb: 140,
  mazda_mx5_na: 131,
  bmw_e46_coupe: 170,
  bmw_e46_compact: 143,
  subaru_forester_mk2: 125,
  nissan_cube: 110,
  bmw_f11_laweta: 258,
  trabant: 26,
  mini_cooper_2000: 116,
};

/** Fully tuned factory engine; what an engine swap adds on top of this mostly ends up as wheelspin */
const FULL_TUNE_ACCEL = 1.66;

function partsPower(t: CarTuning): number {
  return ENGINE_STAGES[t.engineStage].accel * EXHAUST_OPTIONS[t.exhaust].accel * (t.turbo ? TURBO_OPTION.accel : 1);
}

/** Pull and top speed of the fitted engine with its parts, relative to the factory car */
export function engineMultipliers(kind: ObjectKind, t: CarTuning): { accel: number; vmax: number } {
  const swap = swapPowerRatio(kind, t.engineSwap);
  const accel = partsPower(t) * Math.pow(swap, 0.6);
  return {
    accel: accel > FULL_TUNE_ACCEL ? FULL_TUNE_ACCEL + (accel - FULL_TUNE_ACCEL) * 0.2 : accel,
    vmax:
      ENGINE_STAGES[t.engineStage].vmax *
      EXHAUST_OPTIONS[t.exhaust].vmax *
      (t.turbo ? TURBO_OPTION.vmax : 1) *
      Math.pow(swap, 0.2),
  };
}

export function estimatePowerHp(kind: ObjectKind, t: CarTuning): number {
  const base = STOCK_POWER_HP[kind] ?? 120;
  return Math.round(base * swapPowerRatio(kind, t.engineSwap) * partsPower(t));
}

/** Workshop bill in PLN (just for fun) */
export function tuningPrice(kind: ObjectKind, t: CarTuning): number {
  let p = ENGINE_STAGES[t.engineStage].price + EXHAUST_OPTIONS[t.exhaust].price;
  p += fittedEngine(kind, t.engineSwap)?.price ?? 0;
  if (t.turbo) p += TURBO_OPTION.price;
  if (t.rideHeightMm !== 0) p += 2800; // gwintowane zawieszenie
  if (t.camberFrontDeg !== 0 || t.camberRearDeg !== 0) p += 450;
  if (t.toeFrontDeg !== 0 || t.toeRearDeg !== 0) p += 200;
  p += (t.spacerFrontMm + t.spacerRearMm) * 12;
  if (t.tireWidthDeltaMm !== 0 || t.tireProfileDelta !== 0 || t.rimDeltaIn !== 0) p += 2600;
  if (t.tireStretch) p += 300;
  const design = fittedDesign(t);
  if (design) p += design.price + RIM_COLORS[t.rimColor].price;
  // Factory rims get widened and re-drilled
  else if (t.rimWidthFrontIn || t.rimWidthRearIn || t.etFrontMm || t.etRearMm || t.lipFrontMm || t.lipRearMm) p += 1800;
  p += bodyKitPrice(t);
  p += DIFFERENTIAL_OPTIONS[t.differential].price + TIRE_COMPOUNDS[t.tireCompound].price;
  return p;
}

// ---------------------------------------------------------------------------
// Physics
// ---------------------------------------------------------------------------

/** Lateral grip effect of static camber (negative camber helps up to ~-3°, beyond that hurts) */
function camberGrip(deg: number): number {
  if (deg > 0) return 1 - 0.04 * deg;
  const neg = -deg;
  return 1 + 0.025 * Math.min(neg, 3) - 0.035 * Math.max(0, neg - 3.5);
}

/**
 * What the build is good at, 0 = grip (racing) .. 1 = drift. Only a locked axle pushes it past the middle:
 * without one no other part makes the car drift. Front-wheel drive always stays on the grip side.
 */
export function driftCharacter(base: CarDriftSpec, tuned: CarDriftSpec): number {
  const lock = base.drivetrain === 'FWD' ? 0 : DIFF_LOCK[tuned.differential ?? 0];
  const looseRear = tuned.frontGrip / tuned.rearGrip / (base.frontGrip / base.rearGrip) - 1;
  const breakaway = tuned.throttleOversteer / Math.max(base.throttleOversteer, 0.01) - 1;
  const grip = (tuned.frontGrip + tuned.rearGrip) / (base.frontGrip + base.rearGrip) - 1;
  const score = 0.3 + 0.32 * lock + 0.9 * looseRear + 0.35 * breakaway - 0.5 * grip;
  return clamp(score, 0.04, lock > 0 ? 0.97 : 0.42);
}

const driftSpecCache = new WeakMap<CarDriftSpec, Map<string, CarDriftSpec>>();

/**
 * Factory drift spec + tuning -> tuned drift spec (cheap; cached per tuning value).
 * Engine: acceleration & top speed. Tyres: grip & cornering stiffness, overall diameter = gearing.
 * Suspension: camber/toe/spacers -> grip & yaw response, ride height -> body roll & pitch.
 */
export function applyTuningToDriftSpec(
  base: CarDriftSpec,
  kind: ObjectKind,
  tuning: CarTuning | undefined
): CarDriftSpec {
  if (!tuning) return base;
  const key = `${kind}|${JSON.stringify(tuning)}`;
  let perBase = driftSpecCache.get(base);
  if (!perBase) {
    perBase = new Map();
    driftSpecCache.set(base, perBase);
  }
  const hit = perBase.get(key);
  if (hit) return hit;

  const t = tuning;
  const eng = engineMultipliers(kind, t);
  const aero = bodyKitAero(t);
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
  // Spacers and a lower ET widen the track the same way
  const trackFront = clamp(wheelTrackMm(t, true), -30, 70);
  const trackRear = clamp(wheelTrackMm(t, false), -30, 70);
  const trackGrip = (mm: number) => 1 + mm * 0.0015;
  const heightScale = clamp(1 + t.rideHeightMm / 200, 0.5, 1.4);
  const trackScale = 1 - (trackFront + trackRear) * 0.0015;
  const compound = TIRE_COMPOUNDS[t.tireCompound];
  const fwd = base.drivetrain === 'FWD';
  // A tilted tyre stands on its edge: good in corners, worse at putting power down
  const drivenCamber = Math.abs(fwd ? t.camberFrontDeg : t.camberRearDeg);

  const tuned: CarDriftSpec = {
    ...base,
    engineAccel: (base.engineAccel * eng.accel) / gearing,
    maxSpeedOutside: base.maxSpeedOutside * eng.vmax * gearing,
    // Power alone sets the outdoor top speed, so the longer gearing pays off as a slightly higher V-max
    aeroDrag: (base.aeroDrag * aero.drag) / gearing,
    downforceFront: aero.frontDown,
    downforceRear: aero.rearDown,
    maxReverseSpeed: base.maxReverseSpeed,
    frontGrip: base.frontGrip * widthGrip * stretchGrip(stretchFront) * compound.front * camberGrip(t.camberFrontDeg) * trackGrip(trackFront),
    // Rear toe-in calms the rear, toe-out makes it nervous
    rearGrip:
      base.rearGrip *
      widthGrip *
      stretchGrip(stretchRear) *
      compound.rear *
      camberGrip(t.camberRearDeg) *
      trackGrip(trackRear) *
      (1 + 0.02 * t.toeRearDeg),
    differential: t.differential,
    throttleOversteer: base.throttleOversteer * compound.breakaway,
    traction: widthGrip * stretchGrip(fwd ? stretchFront : stretchRear) * (fwd ? compound.front : compound.rear) * (1 - 0.02 * Math.max(0, drivenCamber - 1.5)),
    cgScale: (base.cgScale ?? 1) * clamp(1 + t.rideHeightMm / 500, 0.8, 1.15),
    trackScale: 1 + (trackFront + trackRear) * 0.0006,
    // Wider front track clears the arches at full lock
    maxSteerDrift: base.maxSteerDrift * (1 + 0.004 * trackFront),
    // Every bit of brake force goes through the same rubber
    brakeDecel: base.brakeDecel * widthGrip * stretchGrip((stretchFront + stretchRear) / 2) * ((compound.front + compound.rear) / 2),
    frontStiffness: base.frontStiffness * stiff * stretchStiff(stretchFront),
    rearStiffness: base.rearStiffness * stiff * stretchStiff(stretchRear),
    // Front toe-out = sharper turn-in (lower yaw inertia)
    inertiaFactor: base.inertiaFactor * clamp(1 + 0.03 * t.toeFrontDeg, 0.85, 1.15),
    rollFactor: base.rollFactor * heightScale * trackScale,
    pitchFactor: base.pitchFactor * heightScale,
    // Coilovers: a lowered car rides on stiffer, shorter springs (bump stops come sooner)
    suspFreqHz: base.suspFreqHz * clamp(1 - t.rideHeightMm / 300, 0.85, 1.3),
    suspTravel: base.suspTravel * clamp(1 + t.rideHeightMm / 200, 0.6, 1.3),
  };
  perBase.set(key, tuned);
  return tuned;
}
