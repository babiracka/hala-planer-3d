import type { WorldArea } from '../city/bounds';
import { startLane } from '../city/mountains';
import { beginTrip, FADE_MS, finishTrip, getPoznanTravel } from '../utils/poznanTravel';
import { getTeleport, requestTeleport, subscribeTeleport, type Jump } from './teleport';

/**
 * From the big map to the start of a region, at the wheel: a fade around the same jump the stops use. `CityTiles`
 * loads the region because of the jump, so nothing is asked for here. `to`: another place in that region.
 */
export function requestTripTo(area: WorldArea, to?: Jump): void {
  const { start } = area;
  if (!start || !beginTrip(area)) return;
  setTimeout(() => {
    if (getPoznanTravel().trip !== area) return;
    requestTeleport(to ?? { ...start, places: area.road ? startLane : undefined }, null);
    // However it ends, the screen comes back
    const off = subscribeTeleport(() => {
      if (getTeleport()) return;
      off();
      finishTrip();
    });
  }, FADE_MS);
}
