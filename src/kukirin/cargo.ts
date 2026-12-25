import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { earn } from '../economy/wallet';
import { onArrest } from '../police/police';

/**
 * Riders and scooters loaded into a car, until they are handed over. By the car's id, and only for as long as the page
 * is open: a rider would not wait until tomorrow anyway.
 */
export const MAX_RIDERS = 2;
export const MAX_SCOOTERS = 3;

export interface Load {
  /** When each of them was run over (performance.now) */
  riders: readonly number[];
  /** What each scooter is worth (zł) */
  scooters: readonly number[];
}
const EMPTY: Load = { riders: [], scooters: [] };

const loads = new Map<string, Load>();
const listeners = new Set<() => void>();
function put(carId: string, load: Load): void {
  if (load.riders.length || load.scooters.length) loads.set(carId, load);
  else loads.delete(carId);
  listeners.forEach((fn) => fn());
}
export const loadOf = (carId: string | null): Load => (carId !== null && loads.get(carId)) || EMPTY;
export const useLoad = (carId: string | null): Load =>
  useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => loadOf(carId));

const round = (sum: number): number => Math.round(sum / 10) * 10;
const between = (v: number, from: number, to: number): number => Math.max(0, Math.min(1, (v - from) / (to - from)));

const [RIDER_MOST, RIDER_LEAST, RIDER_S] = [600, 300, 300];
/** The sooner he gets there, the more the ward pays (zł) */
export const riderPay = (hitAt: number): number => round(RIDER_MOST - (RIDER_MOST - RIDER_LEAST) * between((performance.now() - hitAt) / 1000, 0, RIDER_S));
const [SCOOTER_MOST, SCOOTER_LEAST] = [250, 100];
/** The harder it was hit (m/s), the less is left of it (zł) */
export const scooterWorth = (speed: number): number => round(SCOOTER_MOST - (SCOOTER_MOST - SCOOTER_LEAST) * between(speed, 8, 28));

export const ridersPay = (load: Load): number => load.riders.reduce((sum, at) => sum + riderPay(at), 0);
export const scootersPay = (load: Load): number => load.scooters.reduce((sum, n) => sum + n, 0);

export function addRider(carId: string, hitAt: number): boolean {
  const load = loadOf(carId);
  if (load.riders.length >= MAX_RIDERS) return false;
  put(carId, { ...load, riders: [...load.riders, hitAt] });
  return true;
}
export function addScooter(carId: string, worth: number): boolean {
  const load = loadOf(carId);
  if (load.scooters.length >= MAX_SCOOTERS) return false;
  put(carId, { ...load, scooters: [...load.scooters, worth] });
  return true;
}

export function handOverRiders(carId: string): void {
  const load = loadOf(carId);
  if (!load.riders.length) return;
  const pay = ridersPay(load);
  put(carId, { ...load, riders: [] });
  earn(pay, `SOR: ${load.riders.length === 1 ? 'kukiriniarz' : `kukiriniarze, ${load.riders.length} szt.`}`);
}
export function sellScooters(carId: string): void {
  const load = loadOf(carId);
  if (!load.scooters.length) return;
  const pay = scootersPay(load);
  put(carId, { ...load, scooters: [] });
  earn(pay, `Hulajnogi: ${load.scooters.length} szt.`);
}

onArrest(() => {
  if (!loads.size) return;
  loads.clear();
  listeners.forEach((fn) => fn());
  showCityNotice('Policja zabrała kukiriniarzy i hulajnogi');
});
