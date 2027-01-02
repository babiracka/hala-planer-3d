import type { SceneObject } from '../types';
import { carConditionPercent } from '../utils/carDamage';
import { DEFAULT_STYLE, STYLE_KEYS } from '../utils/carStyle';
import { estimatePowerHp, fittedRideHeightMm, resolveTuning, tuningPrice } from '../utils/carTuning';

/** Where a meet can be called and what the cars are judged for. The places in both lists go over the wire: new ones at the end */

export interface Lot {
  name: string;
  x: number;
  z: number;
  radius: number;
  note?: string;
  /** Has a meet of its own every week (events/calendar.ts). `day`: 0 = Monday */
  weekly?: { name: string; day: number; hour: number };
  /** Where the GPS leads when that is not the middle: the way up to a roof */
  way?: readonly [x: number, z: number];
}

/** The middle of the widest open part of large car parks of the map (AREA.parking) */
export const LOTS: readonly Lot[] = [
  // The middle of MILL.yard (city/landmarks/millPlan.ts)
  { name: 'Młyn Sułkowice', x: -12337, z: -213, radius: 40, note: 'Zlot KSW: czwartki, 18:00', weekly: { name: 'Zlot KSW', day: 3, hour: 18 } },
  { name: 'Centrum Borek', x: -6241, z: 5153, radius: 85 },
  { name: 'Magnolia Park', x: -9400, z: 6244, radius: 80 },
  { name: 'Centrum Korona', x: -12425, z: -539, radius: 65 },
  { name: 'P+R Tarczyński Arena', x: -12251, z: 9080, radius: 60 },
  { name: 'Bielany Wrocławskie', x: -2261, z: 6768, radius: 80 },
  { name: 'Lotnisko', x: -8444, z: 14140, radius: 75 },
  // The widest part of the upper deck, and the foot of its ramp (city/landmarks/carParks.ts)
  { name: 'Magnolia Park, dach', x: -9486, z: 6319, radius: 40, note: 'Zlot JDM: niedziele, 18:00', weekly: { name: 'Zlot JDM', day: 6, hour: 18 }, way: [-9529, 6377] },
];

export const spotGoal = (lot: Lot): { x: number; z: number; name: string; radius: number } =>
  ({ x: lot.way?.[0] ?? lot.x, z: lot.way?.[1] ?? lot.z, name: `Spot: ${lot.name}`, radius: lot.way ? 12 : lot.radius - 25 });

export interface Category {
  name: string;
  /** What the winner is called until they leave the room */
  title: string;
  /** Settles a tie: more is better */
  measure: (car: SceneObject) => number;
}

const tuned = (car: SceneObject) => resolveTuning(car.tuning);
export const carPower = (car: SceneObject): number => estimatePowerHp(car.kind, tuned(car));
const price = (car: SceneObject): number => tuningPrice(car.kind, tuned(car));
const trinkets = (car: SceneObject): number => {
  const t = tuned(car);
  return STYLE_KEYS.filter((k) => t[k] !== DEFAULT_STYLE[k]).length;
};

export const CATEGORIES: readonly Category[] = [
  { name: 'Najniższe zawieszenie', title: 'Król gleby', measure: (c) => -fittedRideHeightMm(c.kind, tuned(c)) },
  { name: 'Najgorszy gust', title: 'Mistrz złego gustu', measure: trinkets },
  { name: 'Najbardziej rozbite auto', title: 'Rozbitek sezonu', measure: (c) => -carConditionPercent(c.id) },
  { name: 'Największy potwór', title: 'Pan Hamownia', measure: carPower },
  { name: 'Najlepszy sleeper', title: 'Cichy zabójca', measure: (c) => carPower(c) - 60 * trinkets(c) },
  { name: 'Najwięcej kasy w błoto', title: 'Sponsor warsztatu', measure: price },
  { name: 'Wstyd podjechać pod dom', title: 'Wstyd dzielnicy', measure: (c) => -carConditionPercent(c.id) - carPower(c) / 10 },
  { name: 'Najładniejszy lakier', title: 'Lustro lakieru', measure: (c) => tuned(c).paintFinish },
];
