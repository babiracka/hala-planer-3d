import { useSyncExternalStore } from 'react';
import { isKartKind, type ObjectKind } from '../types';
import type { CarDriftSpec } from './driftPhysics';

/**
 * Brake temperature of every car on the road, a rough model: the speed a braking car loses becomes heat, the wind takes
 * it away. Hot discs glow (BrakeGlow.tsx), and those of the car driven here brake worse until they cool down.
 * Other players send nothing extra: their speed and brake lights are enough.
 */
export interface BrakeHeat {
  /** °C */
  front: number;
  rear: number;
  /** Speed (m/s) a moment ago */
  lagged: number;
  /** Already worked out in this frame */
  fresh: boolean;
}

const COLD = 20;
/** Discs start to glow, and glow at their brightest */
export const GLOW_FROM = 340;
export const GLOW_FULL = 800;
/** Brakes start to fade, and are at their worst with this share of the force gone */
const FADE_FROM = 500;
const FADE_FULL = 800;
const MOST_FADE = 0.5;
const HOTTEST = 900;
/** °C per J/kg of the car: one full stop from 180 km/h warms the front discs by about 500 °C */
const HEATING = 0.4;
/** The rear brakes do less of the work */
const REAR_SHARE = 0.6;
/** Cooling (1/s): standing still, and what every m/s adds */
const COOLING = 0.012;
const WIND_COOLING = 0.0011;
/** How fast `lagged` follows the speed (1/s): smooths over network packets */
const FOLLOW = 8;
/** Holding the speed downhill or with the gas on heats the brakes as well (m/s²) */
const HELD_DECEL = 1.5;
/** No road car brakes harder; above it something else stopped it */
const MAX_DECEL = 16;

const cars = new Map<string, BrakeHeat>();
export const hotBrakes: ReadonlyMap<string, BrakeHeat> = cars;

/** Once a frame for a car that moves; `pedal` 0..1 */
export function stepBrakes(carId: string, speed: number, pedal: number, dt: number): void {
  let b = cars.get(carId);
  if (!b) {
    if (pedal <= 0) return;
    cars.set(carId, (b = { front: COLD, rear: COLD, lagged: speed, fresh: false }));
  }
  const slowing = Math.max(0, b.lagged - speed) * FOLLOW;
  b.lagged += (speed - b.lagged) * (1 - Math.exp(-FOLLOW * dt));
  const rise = pedal > 0 ? HEATING * Math.min(pedal * MAX_DECEL, slowing + HELD_DECEL) * speed * dt : 0;
  const keep = Math.exp(-(COOLING + WIND_COOLING * speed) * dt);
  b.front = Math.min(HOTTEST, COLD + (b.front - COLD) * keep + rise);
  b.rear = Math.min(HOTTEST, COLD + (b.rear - COLD) * keep + rise * REAR_SHARE);
  b.fresh = true;
}

/** End of a frame: cars nobody drives cool down where they stand, cold ones are forgotten */
export function coolParkedBrakes(dt: number): void {
  cars.forEach((b, id) => {
    if (b.fresh) { b.fresh = false; return; }
    stepBrakes(id, 0, 0, dt);
    b.fresh = false;
    if (b.front < COLD + 5) cars.delete(id);
  });
}

const fadeOf = (b: BrakeHeat): number => MOST_FADE * Math.max(0, Math.min(1, (b.front - FADE_FROM) / (FADE_FULL - FADE_FROM)));

/** Driving loop: the car with its brakes as hot as they are. Karts are left alone */
export function fadedSpec(spec: CarDriftSpec, carId: string, kind: ObjectKind): CarDriftSpec {
  const b = isKartKind(kind) ? undefined : cars.get(carId);
  const fade = b ? fadeOf(b) : 0;
  return fade > 0 ? { ...spec, brakeDecel: spec.brakeDecel * (1 - fade) } : spec;
}

// --- HUD of the car driven here ---

let shown: number | null = null;
const listeners = new Set<() => void>();

/** Every frame with the car driven here */
export function publishBrakeHeat(carId: string, kind: ObjectKind): void {
  const b = isKartKind(kind) ? undefined : cars.get(carId);
  const next = b && b.front > FADE_FROM ? Math.round(b.front / 10) * 10 : null;
  if (next === shown) return;
  shown = next;
  listeners.forEach((fn) => fn());
}

/** Temperature (°C) of brakes that fade, null = they are fine */
export function useBrakeHeat(): number | null {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => shown);
}

if (import.meta.env.DEV) (window as unknown as { __brakes?: unknown }).__brakes = cars;
