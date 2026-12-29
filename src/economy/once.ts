import { earn, isEconomyOn } from './wallet';
import { modeKey } from '../mode/gameMode';

/** Things that pay only the first time. `claimRace` in the wallet forgets the oldest ones, these must not */
const KEY = modeKey('planer_hali_pierwsze_v1');

function read(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}
let paid = read();

/** True: paid out now. False: it was before, or the money is switched off (then it still waits) */
export function earnOnce(id: string, amount: number, text: string): boolean {
  if (!isEconomyOn()) return false;
  // Another tab may have been paid meanwhile
  paid = [...new Set([...paid, ...read()])];
  if (paid.includes(id)) return false;
  paid.push(id);
  try { localStorage.setItem(KEY, JSON.stringify(paid)); } catch { /* for this session only */ }
  earn(amount, text);
  return true;
}
