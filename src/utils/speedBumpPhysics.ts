import { CatalogItem, SceneObject } from '../types';
import { cityBumpAt } from '../city/cityWorld';
import { applyCarImpact, popTire } from './carDamage';
import type { CarDriftSpec, DriftCarState } from './driftPhysics';
import { carTrack, carWheelbase } from './suspensionPhysics';
import { pickStretchedWheel, TIRE_OFF_KMH } from './tireOff';

const GRAVITY = 9.81;
/** Speed above which hitting a speed bump launches the car into the air (km/h) */
const JUMP_MIN_KMH = 30;
/** Speed at which the jump reaches the maximum 0.50 m peak height (km/h) */
const JUMP_MAX_KMH = 110;
/** Hard maximum vertical jump height (meters) */
export const MAX_SPEED_BUMP_JUMP_M = 0.5;

/** This jump began too fast for a stretched tyre */
let tireAtRisk = false;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Steps speed-bump interaction for the locally driven car:
 *  1. Lowered suspension (`rideHeightMm < 0` or `scrapeClearance` set):
 *     - scraping sound (`ds.bumpScrape`) and noticeable underside drag slowdown on speed bumps.
 *  2. Speed > 30 km/h on a speed bump:
 *     - launches the car into the air (higher with faster speed, capped at 0.50 m).
 *  3. Landing from a jump:
 *     - suspension compression + landing impact audio (`ds.bumpLandingImpact`)
 *     - vehicle damage scaled by jump peak height (`applyCarImpact`).
 *     - a stretched tyre comes off its rim after a jump at more than TIRE_OFF_KMH (tireOff.ts).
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
    const nextSpeed = Math.max(0.25, speed - dragDecel * dt);
    const ratio = nextSpeed / speed;
    ds.vx *= ratio;
    ds.vz *= ratio;
    ds.vFwd *= ratio;
    ds.vLat *= ratio;
    ds.bumpScrape = clamp(lowerFrac * (0.42 + 0.58 * clamp(speed / 7, 0, 1)), 0, 1);
  }

  // 2. Above 30 km/h: hitting a speed bump launches the car upward (up to 0.50 m)
  const effectiveSpeedKmh = Math.hypot(ds.vx, ds.vz) * 3.6;
  if (
    ds.airHeight <= 0.005 &&
    ds.airVy <= 0 &&
    ds.bumpCooldown <= 0 &&
    (bumpFront > 0.015 || maxBump > 0.018) &&
    effectiveSpeedKmh > JUMP_MIN_KMH
  ) {
    const speedFrac = clamp(
      (effectiveSpeedKmh - JUMP_MIN_KMH) / (JUMP_MAX_KMH - JUMP_MIN_KMH),
      0,
      1
    );
    const bumpScale = clamp(maxBump / 0.055, 0.65, 1.15);
    const targetHeight = Math.min(
      MAX_SPEED_BUMP_JUMP_M,
      (0.06 + 0.44 * Math.pow(speedFrac, 1.1)) * bumpScale
    );
    ds.airVy = Math.sqrt(2 * GRAVITY * targetHeight);
    ds.airHeight = 0.01;
    ds.airPeakHeight = 0.01;
    ds.bumpCooldown = 0.45;
    // As it was before the belly scraped along the bump
    tireAtRisk = speed * 3.6 > TIRE_OFF_KMH;
    // Nose-up pitch kick on takeoff
    ds.pitchVel -= clamp(0.55 + targetHeight * 2.2, 0.55, 1.65);
  }

  // 3. Airborne ballistic integration + landing shock & height-scaled damage
  if (ds.airHeight > 0 || ds.airVy > 0) {
    ds.airVy -= GRAVITY * dt;
    ds.airHeight += ds.airVy * dt;
    if (ds.airHeight > MAX_SPEED_BUMP_JUMP_M) {
      ds.airHeight = MAX_SPEED_BUMP_JUMP_M;
      if (ds.airVy > 0) ds.airVy = 0;
    }
    if (ds.airHeight > ds.airPeakHeight) {
      ds.airPeakHeight = ds.airHeight;
    }

    if (ds.airHeight <= 0) {
      const peak = ds.airPeakHeight;
      ds.airHeight = 0;
      ds.airVy = 0;
      ds.airPeakHeight = 0;
      const wheelOff = tireAtRisk ? pickStretchedWheel(car) : -1;
      tireAtRisk = false;

      if (peak > 0.03) {
        // Hard suspension bottom-out + nose dive on landing
        ds.heaveVel -= clamp(0.55 + peak * 3.4, 0.55, 2.2);
        ds.pitchVel += clamp(0.4 + peak * 2.0, 0.4, 1.35);

        const heightFrac = clamp((peak - 0.03) / (MAX_SPEED_BUMP_JUMP_M - 0.03), 0, 1);
        ds.bumpLandingImpact = clamp(0.28 + heightFrac * 0.72, 0.25, 1.0);

        // Landing damage scales directly with jump peak height (0.04m -> light dent, 0.50m -> heavy damage)
        const equivSpeed = 3.2 + heightFrac * 11.8;
        applyCarImpact(
          car.id,
          car.kind,
          0,
          1,
          equivSpeed,
          nowSec,
          ds.vx,
          ds.vz,
          sinR,
          cosR
        );
        if (peak > 0.22) {
          applyCarImpact(
            car.id,
            car.kind,
            0,
            -1,
            equivSpeed * 0.62,
            nowSec,
            ds.vx,
            ds.vz,
            -sinR,
            -cosR
          );
        }
      }
      if (wheelOff >= 0) popTire(car.id, car.kind, wheelOff);
    }
  }
}
