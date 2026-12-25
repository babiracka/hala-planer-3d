import type { SceneObject } from '../types';
import { DRIFT_VARIANT } from '../utils/bodyKit';

/**
 * How much a car asks for the attention of a patrol: 0 = as it left the factory, 1 = all that can be bolted on.
 * Only what is seen or heard from outside, so a repaint in a plain colour or stiffer springs do not count.
 */
export function flashiness(car: SceneObject): number {
  const t = car.tuning;
  if (!t) return 0;
  let n = 0;
  if (t.neon) n += 3;
  if (t.wing) n += 2.5;
  if (t.spoiler) n += t.spoiler === 3 ? 2 : 0.7;
  if (t.fenders) n += 2;
  if (t.sideDecal) n += 1.5;
  if (t.banner) n += 1;
  if (t.rearDecal) n += 0.5;
  if (t.hoodScoop) n += 1;
  if (t.sideSkirts) n += 0.5;
  for (const lip of [t.frontLip, t.rearLip]) if (lip) n += lip >= DRIFT_VARIANT ? 1 : 0.5;
  if (t.windowTint) n += 1;
  if (t.paintFinish) n += 1;
  if (t.rimDesign) n += 0.7;
  // Slammed, or on stilts
  n += Math.min(2, Math.abs(t.rideHeightMm) / 40);
  n += Math.min(1.5, Math.max(Math.abs(t.camberFrontDeg), Math.abs(t.camberRearDeg)) / 5);
  if (t.tireStretch) n += 0.5;
  // Heard rather than seen
  n += t.exhaust * 0.7 + (t.turbo && t.blowOff ? 0.7 : 0);
  return Math.min(1, n / 12);
}
