import { fixAll } from '../breakdown/breakdown';
import { isNearHome } from '../haliniarstwo/parkCars';
import { showCityNotice } from '../city/cityNotice';
import { carConditionPercent } from '../utils/carDamage';
import { flatTiresOf } from '../utils/tirePuncture';
import { isRallyCar } from '../rally/wear';
import { funds, isEconomyOn, pay, zl } from './wallet';
import { isOnSite } from '../city/bounds';
import { nearestStation } from '../fuel/stations';
import { isNormalMode } from '../mode/gameMode';
import { isCarInPaintBay } from '../utils/paintContainer';
import { localPlayerPose } from '../utils/playerPresence';

const PER_PERCENT = 12;
const PER_TIRE = 150;

export function repairCost(carId: string): number {
  if (!isEconomyOn()) return 0;
  const flat = flatTiresOf(carId);
  const tires = [0, 1, 2, 3].filter((i) => flat & (1 << i)).length;
  return (100 - carConditionPercent(carId)) * PER_PERCENT + tires * PER_TIRE;
}

/** A station has a workshop for this far around (m) */
const STATION_REACH = 40;
/** In the planner the car on the lift is at the hall as well */
function isAtGarage(): boolean {
  const { mode, x, z } = localPlayerPose;
  if (mode === 'plan' || isOnSite(x, z) || isNearHome(x, z) || isCarInPaintBay(x, z, true)) return true;
  const station = nearestStation(x, z);
  return Math.hypot(station.x - x, station.z - z) < STATION_REACH;
}

/** False = the car stays as it is */
export function payRepair(carId: string): boolean {
  if (isRallyCar(carId)) {
    showCityNotice('W rajdzie auto naprawisz tylko w strefie serwisowej');
    return false;
  }
  if (isNormalMode() && !isAtGarage()) {
    showCityNotice('Auto naprawisz przy hali, w lakierni albo na stacji paliw');
    return false;
  }
  const cost = repairCost(carId);
  if (pay(cost, 'Naprawa auta')) { fixAll(carId); return true; }
  showCityNotice(`Naprawa kosztuje ${zl(cost)}, masz ${zl(funds())}`);
  return false;
}
