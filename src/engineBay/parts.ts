export const ENGINE_PARTS = ['block', 'pistons', 'head', 'camCover', 'timing', 'intake', 'exhaust', 'turbo', 'radiator', 'alternator', 'battery', 'belt', 'gearbox'] as const;
export type EnginePart = (typeof ENGINE_PARTS)[number];

import type { SceneObject } from '../types';
import { engineSoundParams } from '../utils/engineModel';
import { isElectric } from '../utils/noCat';

/** The parts the engine of this car has. No three.js here: the room server bundles this file */
export function partsOf(car: SceneObject): readonly EnginePart[] {
  if (isElectric(car)) return [];
  return engineSoundParams({ kind: car.kind, tuning: { engineSwap: car.tuning?.engineSwap } }).turbo > 0 ? ENGINE_PARTS : ENGINE_PARTS.filter((p) => p !== 'turbo');
}
