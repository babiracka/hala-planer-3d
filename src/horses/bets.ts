import { useSyncExternalStore } from 'react';
import { isEconomyOn, noteMoney, stakeCash, winCash } from '../economy/wallet';
import { exactChance, FIELD, getRace, isOfficial, openRace, type Race } from './races';
import { modeKey } from '../mode/gameMode';

/** Bets of this player, kept in this browser like the wallet: a race is paid out after a reload too */
export type BetKind = 'win' | 'top3' | 'exact';
export interface Bet {
  race: number;
  kind: BetKind;
  /** Numbers of the horses from 0: one, or the first and the second */
  picks: readonly number[];
  stake: number;
  /** Times the stake, as it was when the bet was made */
  odds: number;
}
export const KINDS: Readonly<Record<BetKind, { name: string; rule: string }>> = {
  win: { name: 'Zwycięzca', rule: 'Twój koń musi wygrać' },
  top3: { name: 'Miejsce', rule: 'Wystarczy, że będzie w pierwszej trójce' },
  exact: { name: 'Dwójka', rule: 'Wskaż pierwszego i drugiego, w tej kolejności' },
};
/** On one race altogether (zł) */
export const LIMIT = 5000;
/** What the office pays back on average, and the most it pays for one złoty */
const PAYS_BACK = 0.9;
const MAX_ODDS = 150;

export function oddsOf(race: Race, kind: BetKind, picks: readonly number[]): number {
  const r = race.runners[picks[0]];
  const chance = kind === 'win' ? r.win : kind === 'top3' ? r.top3 : exactChance(race.runners.map((x) => x.win), picks[0], picks[1]);
  return Math.max(1.05, Math.min(MAX_ODDS, Math.floor((PAYS_BACK / chance) * 20) / 20));
}
export const oddsText = (odds: number): string => `×${odds.toFixed(2).replace('.', ',')}`;

/** What a bet pays with the stake, 0 = lost */
export function payout(bet: Bet, order: readonly number[]): number {
  const at = order.indexOf(bet.picks[0]);
  const won = bet.kind === 'win' ? at === 0 : bet.kind === 'top3' ? at < 3 : at === 0 && order[1] === bet.picks[1];
  return won ? Math.round(bet.stake * bet.odds) : 0;
}

const KEY = modeKey('planer_hali_totalizator_v1');
const isBet = (b: Partial<Bet> | null): b is Bet =>
  Boolean(b) && Number.isInteger(b!.race) && typeof b!.kind === 'string' && Object.keys(KINDS).includes(b!.kind)
  && Array.isArray(b!.picks) && b!.picks.length === (b!.kind === 'exact' ? 2 : 1) && b!.picks.every((p) => Number.isInteger(p) && p >= 0 && p < FIELD)
  && typeof b!.stake === 'number' && b!.stake > 0 && b!.stake <= LIMIT && typeof b!.odds === 'number' && b!.odds >= 1 && b!.odds <= MAX_ODDS;

let bets: readonly Bet[] = [];
/** Without storage: only what this tab knows */
let stored = true;
function read(): readonly Bet[] {
  if (!stored) return bets;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isBet) : [];
  } catch { return []; }
}
bets = read();
const listeners = new Set<() => void>();
function set(next: readonly Bet[]): void {
  bets = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); stored = true; } catch { stored = false; }
  listeners.forEach((fn) => fn());
}
export const useBets = (): readonly Bet[] => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => bets);

export const stakedOn = (list: readonly Bet[], race: number): number => list.reduce((sum, b) => sum + (b.race === race ? b.stake : 0), 0);

/** False = too late, over the limit or not enough cash; nothing is taken then */
export function placeBet(race: number, kind: BetKind, picks: readonly number[], stake: number): boolean {
  const now = read();
  if (race !== openRace() || stakedOn(now, race) + stake > LIMIT || !stakeCash(stake)) return false;
  const same = now.find((b) => b.race === race && b.kind === kind && b.picks.join() === picks.join());
  set(same
    ? now.map((b) => (b === same ? { ...b, stake: b.stake + stake } : b))
    : [...now, { race, kind, picks: [...picks], stake, odds: oddsOf(getRace(race), kind, picks) }]);
  return true;
}

/** Pays out the races that are over. Null = none of ours was */
export function settle(): { staked: number; paid: number } | null {
  if (!bets.length || !isEconomyOn()) return null;
  // Another tab may have been faster
  const now = read();
  const over = now.filter((b) => isOfficial(b.race));
  if (!over.length) { if (now.length !== bets.length) set(now); return null; }
  set(now.filter((b) => !over.includes(b)));
  const staked = over.reduce((sum, b) => sum + b.stake, 0);
  const paid = over.reduce((sum, b) => sum + payout(b, getRace(b.race).order), 0);
  winCash(paid);
  noteMoney(paid - staked, paid ? 'Totalizator: trafiony zakład' : 'Totalizator: koń zawiódł');
  return { staked, paid };
}
