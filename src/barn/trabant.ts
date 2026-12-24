import type { SceneObject } from '../types';
import { DONE } from './wreck';

/** No Trabant of this game starts, except one from a barn that has been rebuilt */
export const isDeadTrabant = (car: Pick<SceneObject, 'kind' | 'barn'> | null | undefined): boolean =>
  car?.kind === 'trabant' && car.barn?.step !== DONE;
