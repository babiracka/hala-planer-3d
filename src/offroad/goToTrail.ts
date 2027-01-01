import { areaAt, HOME_AREA } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { isJumpTooFar, leadInstead } from '../mode/lineUp';
import { requestTripTo } from '../travel/regionTrip';
import { requestTeleport, teleportBlock } from '../travel/teleport';
import { localPlayerPose } from '../utils/playerPresence';
import { type Trail, trailGoal, trailGrid } from './trails';

/** Our car to the start of a trail, behind the line */
export function goToTrail(trail: Trail, carId: string | null): void {
  const why = teleportBlock(carId, false);
  if (why) return showCityNotice(why);
  const { x, z } = trail.route.points[0];
  if (isJumpTooFar(localPlayerPose, { x, z })) return leadInstead(trailGoal(trail));
  const jump = { x, z, places: () => trailGrid(trail) };
  const area = areaAt(x, z);
  if (!area || area === HOME_AREA || area === areaAt(localPlayerPose.x, localPlayerPose.z)) requestTeleport(jump, 'Na start trasy…');
  else requestTripTo({ ...area, name: trail.name }, jump);
}
