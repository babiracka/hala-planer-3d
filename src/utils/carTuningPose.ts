import type * as THREE from 'three';
import type { ObjectKind } from '../types';
import { CarTuning, getStockTire, getTireSize, resolveTuning, tireOuterDiameterMm, TireSize } from './carTuning';
import { applyTireShapes, getWheelProfiles, TireShape, WheelProfile } from './tireStretch';
import { setWheelOffsets, wheelIsFront, WheelRig } from './wheelRig';

const DEG = Math.PI / 180;
const INCH = 0.0254;
/** Model rims are a hair too big for their tyres: this keeps the lip from cutting through the bead */
const RIM_SEAT = 0.97;

const sidewallMm = (s: TireSize) => (s.widthMm * s.profile) / 100;

/**
 * Size of one wheel after tuning. Every change is added to what the model really measures (its rims
 * include the lip, so they are bigger than the size on the label): inches go to the rim, width and
 * profile to the tyre around it.
 */
function tunedWheel(stock: TireSize, tire: TireSize, stretched: boolean, p: WheelProfile): TireShape {
  const stockRimR = p.rimR * RIM_SEAT;
  const rimR = stockRimR + ((tire.rimIn - stock.rimIn) * INCH) / 2;
  const sideNow = sidewallMm(tire);
  const sideStock = sidewallMm(stock);
  const modelSide = p.rOuter - stockRimR;
  // Lower sidewalls shrink in proportion: the lip already covers part of them, so subtracting the
  // full difference would leave no rubber at all on the lowest profiles
  const side = sideNow < sideStock ? modelSide * (sideNow / sideStock) : modelSide + (sideNow - sideStock) / 1000;
  const kWidth = 1 + (tire.widthMm - stock.widthMm) / 1000 / p.width;
  // Stretch: rim a bit wider, tread clearly narrower than the rim
  const rimWidth = (0.5 + 0.5 * kWidth) * (stretched ? 1.1 : 1);
  const treadWidth = stretched ? Math.min(kWidth * 0.78, rimWidth * 0.85) : kWidth;
  // Slanted sidewalls stand lower, so the more stretch, the smaller the wheel (never below the rim)
  const slant = stretched ? 1 - 0.07 * (1 - treadWidth / rimWidth) : 1;
  return {
    rimWidth,
    rimRadial: rimR / p.rimR,
    growth: rimR / stockRimR,
    treadWidth,
    outerR: Math.max((rimR + side) * slant, rimR + side * 0.5),
    stretched,
  };
}

/**
 * Puts workshop tuning on a GLB car through the wheel rig API (wheelRig.ts owns the hierarchy):
 * - camber / toe / spacers / hub height / rolling radius -> setWheelOffsets (camber sits under the
 *   steering pivot, so it stays when the wheels turn; rolling speed follows the new radius)
 * - rim size -> scale of wheel.rim and the calipers in wheel.fixed
 * - tyre width, profile and stretch -> reshaped tyre geometry on that rim (tireStretch.ts)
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
  const isStockWheel =
    !t.tireStretch &&
    tire.widthMm === stock.widthMm &&
    tire.profile === stock.profile &&
    tire.rimIn === stock.rimIn;
  const profiles = getWheelProfiles(rig);
  const shapes = profiles.map((p) => (p && !isStockWheel ? tunedWheel(stock, tire, t.tireStretch, p) : null));
  applyTireShapes(rig, shapes);
  // Model without a separate tyre or rim: the whole wheel is scaled
  const kWhole = tireOuterDiameterMm(tire) / tireOuterDiameterMm(stock);

  // A bigger wheel lifts its hub and the body with it
  const rises = rig.wheels.map((w) => {
    const p = profiles[w.index];
    if (!p) return w.hubLocal.y * (kWhole - 1);
    return (shapes[w.index]?.outerR ?? p.rOuter) - p.rOuter;
  });
  const bodyLift = rideHeight + rises.reduce((a, b) => a + b, 0) / rises.length;
  root.position.y = bodyLift;

  for (const w of rig.wheels) {
    const front = wheelIsFront(w.index);
    const p = profiles[w.index];
    const shape = shapes[w.index];
    setWheelOffsets(rig, w.index, {
      camber: (front ? t.camberFrontDeg : t.camberRearDeg) * DEG,
      toe: (front ? t.toeFrontDeg : t.toeRearDeg) * DEG,
      track: (front ? t.spacerFrontMm : t.spacerRearMm) / 1000,
      hubY: rises[w.index] - bodyLift,
      radiusScale: p ? (shape ? shape.outerR / p.rOuter : 1) : kWhole,
    });
    // Reshaped tyres are built in their final size
    w.tire.scale.setScalar(p ? 1 : kWhole);
    const seat = p ? RIM_SEAT : kWhole;
    if (shape) w.rim.scale.set(shape.rimWidth, shape.rimRadial, shape.rimRadial);
    else w.rim.scale.set(p ? 1 : kWhole, seat, seat);
    // Calipers follow the brake disc, which is part of the rim group
    if (shape) w.fixed.scale.set(shape.rimWidth, shape.growth, shape.growth);
    else w.fixed.scale.setScalar(p ? 1 : kWhole);
  }
}
