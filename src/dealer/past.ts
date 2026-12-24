import type { CarPast, SceneObject } from '../types';

/**
 * What is wrong with a car from the used-car lot, and what was. Saved with the layout as bits, so only ever append.
 * A leaf module: sanitizeLayout and the police read it.
 */
export const FAULT = {
  /** Filler over a crash at the front / the rear */
  front: 1, rear: 2,
  noCat: 4, oil: 8, papers: 16, stolen: 32,
} as const;
export const FAULTS: readonly number[] = Object.values(FAULT);
const ALL = 63;
const MOST_PAID = 1e7;

/** Turns untrusted data into a car's past, or undefined */
export function sanitizePast(v: unknown): CarPast | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { faults, history, paid } = v as Record<string, unknown>;
  if (![faults, history, paid].every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return { faults: (faults as number) & ALL, history: (history as number) & ALL, paid: Math.round(Math.min(MOST_PAID, Math.max(0, paid as number))) };
}
export const samePast = (a?: CarPast, b?: CarPast): boolean =>
  a === b || (!!a && !!b && a.faults === b.faults && a.history === b.history && a.paid === b.paid);

/** Bought on the lot, but wanted by the police. Cars stolen by the player are told by their id: economy/theft.ts */
export const isHot = (car: SceneObject | null | undefined): boolean => !!car?.past && (car.past.faults & FAULT.stolen) !== 0;

/** The lot's car out on a test drive: goes back to it */
const TEST = 'proba-';
export const testCarId = (offerId: string): string => `${TEST}${offerId}-${Date.now()}`;
export const isTestCar = (carId: string): boolean => carId.startsWith(TEST);
/** Since when (Date.now()) */
export const testedSince = (carId: string): number => Number(carId.slice(carId.lastIndexOf('-') + 1));
const BOUGHT = 'komis-';
export const boughtCarId = (offerId: string): string => `${BOUGHT}${offerId}`;
/** The offer a car in the layout came from, '' = none */
export const offerOf = (carId: string): string =>
  carId.startsWith(BOUGHT) ? carId.slice(BOUGHT.length) : isTestCar(carId) ? carId.slice(TEST.length, carId.lastIndexOf('-')) : '';
