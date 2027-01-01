/** Where the plates sit on the models. Node runs this too, see plates.ts */
import type { ObjectKind } from '../types.ts';
import spots from './spots.json' with { type: 'json' };
import fixes from './spotFixes.json' with { type: 'json' };

/** Metres, car space; tilt in rad, top backwards > 0 */
export interface PlateSpot { y: number; z: number; tilt: number; x?: number }
export interface PlateSpots { small: boolean; front: PlateSpot | null; rear: PlateSpot | null }

/** `traffic` is by the place of the model in trafficFleet.ts */
interface SpotTable<Traffic> { cars: Partial<Record<ObjectKind, PlateSpots>>; traffic: Traffic }
const found = spots as unknown as SpotTable<Array<PlateSpots | null>>;
/** Corrections by hand win over what the script found */
const fixed = fixes as unknown as SpotTable<Record<number, PlateSpots>>;

export const spotOf = (kind: ObjectKind): PlateSpots | null => fixed.cars[kind] ?? found.cars[kind] ?? null;
export const trafficSpot = (model: number): PlateSpots | null => fixed.traffic[model] ?? found.traffic[model] ?? null;
export const isSmallPlate = (kind: ObjectKind): boolean => spotOf(kind)?.small === true;
