import { CarTuning, DEFAULT_TUNING } from './carTuning';
import { DEFAULT_SETUP, SETUP_KEYS } from './carSetup';
import type { DrivetrainType } from './driftPhysics';

/**
 * Whole setups at one press: ready ones and the player's own, kept on this device. A setup holds what a
 * mechanic sets with a wrench plus the parts it cannot work without; looks, engine and tyre sizes stay.
 */
const ALIGNMENT = ['springRate', 'camberFrontDeg', 'camberRearDeg', 'toeFrontDeg', 'toeRearDeg', 'differential', 'tireCompound'] as const;
const KEYS: ReadonlyArray<keyof CarTuning> = [...ALIGNMENT, ...SETUP_KEYS];

export type Setup = Partial<CarTuning>;

export interface ReadySetup {
  id: string;
  label: string;
  hint: string;
  build: (drivetrain: DrivetrainType) => Setup;
}

const FACTORY: Setup = { ...Object.fromEntries(ALIGNMENT.map((k) => [k, DEFAULT_TUNING[k]])), ...DEFAULT_SETUP };

export const READY_SETUPS: readonly ReadySetup[] = [
  {
    id: 'grip',
    label: 'Grip',
    hint: 'Na czas: równo trzyma i mocno hamuje',
    build: () => ({
      ...FACTORY, differential: 1, tireCompound: 1, gearbox: 1, finalDrive: 4,
      springRate: 30, springRateRear: 20, arbFront: 1, bumpFront: 1, bumpRear: 1, reboundFront: 2, reboundRear: 1,
      camberFrontDeg: -3, camberRearDeg: -2, toeRearDeg: 0.5, casterDeg: 1, ackermann: -20,
      pressureFront: -0.4, pressureRear: -0.4, brakeForce: 10, brakeBias: 1, diffAccel: 60, diffDecel: 40,
    }),
  },
  {
    id: 'drift',
    label: 'Drift',
    hint: 'Zapięta szpera, śliski tył, mocny ręczny',
    build: (drive) => ({
      ...FACTORY, differential: 1, tireCompound: 2, gearbox: 1, finalDrive: 8,
      springRate: 30, springRateRear: 30, arbFront: 1, arbRear: 1, bumpRear: 1, reboundRear: 2,
      // Much more lock makes a full key of counter-steer straighten the car at once
      camberFrontDeg: -3, camberRearDeg: -0.5, steerAngleDeg: 4, casterDeg: 2,
      pressureRear: 0.6, handbrakeForce: 30, diffAccel: 100, diffDecel: 70, diffPreload: 120,
      awdSplit: drive === 'AWD' ? 5 : 0,
    }),
  },
  {
    id: 'sprint',
    label: 'Sprint',
    hint: 'Start na prostej, krótkie biegi',
    build: (drive) => ({
      ...FACTORY, differential: 1, tireCompound: 1, gearbox: 2, finalDrive: 6, gear1: -6, gear2: -2,
      springRate: drive === 'FWD' ? 0 : -10, springRateRear: drive === 'FWD' ? 0 : -20, bumpRear: -2, reboundFront: -2,
      pressureFront: drive === 'RWD' ? 0 : -0.4, pressureRear: drive === 'FWD' ? 0 : -0.4,
      diffAccel: 100, diffDecel: 20, diffPreload: 100,
    }),
  },
];

/** The part of a car's tuning that a setup holds */
export function setupOf(t: CarTuning): Setup {
  return Object.fromEntries(KEYS.map((k) => [k, t[k]]));
}

export function hasSetup(t: CarTuning, setup: Setup): boolean {
  return KEYS.every((k) => setup[k] === undefined || setup[k] === t[k]);
}

export interface SavedSetup {
  name: string;
  setup: Setup;
}

const STORAGE_KEY = 'planer_hali_setups_v1';
export const MAX_SETUPS = 12;
export const SETUP_NAME_MAX = 20;

export function loadSetups(): SavedSetup[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((s): s is SavedSetup => Boolean(s) && typeof s.name === 'string' && Boolean(s.setup) && typeof s.setup === 'object')
      .slice(0, MAX_SETUPS)
      // Only our fields; the values are checked when the setup goes onto a car (patchTuning)
      .map((s) => ({ name: s.name.slice(0, SETUP_NAME_MAX), setup: Object.fromEntries(KEYS.filter((k) => k in s.setup).map((k) => [k, s.setup[k]])) }));
  } catch {
    return [];
  }
}

/** Returns false when the browser refuses to keep it (private mode, full storage) */
export function storeSetups(list: readonly SavedSetup[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
