import { isEconomyOn, subscribeWallet } from '../economy/wallet';
import { registerMapPlace } from '../utils/mapLayers';
import { CASINOS, casinoGoal, speedwayGoal } from './places';

/** Casinos and the speedway bookmaker are on the map only while there is money to play for */
let off: Array<() => void> | null = null;
function sync(): void {
  if (isEconomyOn() === (off !== null)) return;
  if (off) { off.forEach((fn) => fn()); off = null; return; }
  off = CASINOS.map((c) => {
    const { x, z, name } = casinoGoal(c);
    return registerMapPlace({ id: `casino-${c.id}`, name, x, z, icon: 'casino' });
  });
  const { x, z, name } = speedwayGoal();
  off.push(registerMapPlace({ id: 'speedway-bets', name, x, z, icon: 'casino' }));
}
export function registerCasinos(): void {
  sync();
  subscribeWallet(sync);
}
