import { CatalogItem, SceneObject } from '../types';
import { cityBumpAt } from '../city/cityWorld';
import { applyCarImpact, popTire } from './carDamage';
import type { CarDriftSpec, DriftCarState } from './driftPhysics';
import { carTrack, carWheelbase } from './suspensionPhysics';
import { pickStretchedWheel, TIRE_OFF_KMH } from './tireOff';

const GRAVITY = 9.81;
/** From this speed on a speed bump hits the suspension hard enough to hurt (km/h) */
const HIT_MIN_KMH = 30;
/** ...and at this one it hurts as much as it can */
const HIT_MAX_KMH = 110;
/** A fall from this height sounds as hard as it can (m) */
const HARD_FALL_M = 0.5;

/** The scraping belly slows a lowered car down to this speed and no further (m/s): the drag is stronger than any engine, so it would hang on the bump */
const SCRAPE_MIN_SPEED = 3;

/** A landing off a hill damages the car from this height of a fall on, and as much as it can that much higher (m) */
const HILL_DAMAGE_M = 0.6;
const HILL_DAMAGE_RANGE_M = 3;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Steps speed-bump interaction for the locally driven car:
 *  1. Lowered suspension (`rideHeightMm < 0` or `scrapeClearance` set):
 *     - scraping sound (`ds.bumpScrape`) and noticeable underside drag slowdown on speed bumps.
 *  2. Speed > 30 km/h on a speed bump: impact sound (`ds.bumpLandingImpact`) and damage growing with speed,
 *     and a stretched tyre comes off its rim at more than TIRE_OFF_KMH (tireOff.ts).
 *  The wheels ride over the bump and the springs take it: suspensionPhysics.ts reads its shape from the ground.
 */
export function stepSpeedBumpPhysics(
  ds: DriftCarState,
  car: SceneObject,
  spec: CatalogItem,
  driftSpec: CarDriftSpec,
  dt: number,
  nowSec: number
): void {
  if (dt <= 0) return;

  if (ds.bumpCooldown > 0) {
    ds.bumpCooldown = Math.max(0, ds.bumpCooldown - dt);
  }
  ds.bumpScrape = 0;

  const sinR = Math.sin(ds.rotY);
  const cosR = Math.cos(ds.rotY);
  const hw = carWheelbase(spec.length) * 0.5;
  const ht = carTrack(spec.width) * 0.45;

  // Sample speed bump height under front axle, center belly, and rear axle
  const fx = ds.x + sinR * hw;
  const fz = ds.z + cosR * hw;
  const rx = ds.x - sinR * hw;
  const rz = ds.z - cosR * hw;

  const bumpFront = Math.max(
    cityBumpAt(fx + cosR * ht, fz - sinR * ht),
    cityBumpAt(fx - cosR * ht, fz + sinR * ht),
    cityBumpAt(fx, fz)
  );
  const bumpMid = cityBumpAt(ds.x, ds.z);
  const bumpRear = Math.max(
    cityBumpAt(rx + cosR * ht, rz - sinR * ht),
    cityBumpAt(rx - cosR * ht, rz + sinR * ht),
    cityBumpAt(rx, rz)
  );
  const maxBump = Math.max(bumpFront, bumpMid, bumpRear);

  const speed = Math.hypot(ds.vx, ds.vz);

  // 1. Lowered cars scrape & slow down when rolling over speed bumps
  const loweredMm = Math.max(
    0,
    -(car.tuning?.rideHeightMm ?? 0),
    driftSpec.scrapeClearance !== undefined ? 45 : 0
  );
  if (loweredMm > 0 && maxBump > 0.012 && ds.airHeight < 0.04 && speed > 0.35) {
    const lowerFrac = clamp(loweredMm / 55, 0.28, 1.0);
    const bumpFrac = clamp(maxBump / 0.055, 0.35, 1.4);
    // Strong underside friction slows lowered cars down over the bump
    const dragDecel = (5.5 + 15.0 * lowerFrac) * bumpFrac;
    const nextSpeed = Math.max(Math.min(speed, SCRAPE_MIN_SPEED), speed - dragDecel * dt);
    const ratio = nextSpeed / speed;
    ds.vx *= ratio;
    ds.vz *= ratio;
    ds.vFwd *= ratio;
    ds.vLat *= ratio;
    ds.bumpScrape = clamp(lowerFrac * (0.42 + 0.58 * clamp(speed / 7, 0, 1)), 0, 1);
  }

  // 2. Above 30 km/h the bump hits the wheels hard; as fast as it was before the belly scraped along it
  const kmh = speed * 3.6;
  if (!ds.airborne && ds.bumpCooldown <= 0 && (bumpFront > 0.015 || maxBump > 0.018) && kmh > HIT_MIN_KMH) {
    ds.bumpCooldown = 0.45;
    const speedFrac = clamp((kmh - HIT_MIN_KMH) / (HIT_MAX_KMH - HIT_MIN_KMH), 0, 1);
    const harm = clamp(Math.pow(speedFrac, 1.1) * clamp(maxBump / 0.055, 0.65, 1.15), 0, 1);
    ds.bumpLandingImpact = 0.28 + harm * 0.72;
    hurtUnderside(ds, car, harm, harm > 0.4, nowSec);
    const wheelOff = kmh > TIRE_OFF_KMH ? pickStretchedWheel(car) : -1;
    if (wheelOff >= 0) popTire(car.id, car.kind, wheelOff);
  }
}

/** Dents the front, and the rear as well when `both`; `harm` 0..1 */
function hurtUnderside(ds: DriftCarState, car: SceneObject, harm: number, both: boolean, nowSec: number): void {
  const equivSpeed = 3.2 + harm * 11.8;
  const sinR = Math.sin(ds.rotY);
  const cosR = Math.cos(ds.rotY);
  applyCarImpact(car.id, car.kind, 0, 1, equivSpeed, nowSec, ds.vx, ds.vz, sinR, cosR);
  if (both) applyCarImpact(car.id, car.kind, 0, -1, equivSpeed * 0.62, nowSec, ds.vx, ds.vz, -sinR, -cosR);
}

/** `soft` below 1: a landing the car was made for (a stunt jump) dents it less.
 *  After `stepCarSuspension`: sound and damage when the car comes down off a hill, an edge or a ramp */
export function landJump(ds: DriftCarState, car: SceneObject, nowSec: number, soft = 1): void {
  if (ds.landingSpeed <= 0) return;
  // As hard as a fall from this height: landing on a downhill slope is soft
  const fall = (ds.landingSpeed * ds.landingSpeed) / (2 * GRAVITY);
  if (fall <= 0.03) return;
  ds.bumpLandingImpact = 0.28 + clamp((fall - 0.03) / (HARD_FALL_M - 0.03), 0, 1) * 0.72;
  if (fall > HILL_DAMAGE_M) hurtUnderside(ds, car, clamp((fall - HILL_DAMAGE_M) / HILL_DAMAGE_RANGE_M, 0, 1) * soft, true, nowSec);
}
