import type { ObjectKind } from '../types';
import { flattenTires, peekCarDamage, repairCar } from './carDamage';

/**
 * Punctured tyres. The flat wheels are part of the car's damage (carDamage.ts), so every repair fixes
 * them and damageSync.ts sends them to the other players. Bit i = wheel i: FL, FR, RL, RR.
 * Handling: `applyFlatTires` in driftPhysics.ts. Looks: flatTirePose.ts. Sound: CarAudio.tsx.
 */

let driven: { id: string; kind: ObjectKind } | null = null;

/** Driving loop, every frame: which car the local player drives. Returns its flat wheels */
export function trackDrivenTires(id: string, kind: ObjectKind): number {
  if (driven?.id !== id || driven.kind !== kind) driven = { id, kind };
  return flatTiresOf(id);
}

/** The local player got out (or changed cars) */
export function forgetDrivenTires(): void {
  driven = null;
}

/** Flat wheels of any car, 0 = all fine */
export function flatTiresOf(carId: string): number {
  return peekCarDamage(carId)?.flatTires ?? 0;
}

/**
 * Puncture tyres of the car the local player drives: 0 = front left, 1 = front right, 2 = rear left,
 * 3 = rear right. Already flat ones stay as they are; without a driven car nothing happens.
 */
export function punctureTires(wheels: readonly number[]): void {
  if (!driven) return;
  let mask = 0;
  for (const w of wheels) if (w === 0 || w === 1 || w === 2 || w === 3) mask |= 1 << w;
  flattenTires(driven.id, driven.kind, mask);
}

const WHEEL_NAMES = ['lewy przód', 'prawy przód', 'lewy tył', 'prawy tył'];

/** HUD text, null = all tyres fine */
export function flatTiresLabel(mask: number): string | null {
  const flat = WHEEL_NAMES.filter((_, i) => mask & (1 << i));
  if (flat.length === 0) return null;
  return flat.length === 1 ? `Przebita opona: ${flat[0]}` : `Przebite opony: ${flat.length}`;
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  /** Tests from the console: __tires.puncture([0, 2]), __tires.state(), __tires.repair() */
  (window as unknown as Record<string, unknown>).__tires = {
    puncture: punctureTires,
    state: (carId = driven?.id) => (carId ? { carId, flat: [0, 1, 2, 3].filter((i) => flatTiresOf(carId) & (1 << i)) } : null),
    repair: () => { if (driven) repairCar(driven.id); },
  };
}
