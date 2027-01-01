import { cars, DOOR_REACH, trafficClock, type TrafficCar } from '../traffic/trafficSim';
import { nearestStation, STATIONS, type Station } from '../fuel/stations';
import { playerLevel } from '../city/level';
import { isOnSite } from '../city/bounds';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { carConditionPercent } from '../utils/carDamage';
import { STOCK_POWER_HP } from '../utils/carTuning';

/**
 * Cars taken from the traffic, and the fence who buys them. A stolen car is an ordinary one that can be told by its
 * id: that is saved and shared with the room as it is, and tells the others which car of the traffic is gone.
 */

/** Models of the traffic (their place in trafficFleet.ts) that can be driven. The others are lorries, buses, cars without a
 *  model of their own, the F11 (it comes with a trailer) and the E92 (700 hp: too much money for such a common car) */
const DRIVABLE: Readonly<Record<number, ObjectKind>> = {
  0: 'vw_golf_8', 1: 'smart_fortwo', 2: 'toyota_corolla', 3: 'audi_a6_c8', 4: 'audi_s4_avant', 5: 'mercedes_e63', 6: 'tesla_model_y',
  7: 'porsche_panamera', 8: 'porsche_911_targa', 9: 'audi_r8', 10: 'audi_q5', 11: 'toyota_land_cruiser_200', 12: 'fiat_ducato',
  14: 'audi_a4_2019', 15: 'hyundai_elantra', 16: 'fiat_toro', 17: 'toyota_avalon', 18: 'toyota_supra', 19: 'mercedes_s_w223',
  20: 'mercedes_g63', 21: 'tesla_model_s', 22: 'audi_rs6_policja', 23: 'mercedes_sprinter_policja', 29: 'audi_a4_2019', 49: 'dodge_charger_policja',
  60: 'vw_golf_4_tdi', 61: 'bmw_e46_sedan', 62: 'bmw_m3_e36', 63: 'bmw_m5_e60', 65: 'bmw_m140i', 67: 'peugeot_206_gti', 68: 'peugeot_106_rallye',
  69: 'renault_clio_williams', 70: 'honda_civic_ek9', 71: 'honda_civic_fn2', 72: 'mazdaspeed3_bl', 73: 'mazda3_bp', 74: 'toyota_rav4',
  75: 'toyota_corolla_ae82', 76: 'saab_93_aero', 77: 'subaru_forester_mk2', 78: 'subaru_impreza_gg', 79: 'mitsubishi_evo_x', 80: 'mini_cooper_2000',
  81: 'lexus_is200', 82: 'lada_riva', 83: 'trabant', 84: 'nissan_sentra_b12', 85: 'range_rover_p38', 86: 'mazda_mx5_nb',
};

const PREFIX = 'stolen-';
export const isStolen = (carId: string): boolean => carId.startsWith(PREFIX);
export const stolenId = (key: number): string => `${PREFIX}${key}-${Date.now()}`;
/** The car of the traffic it was; null = not a stolen one */
export function stolenKey(carId: string): number | null {
  const key = isStolen(carId) ? Number(carId.split('-')[1]) : NaN;
  return Number.isInteger(key) ? key : null;
}
/** Stolen after this moment on the clock of the room? */
export const stolenSince = (carId: string, time: number): boolean =>
  isStolen(carId) && Number(carId.split('-')[2]) / 1000 >= time - (trafficClock() - Date.now() / 1000);
/** Left somewhere long ago: goes when the next one is stolen, or they would pile up in the layout */
const ABANDONED_MS = 10 * 60_000;
export const isAbandoned = (o: SceneObject): boolean =>
  isStolen(o.id) && !isOnSite(o.x, o.z) && Date.now() - Number(o.id.split('-')[2]) > ABANDONED_MS;

/** How fast it may still roll (m/s) */
const SLOW = 3;

export interface StealTarget { car: TrafficCar; kind: ObjectKind | null }
/** The car of the traffic whose door we can reach */
export function stealTarget(x: number, z: number): StealTarget | null {
  let best = DOOR_REACH;
  let found: TrafficCar | null = null;
  cars.forEach((c) => {
    if (c.leaving || c.ghost || Math.hypot(c.vx, c.vz) > SLOW || Math.abs(c.y - playerLevel.y) > 2.5) return;
    const [dx, dz, cos, sin] = [x - c.x, z - c.z, Math.cos(c.yaw), Math.sin(c.yaw)];
    const d = Math.hypot(Math.max(0, Math.abs(dx * cos - dz * sin) - c.width / 2), Math.max(0, Math.abs(dx * sin + dz * cos) - c.length / 2));
    if (d < best) { best = d; found = c; }
  });
  // Read through a function: it was set in one
  const car = ((): TrafficCar | null => found)();
  return car && { car, kind: DRIVABLE[car.model] ?? null };
}

// --- The fence ----------------------------------------------------------------------------------

/** Every station of this brand buys cars without asking */
const FENCE = 'Petro Zenek';
export const isFence = (s: Station): boolean => s.brand.name === FENCE;
const FENCES = STATIONS.filter(isFence);
export const nearestFence = (x: number, z: number): Station => nearestStation(x, z, FENCES);

export const KINDS: readonly ObjectKind[] = [...new Set(Object.values(DRIVABLE))];
/** Models of the traffic that can be sold as this car */
export const modelsOf = (kind: ObjectKind): number[] => Object.keys(DRIVABLE).map(Number).filter((m) => DRIVABLE[m] === kind);
const HOUR = 3_600_000;
const ORDER_FACTOR = 2;
/** What the fence is after this hour, the same for everybody */
export const orderedKind = (): ObjectKind => KINDS[(Math.floor(Date.now() / HOUR) * 7) % KINDS.length];
export const orderedName = (): string => CATALOG[orderedKind()].name;

/** Without a scratch (zł) */
export const fenceWorth = (kind: ObjectKind): number => (STOCK_POWER_HP[kind] ?? 120) ** 1.5 * 1.2;
/** Part of the price that is left of a car as it stands */
export const fenceState = (carId: string): number => Math.max(0.2, carConditionPercent(carId) / 100);
export const roundPrice = (sum: number): number => Math.round(sum / 50) * 50;

/** What a stolen car is worth as it stands (zł) */
export const carWorth = (car: SceneObject, factor = 1): number => roundPrice(fenceWorth(car.kind) * fenceState(car.id) * factor);
/** What the fence gives for it */
export const fencePrice = (car: SceneObject): number => carWorth(car, car.kind === orderedKind() ? ORDER_FACTOR : 1);
