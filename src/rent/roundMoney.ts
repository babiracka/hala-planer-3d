import { useSyncExternalStore } from 'react';
import { onMoney } from '../economy/wallet';
import { modeKey } from '../mode/gameMode';

/**
 * What this player has earned in the rent round that is on: only that may go into the safe. Kept in this browser
 * with the id of the round, so that a reload changes nothing.
 */
const KEY = modeKey('planer_hali_runda_kasa_v1');

export interface RoundMoney {
  round: string;
  earned: number;
  /** Put in the safe already */
  dropped: number;
  /** Paid into the player's own bank */
  banked: number;
  /** Converters cut out before the round and not sold yet: they do not count */
  oldConverters: number;
  /** Money from before the round that was staked: a win gives it back first, and only the rest was earned */
  oldStakes: number;
}

function read(): RoundMoney | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RoundMoney> | null;
    if (!raw || typeof raw.round !== 'string') return null;
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
    return { round: raw.round, earned: n(raw.earned), dropped: n(raw.dropped), banked: n(raw.banked), oldConverters: n(raw.oldConverters), oldStakes: n(raw.oldStakes) };
  } catch { return null; }
}

let money = read();
/** The round is on: outside it nothing is counted */
let running = false;
const listeners = new Set<() => void>();
function set(next: RoundMoney): void {
  money = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}

export const getRoundMoney = (): RoundMoney | null => (running ? money : null);
export const useRoundMoney = (): RoundMoney | null => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getRoundMoney);

/** Again for the same round, after a reload: goes on from where it was */
export function beginRoundMoney(round: string, converters: number): void {
  running = true;
  set(money?.round === round ? money : { round, earned: 0, dropped: 0, banked: 0, oldConverters: converters, oldStakes: 0 });
}
export function endRoundMoney(): void {
  if (!running) return;
  running = false;
  listeners.forEach((fn) => fn());
}
export function noteDropped(amount: number): void {
  if (running && money) set({ ...money, dropped: money.dropped + amount });
}
/** How many of the converters sold now were cut out in this round */
export function takeFreshConverters(sold: number): number {
  if (!running || !money) return sold;
  const old = Math.min(sold, money.oldConverters);
  if (money.oldConverters) set({ ...money, oldConverters: 0 });
  return sold - old;
}

onMoney(({ kind, amount, counts }) => {
  if (!running || !money) return;
  if (kind === 'deposit') set({ ...money, banked: money.banked + amount });
  else if (kind === 'stake') {
    const earned = Math.max(money.dropped, money.earned - amount);
    set({ ...money, earned, oldStakes: money.oldStakes + amount - (money.earned - earned) });
  } else if (kind === 'win') {
    const back = Math.min(counts, money.oldStakes);
    set({ ...money, earned: money.earned + counts - back, oldStakes: money.oldStakes - back });
  }
  else set({ ...money, earned: money.earned + counts });
});
