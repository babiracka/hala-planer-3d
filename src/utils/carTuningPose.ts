import type * as THREE from 'three';
import type { ObjectKind } from '../types';
import { CarTuning, getStockTire, getTireSize, resolveTuning, tireOuterDiameterMm } from './carTuning';
import { setWheelOffsets, wheelIsFront, WheelRig } from './wheelRig';

const DEG = Math.PI / 180;

/**
 * Puts workshop tuning on a GLB car through the wheel rig API (wheelRig.ts owns the hierarchy):
 * - camber / toe / spacers / hub height / rolling radius -> setWheelOffsets (camber sits under the
 *   steering pivot, so it stays when the wheels turn; rolling speed follows the new radius)
 * - tyre width & stretch, tyre and rim diameter -> scale of wheel.tire / wheel.rim
 * - ride height -> the whole car wrapper moves by ride height + wheel growth and every hub is moved
 *   back down by the same amount, so the wheels stay on the ground while body and suspension move.
 *   (`root.position` is not used by anything else; the suspension owns sprung-body's own transform.)
 * Cars without a rig (procedural fallback) only get the ride height.
 */
export function applyTuningPose(
  root: THREE.Object3D,
  rig: WheelRig | null,
  kind: ObjectKind,
  tuningIn: CarTuning | undefined
): void {
  const t = resolveTuning(tuningIn);
  const rideHeight = t.rideHeightMm / 1000;
  if (!rig) {
    root.position.y = rideHeight;
    return;
  }
  const stock = getStockTire(kind);
  const tire = getTireSize(kind, t);
  const kDiameter = tireOuterDiameterMm(tire) / tireOuterDiameterMm(stock);
  const kRim = tire.rimIn / stock.rimIn;
  const kWidth = tire.widthMm / stock.widthMm;
  // Stretch: tyre narrower than the rim, so the rim lip shows
  const tireWidthScale = t.tireStretch ? kWidth * 0.78 : kWidth;
  const rimWidthScale = t.tireStretch ? kWidth * 1.1 : 0.5 + 0.5 * kWidth;
  // The rim never grows past the tyre's outer edge
  const rimRadial = Math.min(kRim, kDiameter * 0.97);

  // A bigger wheel lifts its hub (hub height ~ wheel radius) and the body with it
  const rises = rig.wheels.map((w) => w.hubLocal.y * (kDiameter - 1));
  const bodyLift = rideHeight + rises.reduce((a, b) => a + b, 0) / rises.length;
  root.position.y = bodyLift;

  for (const w of rig.wheels) {
    const front = wheelIsFront(w.index);
    setWheelOffsets(rig, w.index, {
      camber: (front ? t.camberFrontDeg : t.camberRearDeg) * DEG,
      toe: (front ? t.toeFrontDeg : t.toeRearDeg) * DEG,
      track: (front ? t.spacerFrontMm : t.spacerRearMm) / 1000,
      hubY: rises[w.index] - bodyLift,
      radiusScale: kDiameter,
    });
    w.tire.scale.set(tireWidthScale, kDiameter, kDiameter);
    w.rim.scale.set(rimWidthScale, rimRadial, rimRadial);
  }
}
