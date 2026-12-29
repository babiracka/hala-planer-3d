import { useSyncExternalStore } from 'react';
import { getWallet, isEconomyOn, noteMoney, stakeCash, winCash } from '../economy/wallet';
import { loseSound, winSound } from '../gambling/sound';
import { BETS_CLOSE, heatClock, heatEnd, heatName, heatOf, isHit, oddsOf } from './heat';
import { modeKey } from '../mode/gameMode';

/** The one bet of this player. Kept in the browser: a reload in the middle of a heat must not eat the stake */
const KEY = modeKey('planer_hali_zuzel_v1');
export interface Bet { heat: number; picks: number[]; stake: number; odds: number }

function read(): Bet | null {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Bet | null;
    const ok = b && Number.isInteger(b.heat) && Number.isFinite(b.stake) && Number.isFinite(b.odds) && b.stake > 0 && b.odds > 0
      && Array.isArray(b.picks) && [1, 2].includes(b.picks.length) && b.picks.every((g) => [0, 1, 2, 3].includes(g));
    return ok ? b : null;
  } catch { return null; }
}
let bet = read();
/** Without storage: only what this tab knows */
let stored = true;
const listeners = new Set<() => void>();
function set(next: Bet | null): void {
  bet = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
    stored = true;
  } catch { stored = false; }
  listeners.forEach((fn) => fn());
}
export const useBet = (): Bet | null => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => bet);
export const paysOut = (b: Pick<Bet, 'stake' | 'odds'>): number => Math.round(b.stake * b.odds);

/** False = too late, a bet is on already, or not enough cash */
export function placeBet(heat: number, picks: number[], stake: number): boolean {
  const { no, t } = heatClock();
  if (bet || heat !== no || t >= BETS_CLOSE || getWallet().cash < stake || !stakeCash(stake)) return false;
  set({ heat, picks, stake, odds: oddsOf(heatOf(no), picks) });
  return true;
}

/** Pays out once the heat is over, wherever the player is by then */
export function settleBet(): void {
  if (!bet || !isEconomyOn()) return;
  // Another tab may have been faster
  if (stored && !read()) { set(null); return; }
  const { no, t } = heatClock();
  const b = bet;
  if (b.heat > no + 1) {
    // Another room with another clock: that heat is far away, so the stake comes back
    set(null);
    winCash(b.stake);
    return;
  }
  if (b.heat > no || (b.heat === no && t < heatEnd(heatOf(no)))) return;
  const paid = isHit(heatOf(b.heat), b.picks) ? paysOut(b) : 0;
  set(null);
  winCash(paid);
  noteMoney(paid - b.stake, `Żużel, ${heatName(b.heat).toLowerCase()}`);
  if (paid) winSound(b.odds);
  else loseSound();
}
