import { isOnSite } from './bounds';

/** What the hills of the city do to a car: a gentle pull downhill, taken from the pitch of the road under it */
const G = 9.81;
const HOLD_SPEED = 0.5;

export function applySlope(
  ds: { x: number; z: number; rotY: number; vx: number; vz: number; roadPitch: number; roadReady: boolean },
  throttle: number, dt: number
): void {
  if (!ds.roadReady || Math.abs(ds.roadPitch) < 0.004 || isOnSite(ds.x, ds.z)) return;
  // A car at rest stays put, as if left in gear
  if (Math.abs(throttle) < 0.05 && Math.hypot(ds.vx, ds.vz) < HOLD_SPEED) return;
  const dv = G * Math.sin(Math.max(-0.2, Math.min(0.2, ds.roadPitch))) * dt; // + = nose down
  ds.vx += Math.sin(ds.rotY) * dv;
  ds.vz += Math.cos(ds.rotY) * dv;
}
