import { SOWIE, type WorldArea } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { startLane } from '../city/mountains';
import { policeBlock } from '../police/jail';
import { isRoundOn } from '../rent/rentStore';
import { beginTrip, FADE_MS, finishTrip, getPoznanTravel } from '../utils/poznanTravel';
import { getTeleport, type Jump, requestTeleport, subscribeTeleport } from './teleport';
import { isNormalMode, NO_JUMPS } from '../mode/gameMode';

/** Start of a rally stage; `back`: driven against the direction of the road's sections (MountainRoad) */
export interface StageStart { name: string; x: number; z: number; back: boolean }

/**
 * From the big map to the start of a region, at the wheel: a fade around the same jump the stops use. `CityTiles`
 * loads the region because of the jump, so nothing is asked for here. `to`: another place in that region.
 */
export function requestTripTo(area: WorldArea, to?: Jump): void {
  if (to) travel(area, to, to.places);
  else if (area.start) {
    const { x, z, rotY } = area.start;
    travel(area, area.start, area.road ? () => startLane(x, z) : rotY === undefined ? undefined : () => [{ x, z, rotY }]);
  }
}

export const requestTripToStage = ({ name, x, z, back }: StageStart): void =>
  travel({ ...SOWIE, name }, { x, z }, () => startLane(x, z, back));

function travel(area: WorldArea, start: { x: number; z: number }, places?: Jump['places']): void {
  if (isNormalMode()) return showCityNotice(NO_JUMPS);
  if (isRoundOn()) return showCityNotice('W trakcie rundy nie ma dalekich wyjazdów');
  const why = policeBlock();
  if (why) return showCityNotice(why);
  if (!beginTrip(area)) return;
  setTimeout(() => {
    if (getPoznanTravel().trip !== area) return;
    requestTeleport({ x: start.x, z: start.z, places }, null);
    // However it ends, the screen comes back
    const off = subscribeTeleport(() => {
      if (getTeleport()) return;
      off();
      finishTrip();
    });
  }, FADE_MS);
}
