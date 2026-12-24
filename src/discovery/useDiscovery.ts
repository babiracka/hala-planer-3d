import { useEffect, type MutableRefObject } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { DISCOVERY } from '../economy/rewards';
import { earn } from '../economy/wallet';
import type { MapSources } from '../utils/mapMarkers';
import { localPlayerPose } from '../utils/playerPresence';
import { AREAS, areaAt } from './areas';
import { discover, foundCount, isFound } from './progress';

const CHECK_MS = 300;
/** Long enough that driving along a border does not count */
const STAY_MS = 2000;

/** Watches where we are (on foot, at the wheel or as a passenger; not in the planner) and discovers it */
export function useDiscovery(sources: MutableRefObject<MapSources>): void {
  useEffect(() => {
    let id = '';
    let since = 0;
    const timer = window.setInterval(() => {
      const p = localPlayerPose;
      if (!p.valid || p.mode === 'plan') {
        id = '';
        return;
      }
      // At the wheel the camera trails the car: the car is what enters an area
      const car = sources.current.drivingCarId ? sources.current.getLiveCarPose(sources.current.drivingCarId) : null;
      const area = areaAt((car ?? p).x, (car ?? p).z);
      if (!area || isFound(area.id)) {
        id = '';
        return;
      }
      if (area.id !== id) {
        id = area.id;
        since = performance.now();
      } else if (performance.now() - since >= STAY_MS && discover(id)) {
        showCityNotice(`Odkryto: ${area.name} · ${foundCount()}/${AREAS.length}`);
        earn(DISCOVERY, 'Nowa okolica');
      }
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
}
