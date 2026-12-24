import type { SceneObject } from '../types';
import { DAMAGE_PART_DEFS, getCarDamage, PAPERS, removeCat, setPapers, startOilLeak, wearParts } from '../utils/carDamage';
import { FAULT } from './past';

/**
 * The faults of a bought car are saved with it; what they do lives in carDamage.ts, which forgets everything on a
 * reload. Here the one becomes the other, and a fault that was repaired is struck off the car.
 */

/** Below new, but nothing hangs yet: the next hard knock takes the part off */
const FILLED = 0.45;
/** Parts under the filler: what a crash from that side wears most */
const partsOf = (zone: number): number[] => DAMAGE_PART_DEFS.flatMap((d, i) => (d.sensitivity[zone] > 0.3 ? [i] : []));
const FRONT = partsOf(0);
const REAR = partsOf(1);

function apply({ id, kind, past }: SceneObject): void {
  const has = (bit: number): boolean => (past!.faults & bit) !== 0;
  if (has(FAULT.front)) wearParts(id, kind, FRONT, FILLED);
  if (has(FAULT.rear)) wearParts(id, kind, REAR, FILLED);
  if (has(FAULT.noCat)) removeCat(id, kind);
  if (has(FAULT.oil)) startOilLeak(id, kind);
  if (has(FAULT.papers)) setPapers(id, kind, PAPERS.taken);
}

/** Faults of the car as it is now. Changes only when one has been repaired */
function left(car: SceneObject): number {
  const state = getCarDamage(car.id, car.kind);
  const whole = (parts: number[]): boolean => parts.every((i) => state.health[i] >= 1);
  let { faults } = car.past!;
  if (whole(FRONT)) faults &= ~FAULT.front;
  if (whole(REAR)) faults &= ~FAULT.rear;
  if (!state.noCat) faults &= ~FAULT.noCat;
  if (!state.oilLeak) faults &= ~FAULT.oil;
  if (state.papers !== PAPERS.taken) faults &= ~FAULT.papers;
  return faults;
}

/** Called now and then. Returns the cars that have been repaired, with what is left of their faults */
export function syncPasts(objects: readonly SceneObject[]): Map<string, number> {
  const repaired = new Map<string, number>();
  for (const car of objects) {
    if (!car.past?.faults) continue;
    const state = getCarDamage(car.id, car.kind);
    if (!state.pastApplied) {
      apply(car);
      state.pastApplied = true;
      continue;
    }
    const faults = left(car);
    if (faults !== car.past.faults) repaired.set(car.id, faults);
  }
  return repaired;
}
