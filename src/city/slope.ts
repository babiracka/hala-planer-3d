import { isOnSite } from './bounds';

/** What hills do to a car: a gentle pull downhill, taken from the pitch and the bank of the road under it */
const G = 9.81;
const HOLD_SPEED = 0.5;
/** Bank (rad) nobody notices: a street with a camber does not pull the car to the kerb */
const CAMBER = 0.02;
const STEEPEST = 0.2;

export function applySlope(
  ds: { x: number; z: number; rotY: number; vx: number; vz: number; roadPitch: number; roadRoll: number; roadReady: boolean },
  throttle: number, dt: number
): void {
  const bank = Math.sign(ds.roadRoll) * Math.min(STEEPEST, Math.max(0, Math.abs(ds.roadRoll) - CAMBER));
  if (!ds.roadReady || (Math.abs(ds.roadPitch) < 0.004 && bank === 0) || isOnSite(ds.x, ds.z)) return;
  // A car at rest stays put, as if left in gear
  if (Math.abs(throttle) < 0.05 && Math.hypot(ds.vx, ds.vz) < HOLD_SPEED) return;
  const dv = G * Math.sin(Math.max(-STEEPEST, Math.min(STEEPEST, ds.roadPitch))) * dt; // + = nose down
  const side = -G * Math.sin(bank) * dt; // + = to the left; the left side up pulls to the right
  ds.vx += Math.sin(ds.rotY) * dv + Math.cos(ds.rotY) * side;
  ds.vz += Math.cos(ds.rotY) * dv - Math.sin(ds.rotY) * side;
}
