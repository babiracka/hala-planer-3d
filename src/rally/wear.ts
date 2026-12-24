import { flattenTires, peekCarDamage, repairNeed, subscribeCarDamage } from '../utils/carDamage';
import type { CarDriftSpec } from '../utils/driftPhysics';

/**
 * In a rally of several stages damage stays on the car and is felt: that is what makes the choice in the service
 * zone. Outside of one crashes only change the looks, as ever.
 */

/** Our car, from the first signal of such a rally to its end */
let rallyCar: string | null = null;
export const isRallyCar = (carId: string): boolean => rallyCar === carId;

/** Damage of a zone (one unit is a hit at some 38 km/h) that takes all it can take */
const RUINED = 4;
const POWER_LOST = 0.4;
const OIL_LOST = 0.12;
const GRIP_LOST = 0.16;
/** A single hit this hard also costs a tyre (some 35 km/h) */
const TIRE_HIT = 0.75;

const share = (damage: number): number => Math.min(1, damage / RUINED);
/** What the car has lost so far, for the driving and for the service (0..1) */
export function wearOf(carId: string): { power: number; grip: number } {
  return {
    power: POWER_LOST * share(repairNeed(carId, 'front')) + OIL_LOST * repairNeed(carId, 'oil'),
    grip: GRIP_LOST * share(repairNeed(carId, 'suspension')),
  };
}

let worn: { from: CarDriftSpec; power: number; grip: number; spec: CarDriftSpec } | null = null;
/** Driving loop: the car as it is after its crashes */
export function wornSpec(spec: CarDriftSpec, carId: string): CarDriftSpec {
  if (rallyCar !== carId) return spec;
  const { power, grip } = wearOf(carId);
  if (!power && !grip) return spec;
  if (worn?.from !== spec || worn.power !== power || worn.grip !== grip) {
    worn = { from: spec, power, grip, spec: {
      ...spec, engineAccel: spec.engineAccel * (1 - power), frontGrip: spec.frontGrip * (1 - grip), rearGrip: spec.rearGrip * (1 - grip),
    } };
  }
  return worn.spec;
}

let zones: number[] = [];
const zonesNow = (): number[] => Array.from((rallyCar && peekCarDamage(rallyCar)?.zoneDamage) || [0, 0, 0, 0]);
/** The wheel nearest to a hard hit loses its air */
function watchHits(): void {
  const now = zonesNow();
  const [front, rear, left, right] = now.map((z, i) => z - (zones[i] ?? 0));
  zones = now;
  const car = rallyCar && peekCarDamage(rallyCar);
  if (!car || Math.max(front, rear, left, right) < TIRE_HIT) return;
  // FL, FR, RL, RR
  flattenTires(rallyCar!, car.kind, 1 << ((rear > front ? 2 : 0) + (right > left ? 1 : 0)));
}

let stop: (() => void) | null = null;
export function setRallyCar(carId: string | null): void {
  if (carId === rallyCar) return;
  rallyCar = carId;
  stop?.();
  zones = zonesNow();
  stop = carId ? subscribeCarDamage(watchHits) : null;
}
