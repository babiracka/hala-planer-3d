import type * as THREE from 'three';
import { getSprungBody, setSprungLean } from './sprungBody';
import { getWheelProfiles } from './tireStretch';
import { applyWheelStatic, getWheelRig, type RigWheel } from './wheelRig';

/** Share of the sidewall that gives way; the rim stays above the road */
const SQUASH = 0.65;
const MIN_SINK = 0.015;
const MAX_SINK = 0.06;
/** The springs of that corner give in a little too */
const BODY_LEAN = 1.3;

/**
 * Looks of punctured tyres: the wheel sinks into the road, which hides the squashed part of the tyre,
 * and the body leans over that corner. False: the model is not there yet, try again.
 */
export function applyFlatTirePose(carGroup: THREE.Object3D, mask: number): boolean {
  const rig = getWheelRig(carGroup);
  if (!rig || !getSprungBody(carGroup)) return false;
  const profiles = getWheelProfiles(rig);
  /** FL, FR, RL, RR */
  const drop = [0, 1, 2, 3].map((i) => {
    // The rig counts from the rear right wheel
    const wheel: RigWheel = rig.wheels[3 - i];
    const p = profiles[wheel.index];
    let sink = 0;
    if (mask & (1 << i)) {
      const sidewall = p ? p.rOuter * wheel.offsets.radiusScale - p.rimR * wheel.rim.scale.y : 0.06;
      sink = Math.min(MAX_SINK, Math.max(MIN_SINK, sidewall * SQUASH));
    }
    if (wheel.sink !== sink) {
      wheel.sink = sink;
      if (!wheel.detached) applyWheelStatic(wheel);
    }
    return sink * BODY_LEAN;
  });
  const [fl, fr, rl, rr] = drop;
  setSprungLean(
    carGroup,
    -(fl + fr + rl + rr) / 4,
    (fl + fr - rl - rr) / 2 / rig.wheelbase,
    (fr + rr - fl - rl) / 2 / rig.frontTrack
  );
  return true;
}
