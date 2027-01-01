import { isOnSite } from './bounds';
import { findCityRoad, hitsCityWall, isCityWater } from './cityWorld';

/** Brings a car back to the street after it has driven into water, or when a tile loaded on top of it */
export interface RoadSpot { x: number; z: number; rotY: number }

const RECORD_EVERY = 0.5;
const KEEP = 4;
const STUCK_AFTER = 1.2;
/** Concrete, asphalt, paving, setts, cycle path, sidewalk (Surface enum) */
const isRoad = (surface: number) => (surface >= 1 && surface <= 3) || surface === 7 || surface === 9 || surface === 10;

let trail: RoadSpot[] = [];
let trailCar = '';
let sinceRecord = 0;
let stuck = 0;

export type RescueReason = 'water' | 'stuck';

/** The car was moved elsewhere: the way it came is no way back */
export function forgetRoadTrail(): void { trail = []; stuck = 0; }

/** Once per frame while driving. Returns where to put the car, or null when all is well */
export function stepRoadRescue(
  carId: string,
  car: { x: number; z: number; rotY: number; vx: number; vz: number; colliding: boolean },
  surface: number, width: number, length: number, dt: number
): (RoadSpot & { reason: RescueReason }) | null {
  if (carId !== trailCar) { trail = []; trailCar = carId; stuck = 0; }
  if (isOnSite(car.x, car.z)) { stuck = 0; if (trail.length) trail = []; return null; }

  let reason: RescueReason | null = null;
  if (isCityWater(car.x, car.z, true)) reason = 'water';
  else if (Math.hypot(car.vx, car.vz) < 0.5 && hitsCityWall(car.x, car.z, car.rotY, width, length)) {
    stuck += dt;
    if (stuck > STUCK_AFTER) reason = 'stuck';
  } else stuck = 0;

  if (!reason) {
    sinceRecord += dt;
    if (sinceRecord >= RECORD_EVERY && isRoad(surface) && !car.colliding) {
      sinceRecord = 0;
      trail.push({ x: car.x, z: car.z, rotY: car.rotY });
      if (trail.length > KEEP) trail.shift();
    }
    return null;
  }
  stuck = 0;
  // The oldest spot: a second or two before it went wrong
  let spot = trail.find((s) => !isCityWater(s.x, s.z) && !hitsCityWall(s.x, s.z, s.rotY, width, length)) ?? null;
  spot ??= findCityRoad(car.x, car.z, width, length);
  if (!spot) return null;
  trail = [spot];
  return { ...spot, reason };
}
