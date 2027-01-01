import { modeKey } from '../mode/gameMode';

/** The car we last sat in at the wheel, for its sign on the map. It may be gone by now, or belong to another hall */
const KEY = modeKey('planer_hali_ostatnie_auto_v1');

function read(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
let last = read();

export const lastCarId = (): string | null => last;

export function rememberLastCar(carId: string): void {
  if (carId === last) return;
  last = carId;
  try { localStorage.setItem(KEY, carId); } catch { /* for this session only */ }
}
