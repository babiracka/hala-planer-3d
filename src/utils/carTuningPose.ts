import type * as THREE from 'three';
import type { ObjectKind } from '../types';
import { CarTuning, fittedRideHeightMm, getStockTire, getTireSize, resolveTuning, tireOuterDiameterMm, TireSize } from './carTuning';
import { applyTireShapes, getWheelProfiles, TireShape, WheelProfile } from './tireStretch';
import { applyTread } from './tireTread';
import { applyRims, RimFit } from './rimRig';
import { fittedDesign, lipExtraMm, pokeMm, rimHalfGainMm, tireStretchAmount, wheelTrackMm } from './wheelFitment';
import { setWheelOffsets, wheelIsFront, WheelRig } from './wheelRig';

const DEG = Math.PI / 180;
const INCH = 0.0254;
/** Model rims are a hair too big for their tyres: this keeps the lip from cutting through the bead */
const RIM_SEAT = 0.97;
/** Past the old limits (80 mm down, 35 mm spacers) the wheels are drawn leaning in and turning less */
const OLD_LOW_MM = 80;
const OLD_SPACER_MM = 35;
const TUCK_CAMBER_DEG = 8;

const unit = (v: number) => Math.max(0, Math.min(1, v));

const sidewallMm = (s: TireSize) => (s.widthMm * s.profile) / 100;

/**
 * Size of one wheel after tuning. Every change is added to what the model really measures (its rims
 * include the lip, so they are bigger than the size on the label): inches go to the rim, width and
 * profile to the tyre around it.
 */
function tunedWheel(
  stock: TireSize,
  tire: TireSize,
  p: WheelProfile,
  rimHalf: number,
  stretch: number,
  narrowTread: boolean
): TireShape {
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
  const rimWidth = (0.5 + 0.5 * kWidth) * (narrowTread ? 1.1 : 1);
  const rimTotal = rimWidth + (2 * rimHalf) / p.width;
  const treadWidth = narrowTread ? Math.min(kWidth * 0.78, rimTotal * 0.85) : kWidth * (1 - 0.08 * stretch);
  // Slanted sidewalls stand lower, so the more stretch, the smaller the wheel (never below the rim)
  const slant = 1 - 0.07 * stretch * Math.max(0, 1 - treadWidth / rimTotal);
  return {
    rimWidth,
    rimRadial: rimR / p.rimR,
    rimHalf,
    growth: rimR / stockRimR,
    treadWidth,
    outerR: Math.max((rimR + side) * slant, rimR + side * 0.5),
    stretch,
  };
}

/**
 * Puts workshop tuning on a GLB car through the wheel rig API (wheelRig.ts owns the hierarchy):
 * - camber / toe / spacers and ET / hub height / rolling radius -> setWheelOffsets (camber sits under the
 *   steering pivot, so it stays when the wheels turn; rolling speed follows the new radius)
 * - rim size -> scale of wheel.rim and the calipers in wheel.fixed
 * - tyre width, profile and stretch -> reshaped tyre geometry on that rim (tireStretch.ts)
 * - rally and A/T tyres -> a ring of tread blocks (tireTread.ts)
 * - rim width, lip depth and pattern -> reshaped or generated rims (rimRig.ts)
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
  const rideMm = fittedRideHeightMm(kind, t);
  const rideHeight = rideMm / 1000;
  /** 0 = not lower than before, 1 = the wheel is well up in its arch */
  const tuck = unit((-rideMm - OLD_LOW_MM) / 30);
  if (!rig) {
    root.position.y = rideHeight;
    return;
  }
  const stock = getStockTire(kind);
  const tire = getTireSize(kind, t);
  const isStockTire =
    !t.tireStretch &&
    tire.widthMm === stock.widthMm &&
    tire.profile === stock.profile &&
    tire.rimIn === stock.rimIn;
  const profiles = getWheelProfiles(rig);
  const shapes = profiles.map((p, i) => {
    const front = wheelIsFront(i);
    const half = rimHalfGainMm(kind, t, front) / 1000;
    if (!p || (isStockTire && half === 0)) return null;
    return tunedWheel(stock, tire, p, half, tireStretchAmount(kind, stock, tire, t, front), t.tireStretch);
  });
  applyTireShapes(rig, shapes);
  applyTread(rig, t.tireCompound, shapes);
  const design = fittedDesign(t);
  applyRims(
    rig,
    profiles.map((p, i): RimFit | null => {
      if (!p) return null;
      const shape = shapes[i];
      return {
        design: design ? t.rimDesign : 0,
        color: t.rimColor,
        scale: shape?.rimWidth ?? 1,
        rimR: p.rimR * (shape?.rimRadial ?? RIM_SEAT),
        half: shape?.rimHalf ?? 0,
        lip: ((design?.lipMm ?? 0) + lipExtraMm(kind, t, wheelIsFront(i))) / 1000,
      };
    })
  );
  const wide = unit((t.spacerFrontMm - OLD_SPACER_MM) / (130 - OLD_SPACER_MM));
  rig.steerScale = (1 - 0.35 * tuck) * (1 - 0.2 * wide);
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
    // A wheel sticking out from under a slammed fender would go through it: lean it in (looks only)
    const poke = tuck > 0 ? Math.max(0, pokeMm(kind, stock, tire, t, front) ?? 0) : 0;
    const lean = tuck * Math.min(TUCK_CAMBER_DEG, Math.atan(poke / (p ? p.rOuter * 1000 : 300)) / DEG);
    setWheelOffsets(rig, w.index, {
      camber: ((front ? t.camberFrontDeg : t.camberRearDeg) - lean) * DEG,
      toe: (front ? t.toeFrontDeg : t.toeRearDeg) * DEG,
      track: wheelTrackMm(t, front) / 1000,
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
