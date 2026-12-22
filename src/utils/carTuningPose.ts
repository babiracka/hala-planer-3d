import type * as THREE from 'three';
import type { ObjectKind } from '../types';
import { CarTuning, getStockTire, getTireSize, resolveTuning, tireOuterDiameterMm } from './carTuning';
import { applyTireStretch } from './tireStretch';
import { setWheelOffsets, wheelIsFront, WheelRig } from './wheelRig';

const DEG = Math.PI / 180;

/**
 * Puts workshop tuning on a GLB car through the wheel rig API (wheelRig.ts owns the hierarchy):
 * - camber / toe / spacers / hub height / rolling radius -> setWheelOffsets (camber sits under the
 *   steering pivot, so it stays when the wheels turn; rolling speed follows the new radius)
 * - tyre width, tyre and rim diameter -> scale of wheel.tire / wheel.rim
 * - tyre stretch -> reshaped tyre geometry (tireStretch.ts); the narrower the tyre, the more stretch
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
  const kNominal = tireOuterDiameterMm(tire) / tireOuterDiameterMm(stock);
  const kRim = tire.rimIn / stock.rimIn;
  const kWidth = tire.widthMm / stock.widthMm;
  // Stretch: rim a bit wider, tread clearly narrower than the rim
  const rimWidthScale = (0.5 + 0.5 * kWidth) * (t.tireStretch ? 1.1 : 1);
  const treadWidth = t.tireStretch ? Math.min(kWidth * 0.78, rimWidthScale * 0.85) : kWidth;
  // Slanted sidewalls stand lower, so the more stretch, the smaller the wheel (and its hub height)
  const kDiameter = t.tireStretch ? kNominal * (1 - 0.07 * (1 - treadWidth / rimWidthScale)) : kNominal;
  // The rim never grows past the tyre's outer edge
  const rimRadial = Math.min(kRim, kNominal * 0.97);
  applyTireStretch(
    rig,
    t.tireStretch ? { rimWidth: rimWidthScale, rimRadial, treadWidth, outer: kDiameter } : null
  );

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
    // Stretched tyres are built in their final size
    if (t.tireStretch) w.tire.scale.set(1, 1, 1);
    else w.tire.scale.set(kWidth, kDiameter, kDiameter);
    w.rim.scale.set(rimWidthScale, rimRadial, rimRadial);
  }
}
