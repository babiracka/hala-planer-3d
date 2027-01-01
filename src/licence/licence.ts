/**
 * Penalty points and the driving licence. Kept in this browser only, like the wallet: nobody else needs to know.
 * Without a licence one can still drive, the police only finds out after stopping the car. A leaf module: the police and the exam use it.
 */
import { useSyncExternalStore } from 'react';
import { modeKey } from '../mode/gameMode';

const KEY = modeKey('planer_hali_prawko_v1');
/** This many and the licence is gone */
export const POINTS_LIMIT = 24;

export interface Licence { points: number; taken: boolean }

function read(): Licence {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Licence> | null;
    const points = typeof raw?.points === 'number' && raw.points > 0 ? Math.min(999, Math.round(raw.points)) : 0;
    return { points, taken: raw?.taken === true };
  } catch { return { points: 0, taken: false }; }
}

let licence = read();
const listeners = new Set<() => void>();
function save(next: Licence): void {
  licence = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const getLicence = (): Licence => licence;
export const useLicence = (): Licence => useSyncExternalStore(subscribe, getLicence);
export const isLicenceTaken = (): boolean => licence.taken;

/** What the ticket says about it, '' = no points. Whoever has no licence any more gets no points either */
export function addPoints(more: number): string {
  if (more <= 0 || licence.taken) return '';
  const points = licence.points + more;
  save({ points, taken: points >= POINTS_LIMIT });
  return licence.taken
    ? `Punkty karne: ${points} z ${POINTS_LIMIT}. Tracisz prawo jazdy! Zdaj egzamin w WORD, jest na mapie`
    : `Punkty karne: +${more}, razem ${points} z ${POINTS_LIMIT}`;
}

/** Passed: a clean slate */
export const restoreLicence = (): void => save({ points: 0, taken: false });

if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__licence = { get: getLicence, add: addPoints, restore: restoreLicence };
