import type { SceneObject } from '../types';
import { FIND_LOOK, type FindLook } from '../utils/paintFinish';
import { PLACES } from './places';
import { DONE, PRIMED, WASHED } from './wreck';

export const lookOf = (step: number): FindLook =>
  step < WASHED ? FIND_LOOK.dusty : step < PRIMED ? FIND_LOOK.rusty : step < DONE ? FIND_LOOK.primer : FIND_LOOK.restored;

/** How a car from a barn is painted, or undefined: by its own finish, like any car. That goes for one repainted since */
export function barnLook({ barn, color, tuning }: SceneObject): FindLook | undefined {
  if (!barn) return undefined;
  const repainted = barn.step >= DONE && (color !== PLACES[barn.place].color || tuning?.paintFinish !== undefined);
  return repainted ? undefined : lookOf(barn.step);
}
