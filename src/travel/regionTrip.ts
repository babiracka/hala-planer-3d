import type { WorldArea } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { startLane } from '../city/mountains';
import { isRoundOn } from '../rent/rentStore';
import { beginTrip, FADE_MS, finishTrip, getPoznanTravel } from '../utils/poznanTravel';
import { getTeleport, requestTeleport, subscribeTeleport } from './teleport';

/**
 * From the big map to the start of a region, at the wheel: a fade around the same jump the stops use. `CityTiles`
 * loads the region because of the jump, so nothing is asked for here.
 */
export function requestTripTo(area: WorldArea): void {
  const { start } = area;
  if (isRoundOn()) return showCityNotice('W trakcie rundy nie ma dalekich wyjazdów');
  if (!start || !beginTrip(area)) return;
  setTimeout(() => {
    if (getPoznanTravel().trip !== area) return;
    requestTeleport({ ...start, places: area.road ? startLane : undefined }, null);
    // However it ends, the screen comes back
    const off = subscribeTeleport(() => {
      if (getTeleport()) return;
      off();
      finishTrip();
    });
  }, FADE_MS);
}
