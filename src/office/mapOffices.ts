import { registerMapPlace } from '../utils/mapLayers';
import { officeGoal, OFFICES } from './offices';

export function registerOffices(): void {
  for (const o of OFFICES) {
    const { x, z, name } = officeGoal(o);
    registerMapPlace({ id: `office-${o.id}`, name, x, z, icon: 'office' });
  }
}
