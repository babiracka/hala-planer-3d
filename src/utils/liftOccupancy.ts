import { useEffect, useReducer, useRef } from 'react';
import { CATALOG, SceneObject } from '../types';
import { getLiftHeight } from './liftMotion';
import { resolveTrailer } from './trailer';

/**
 * The one rule for "which car is on the lift", shared by the workshop, the lift animation,
 * the sidebar, the ceiling warning and the "lower the lift first" check.
 *
 * `objects` only holds the pose a car had before somebody got in: while it is driven (by us or by
 * another player) its real pose lives outside React and is committed when the driver gets out.
 * So a driven car must always be looked up through its live pose, never through `objects`.
 */

export interface CarPose {
  x: number;
  z: number;
  rotY: number;
}

/** Live pose of a car somebody is driving right now, or null when it is parked */
export type LiveCarPoseLookup = (carId: string) => CarPose | null;

/** lift id -> id of the car standing on it (lifts without a car are absent) */
export type LiftOccupancy = ReadonlyMap<string, string>;

/** Above this height a car can neither drive onto the lift nor be entered on it (m) */
export const LIFT_LOWERED_MAX = 0.08;

/** How far from the lift centre a car may stand, in lift-local axes (m) */
const ZONE_HALF_X = 0.85;
const ZONE_HALF_Z = 1.5;
/** How often live poses are checked; React only re-renders when the car on a lift changes */
const POLL_MS = 120;

export function computeLiftOccupancy(
  objects: SceneObject[],
  getLivePose: LiveCarPoseLookup,
  prev: LiftOccupancy | null
): LiftOccupancy {
  const result = new Map<string, string>();
  // A car strapped onto the trailer is not on the lift, even if the trailer stands there
  const strapped = resolveTrailer(objects)?.load;
  for (const lift of objects) {
    if (lift.kind !== 'ravaglioli_kps32') continue;
    const cos = Math.cos(lift.rotationY);
    const sin = Math.sin(lift.rotationY);
    const raised = getLiftHeight(lift.id) > LIFT_LOWERED_MAX;
    let bestDist = Infinity;

    for (const obj of objects) {
      if (CATALOG[obj.kind].category !== 'car' || obj.id === strapped) continue;
      const live = getLivePose(obj.id);
      const dx = (live ?? obj).x - lift.x;
      const dz = (live ?? obj).z - lift.z;
      const localX = dx * cos - dz * sin;
      const localZ = dx * sin + dz * cos;
      // `!(a <= b)` also rejects a NaN pose
      if (!(Math.abs(localX) <= ZONE_HALF_X && Math.abs(localZ) <= ZONE_HALF_Z)) continue;
      // Driving underneath raised arms doesn't put the car on them; a driver who was on the
      // lift when it went up stays on it
      if (live && raised && prev && prev.get(lift.id) !== obj.id) continue;
      const dist = Math.hypot(localX, localZ);
      if (dist < bestDist) {
        bestDist = dist;
        result.set(lift.id, obj.id);
      }
    }
  }
  return result;
}

/** The lift this car stands on, or null */
export function liftOfCar(liftCars: LiftOccupancy, carId: string): string | null {
  for (const [liftId, id] of liftCars) if (id === carId) return liftId;
  return null;
}

function sameOccupancy(a: LiftOccupancy | null, b: LiftOccupancy): boolean {
  if (!a || a.size !== b.size) return false;
  for (const [liftId, carId] of b) if (a.get(liftId) !== carId) return false;
  return true;
}

/** Current occupancy; the returned map keeps its identity until a different car is on a lift */
export function useLiftOccupancy(
  objects: SceneObject[],
  getLivePose: LiveCarPoseLookup
): LiftOccupancy {
  const current = useRef<LiftOccupancy | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const next = computeLiftOccupancy(objects, getLivePose, current.current);
  if (!sameOccupancy(current.current, next)) current.current = next;

  const latest = useRef(objects);
  latest.current = objects;

  // Live poses change without React knowing: poll them, re-render only on a real change
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = computeLiftOccupancy(latest.current, getLivePose, current.current);
      if (!sameOccupancy(current.current, now)) rerender();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [getLivePose]);

  return current.current ?? next;
}
