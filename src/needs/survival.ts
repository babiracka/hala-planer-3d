import { useSyncExternalStore } from 'react';
import { isNormalMode } from '../mode/gameMode';

/** Breakdowns, hunger and tiredness on / off. Everybody decides for themselves, also in a room: nobody else feels them */
const KEY = 'planer_hali_przetrwanie_v1';
let on = true;
try { on = isNormalMode() || localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const isSurvivalOn = (): boolean => on;
export const useSurvival = (): boolean => useSyncExternalStore(subscribe, isSurvivalOn);
export function setSurvivalOn(next: boolean): void {
  if (isNormalMode()) return;
  on = next;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}
