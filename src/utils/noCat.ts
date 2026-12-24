import type { SceneObject } from '../types';
import { hasNoCat } from './carDamage';
import { engineSoundParams, type EngineSpec } from './engineModel';

/** Without its catalytic converter a car is louder, rougher and bangs more. It drives as before */
const loud = new WeakMap<EngineSpec, EngineSpec>();

/** The sound of a car as it stands there, not only of its kind and tuning. Cached: callers compare it */
export function carEngineSpec(car: SceneObject): EngineSpec {
  const spec = engineSoundParams(car);
  if (!hasNoCat(car.id)) return spec;
  let without = loud.get(spec);
  if (!without) {
    without = {
      ...spec,
      volume: spec.volume * 1.7,
      rasp: Math.min(1, spec.rasp + 0.35),
      breath: spec.breath + 0.25,
      brightness: spec.brightness * 1.15,
      popChance: spec.clatter > 0 ? 0 : Math.min(1, spec.popChance + 0.5),
    };
    loud.set(spec, without);
  }
  return without;
}

/** An electric car has nothing to cut out. Asked without the exhaust, which would make it louder */
export const isElectric = (car: SceneObject): boolean =>
  engineSoundParams({ kind: car.kind, tuning: { engineSwap: car.tuning?.engineSwap } }).volume < 0.2;
