import type { ObjectKind } from '../types';
import type { CarTuning, NumericRange } from './carTuning';
import { isTurbocharged } from './intakes';

/**
 * Fine setup of the car (springs per axle, dampers, steering, pressures, brakes, gears, locking of the
 * differential). The idea of the list comes from CarX, the numbers are matched to our cheap physics.
 * Every default drives exactly like the car without the field.
 */
export interface SetupFields {
  /** Rear springs (% of the factory rate); the front ones are `springRate` */
  springRateRear: number;
  /** Anti-roll bars, -5 soft .. +5 stiff. `rollBalance` is worked out from them, for older versions of the game */
  arbFront: number;
  arbRear: number;
  /** Dampers, -5 soft .. +5 stiff: bump = the wheel goes up, rebound = it comes back */
  bumpFront: number;
  bumpRear: number;
  reboundFront: number;
  reboundRear: number;
  /** Full lock compared with the factory (deg) */
  steerAngleDeg: number;
  casterDeg: number;
  /** -100 inner wheel turns less than the factory one .. +100 more */
  ackermann: number;
  /** Pressure compared with the factory (bar) */
  pressureFront: number;
  pressureRear: number;
  /** % of the factory force; balance: + = more on the front */
  brakeForce: number;
  brakeBias: number;
  handbrakeForce: number;
  /** 0 factory, 1 sport (final drive), 2 racing (every gear) */
  gearbox: 0 | 1 | 2;
  /** % shorter (+) or longer (-) than the factory gearing */
  finalDrive: number;
  gear1: number;
  gear2: number;
  gear3: number;
  gear4: number;
  gear5: number;
  gear6: number;
  gear7: number;
  gear8: number;
  /** Limited slip: locking on the gas and off it (%), preload (Nm) */
  diffAccel: number;
  diffDecel: number;
  diffPreload: number;
  /** AWD: torque moved to the rear (+) or front (-), percentage points */
  awdSplit: number;
  /** Turbo pressure compared with the map (bar) */
  boost: number;
  /** Rev limit compared with the map (rpm) */
  revLimit: number;
}

export const DEFAULT_SETUP: Readonly<SetupFields> = Object.freeze({
  springRateRear: 0,
  arbFront: 0,
  arbRear: 0,
  bumpFront: 0,
  bumpRear: 0,
  reboundFront: 0,
  reboundRear: 0,
  steerAngleDeg: 0,
  casterDeg: 0,
  ackermann: 0,
  pressureFront: 0,
  pressureRear: 0,
  brakeForce: 0,
  brakeBias: 0,
  handbrakeForce: 0,
  gearbox: 0,
  finalDrive: 0,
  gear1: 0,
  gear2: 0,
  gear3: 0,
  gear4: 0,
  gear5: 0,
  gear6: 0,
  gear7: 0,
  gear8: 0,
  diffAccel: 75,
  diffDecel: 50,
  diffPreload: 60,
  awdSplit: 0,
  boost: 0,
  revLimit: 0,
});

const CLICKS: NumericRange = { min: -5, max: 5, step: 1 };
const GEAR: NumericRange = { min: -20, max: 20, step: 2 };
const PRESSURE: NumericRange = { min: -1, max: 1.5, step: 0.1 };

export const SETUP_LIMITS: Record<keyof SetupFields, NumericRange> = {
  springRateRear: { min: -40, max: 80, step: 10 },
  arbFront: CLICKS,
  arbRear: CLICKS,
  bumpFront: CLICKS,
  bumpRear: CLICKS,
  reboundFront: CLICKS,
  reboundRear: CLICKS,
  steerAngleDeg: { min: -10, max: 18, step: 1 },
  casterDeg: { min: -3, max: 4, step: 0.5 },
  ackermann: { min: -100, max: 100, step: 10 },
  pressureFront: PRESSURE,
  pressureRear: PRESSURE,
  brakeForce: { min: -30, max: 30, step: 5 },
  brakeBias: { min: -15, max: 15, step: 1 },
  handbrakeForce: { min: -50, max: 50, step: 10 },
  gearbox: { min: 0, max: 2, step: 1 },
  finalDrive: { min: -25, max: 30, step: 1 },
  gear1: GEAR,
  gear2: GEAR,
  gear3: GEAR,
  gear4: GEAR,
  gear5: GEAR,
  gear6: GEAR,
  gear7: GEAR,
  gear8: GEAR,
  diffAccel: { min: 30, max: 100, step: 5 },
  diffDecel: { min: 0, max: 100, step: 10 },
  diffPreload: { min: 0, max: 200, step: 20 },
  awdSplit: { min: -30, max: 30, step: 5 },
  boost: { min: -0.4, max: 0.6, step: 0.1 },
  revLimit: { min: -1000, max: 1000, step: 100 },
};

