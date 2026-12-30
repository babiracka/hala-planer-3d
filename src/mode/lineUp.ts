import { showCityNotice } from '../city/cityNotice';
import { setGpsGoal, type GpsGoal } from '../gps/navigation';
import { isNormalMode, NO_JUMPS } from './gameMode';

/** In the normal mode a car may be set straight on a start line it already stands near (m), but not brought there */
const NEAR = 300;

export const isJumpTooFar = (from: { x: number; z: number }, to: { x: number; z: number }): boolean =>
  isNormalMode() && Math.hypot(from.x - to.x, from.z - to.z) > NEAR;

export function leadInstead(goal: GpsGoal): void {
  setGpsGoal(goal);
  showCityNotice(`${NO_JUMPS}. GPS: ${goal.name}`);
}
