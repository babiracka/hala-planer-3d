import { forTrafficNear } from '../traffic/trafficSim';
import type { RemoteCarLiveState } from './multiplayer';

/** The hole a car leaves in the air behind it: whoever drives in it has less drag, and less downforce */

/** How far behind the bumper it reaches (m), and how much further behind something wide like a van or a tram */
const REACH = 32;
/** A slower car leaves no wake worth speaking of (m/s) */
const FROM_SPEED = 14;
const FULL_SPEED = 28;
const CAR_WIDTH = 1.8;
const CAR_LENGTH = 4.5;
/** Seconds to get in and out of it */
const SETTLE = 0.35;

interface Follower { x: number; z: number; rotY: number; vx: number; vz: number; draft: number }

/** Share of the wake (0..1) of one car at the place of another */
function wakeOf(me: Follower, x: number, z: number, vx: number, vz: number, width: number, length: number, myLength: number): number {
  const speed = Math.hypot(vx, vz);
  if (speed < FROM_SPEED) return 0;
  // Along the way that car goes: the wake trails behind it, whichever way its nose points
  const dx = vx / speed;
  const dz = vz / speed;
  // Oncoming and crossing cars do not count
  if (dx * Math.sin(me.rotY) + dz * Math.cos(me.rotY) < 0.85) return 0;
  const along = (x - me.x) * dx + (z - me.z) * dz;
  const gap = along - (length + myLength) / 2;
  const size = Math.min(1.5, width / CAR_WIDTH);
  const reach = REACH * size;
  if (along < myLength / 2 || gap > reach) return 0;
  const aside = Math.abs((x - me.x) * dz - (z - me.z) * dx);
  const half = width * 0.5;
  const across = Math.max(0, Math.min(1, 1.6 - aside / half));
  return (1 - Math.max(0, gap) / reach) * across * Math.min(1, (speed - FROM_SPEED) / (FULL_SPEED - FROM_SPEED));
}

/** Finds the strongest wake around the driven car and eases `ds.draft` towards it */
export function stepSlipstream(ds: Follower, myLength: number, remote: Map<string, RemoteCarLiveState> | undefined, dt: number): void {
  let best = 0;
  if (Math.hypot(ds.vx, ds.vz) > FROM_SPEED) {
    forTrafficNear(ds.x, ds.z, REACH * 1.5 + 10, (c) => {
      best = Math.max(best, wakeOf(ds, c.x, c.z, c.vx, c.vz, c.width, c.length, myLength));
    });
    remote?.forEach((c) => {
      best = Math.max(best, wakeOf(ds, c.interpX, c.interpZ, c.vx, c.vz, CAR_WIDTH, CAR_LENGTH, myLength));
    });
  }
  ds.draft += (best - ds.draft) * (1 - Math.exp(-dt / SETTLE));
}
