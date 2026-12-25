import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';

/** Cruise control of the car we drive: holds the speed it had, until the driver brakes. It only gives gas, never brakes */

export const CRUISE_KEY = 'KeyG';
/** Slowest speed it holds (m/s) */
const SLOWEST = 20 / 3.6;

let target: number | null = null;
let asked = false;
/** Gas needed to hold the speed against the drag, learnt on the way */
let hold = 0;
const listeners = new Set<() => void>();

function set(next: number | null): void {
  if (next === target) return;
  target = next;
  hold = 0.2;
  listeners.forEach((fn) => fn());
}

/** On at the speed of the next frame, or off */
export function toggleCruise(): void { asked = !asked; }
export function clearCruise(): void { asked = false; set(null); }

/** Every frame: the gas to give, at least what the driver gives. More gas overtakes, then it is back at its speed */
export function stepCruise(speed: number, throttle: number, stopping: boolean, dt: number): number {
  if (asked) {
    asked = false;
    if (target !== null) set(null);
    else if (speed < SLOWEST) showCityNotice('Tempomat działa od 20 km/h');
    else if (!stopping) set(speed);
  }
  if (target === null) return throttle;
  // Braked, or something stopped the car: a crash, no fuel, a steep hill
  if (stopping || speed < target * 0.55) { set(null); return throttle; }
  const off = target - speed;
  if (throttle === 0) hold = Math.max(0, Math.min(1, hold + off * 0.15 * dt));
  return Math.max(throttle, Math.max(0, Math.min(1, hold + off * 0.4)));
}

/** Speed it holds (km/h), null = off */
export function useCruise(): number | null {
  return useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    () => (target === null ? null : Math.round(target * 3.6)),
  );
}
