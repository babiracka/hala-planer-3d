import { fixAll } from '../breakdown/breakdown';
import { showCityNotice } from '../city/cityNotice';
import { carConditionPercent } from '../utils/carDamage';
import { flatTiresOf } from '../utils/tirePuncture';
import { isRallyCar } from '../rally/wear';
import { funds, isEconomyOn, pay, zl } from './wallet';

const PER_PERCENT = 12;
const PER_TIRE = 150;

export function repairCost(carId: string): number {
  if (!isEconomyOn()) return 0;
  const flat = flatTiresOf(carId);
  const tires = [0, 1, 2, 3].filter((i) => flat & (1 << i)).length;
  return (100 - carConditionPercent(carId)) * PER_PERCENT + tires * PER_TIRE;
}

/** False = the car stays as it is */
export function payRepair(carId: string): boolean {
  if (isRallyCar(carId)) {
    showCityNotice('W rajdzie auto naprawisz tylko w strefie serwisowej');
    return false;
  }
  const cost = repairCost(carId);
  if (pay(cost, 'Naprawa auta')) { fixAll(carId); return true; }
  showCityNotice(`Naprawa kosztuje ${zl(cost)}, masz ${zl(funds())}`);
  return false;
}