/** Order in the share-link tuple (append only, never reorder) */
export const SETUP_KEYS = Object.keys(DEFAULT_SETUP) as Array<keyof SetupFields>;

export const GEAR_KEYS = ['gear1', 'gear2', 'gear3', 'gear4', 'gear5', 'gear6', 'gear7', 'gear8'] as const;

export const GEARBOX_OPTIONS = [
  { label: 'Seryjna', hint: 'Fabryczne przełożenia', price: 0, shift: 1 },
  { label: 'Sportowa', hint: 'Regulowane przełożenie główne, szybsza zmiana', price: 4800, shift: 0.7 },
  { label: 'Wyścigowa', hint: 'Regulowany każdy bieg, najszybsza zmiana', price: 12500, shift: 0.4 },
] as const;

/** Older saves have one value for both axles */
export function migrateSetup(raw: Record<string, unknown>): Record<string, unknown> {
  const out = { ...raw };
  if (typeof out.springRateRear !== 'number') out.springRateRear = out.springRate;
  if (typeof out.arbFront !== 'number' && typeof out.arbRear !== 'number' && typeof out.rollBalance === 'number') {
    out.arbFront = out.rollBalance;
    out.arbRear = -out.rollBalance;
  }
  return out;
}

/** Turbo pressure really used: nothing to turn up without a turbo */
export function fittedBoost(kind: ObjectKind, t: CarTuning): number {
  return isTurbocharged(kind, t.engineSwap, t.intake) ? t.boost : 0;
}

/** The factory control unit has a fixed limit */
export function fittedRevLimit(t: { engineStage?: number; revLimit?: number }): number {
  return t.engineStage ? t.revLimit ?? 0 : 0;
}

/** How much shorter (> 1) a gear is than the factory one */
export function gearShortening(t: CarTuning | undefined, index: number): number {
  if (!t || t.gearbox === 0) return 1;
  const own = t.gearbox === 2 ? t[GEAR_KEYS[Math.min(index, GEAR_KEYS.length - 1)]] : 0;
  return (1 + t.finalDrive / 100) * (1 + own / 100);
}

/** Cornering grip from pressure: a little less air than the factory grips best, a hard tyre slides */
export function pressureGrip(bar: number): number {
  return 1 - 0.05 * bar - 0.05 * bar * bar;
}

export const pressureStiffness = (bar: number): number => 1 + 0.12 * bar;

/** Soft tyres roll harder (m/s^2) */
export const pressureDrag = (t: SetupFields): number => 0.06 * (Math.max(0, -t.pressureFront) + Math.max(0, -t.pressureRear));

/** Braking force that is left: more than the tyres take only locks them, a wrong balance wastes one axle */
export function brakeSetup(t: SetupFields): { power: number; frontLoss: number; rearLoss: number } {
  const force = t.brakeForce / 100;
  const bias = t.brakeBias / 100;
  const over = Math.max(0, force);
  return {
    power: (1 + (force > 0 ? 0.35 * force : force)) * (1 - 4 * bias * bias),
    frontLoss: Math.max(0, 1.4 * bias + 0.4 * over),
    rearLoss: Math.max(0, -1.8 * bias + 0.3 * over),
  };
}

/** Damper clicks of one axle, both directions together */
export const damping = (t: SetupFields, front: boolean): number =>
  front ? (t.bumpFront + t.reboundFront) / 2 : (t.bumpRear + t.reboundRear) / 2;
