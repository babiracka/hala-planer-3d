import { isEconomyOn, subscribeWallet } from '../economy/wallet';
import { registerMapPlace } from '../utils/mapLayers';
import { HOSPITALS, hospitalGoal } from './hospitals';

/** Emergency wards are on the map only while they pay for something */
let off: Array<() => void> | null = null;
function sync(): void {
  if (isEconomyOn() === (off !== null)) return;
  if (off) { off.forEach((fn) => fn()); off = null; return; }
  off = HOSPITALS.map((h) => {
    const { x, z, name } = hospitalGoal(h);
    return registerMapPlace({ id: `sor-${h.id}`, name, x, z, icon: 'hospital' });
  });
}
export function registerHospitals(): void {
  sync();
  subscribeWallet(sync);
}
