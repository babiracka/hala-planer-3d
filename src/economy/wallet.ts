/**
 * Money of this player: cash can be lost, the bank is safe. Kept in this browser only, in a room too: nobody else
 * needs to know, and there is nothing to cheat anybody out of. Switched off, everything is free again.
 * A leaf module: the driving loop, the police and the workshop all pay through it.
 */
import { useSyncExternalStore } from 'react';
import { modeKey } from '../mode/gameMode';
import { isNormalMode } from '../mode/gameMode';
import { LEVEL_BONUS, levelAt } from '../mode/levels';

const KEY = modeKey('planer_hali_portfel_v1');
const START_BANK = isNormalMode() ? 500 : 5000;
const MAX = 1e9;
/** One withdrawal from a cash machine, or what is left in the bank */
const WITHDRAWAL = 500;
/** Cars and races remembered */
const KEPT = 200;

export interface Wallet {
  on: boolean;
  cash: number;
  bank: number;
  /** Ever, for the levels of the normal mode (mode/levels.ts) */
  earned: number;
  /** What a cash machine gives out now. 0 in a rent round: what is won with it would count as earned there */
  withdrawal: number;
  /** The last change, for the HUD; `seq` goes up with each */
  last: { seq: number; amount: number; text: string } | null;
}
interface Saved {
  off?: boolean;
  cash: number;
  bank: number;
  earned?: number;
  /** Most that was ever paid for the parts of a car: they stay on the shelf when they come off */
  tuning: Array<[carId: string, zl: number]>;
  /** Races already paid out: a reload shows the results again */
  races: string[];
}

const money = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(MAX, Math.round(v))) : fallback;

function read(): Saved {
  let raw: Partial<Saved> | null = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null; } catch { /* a fresh start */ }
  return {
    off: raw?.off === true && !isNormalMode(),
    cash: money(raw?.cash, 0),
    bank: money(raw?.bank, START_BANK),
    earned: money(raw?.earned, 0),
    tuning: (Array.isArray(raw?.tuning) ? raw.tuning : [])
      .filter((t) => Array.isArray(t) && typeof t[0] === 'string').map(([id, zl]) => [id, money(zl, 0)]),
    races: (Array.isArray(raw?.races) ? raw.races : []).filter((id) => typeof id === 'string'),
  };
}

let saved = read();
/** The rent round needs money, whatever this player has chosen */
let forced = false;
const withdrawal = (): number => (forced ? 0 : Math.min(WITHDRAWAL, saved.bank));
let view: Wallet = { on: !saved.off, cash: saved.cash, bank: saved.bank, earned: saved.earned ?? 0, withdrawal: withdrawal(), last: null };
const listeners = new Set<() => void>();

function change(edit: (s: Saved) => void, amount = 0, text = ''): void {
  // Another tab may have spent some meanwhile
  try { if (localStorage.getItem(KEY)) saved = read(); } catch { /* only this tab then */ }
  edit(saved);
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* for this session only */ }
  const last = text ? { seq: (view.last?.seq ?? 0) + 1, amount, text } : view.last;
  view = { on: forced || !saved.off, cash: saved.cash, bank: saved.bank, earned: saved.earned ?? 0, withdrawal: withdrawal(), last };
  listeners.forEach((fn) => fn());
}

/** Money that comes in, is staked or goes to the bank. `counts`: how much of it was earned in this rent round */
export interface MoneyEvent { kind: 'earn' | 'win' | 'stake' | 'deposit'; amount: number; counts: number }
const watchers = new Set<(e: MoneyEvent) => void>();
export function onMoney(fn: (e: MoneyEvent) => void): () => void {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}
const tell = (kind: MoneyEvent['kind'], amount: number, counts = amount): void => watchers.forEach((fn) => fn({ kind, amount, counts }));

export const getWallet = (): Wallet => view;
export function subscribeWallet(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useWallet = (): Wallet => useSyncExternalStore(subscribeWallet, getWallet);

export const isEconomyOn = (): boolean => view.on;
export const setEconomyOn = (on: boolean): void => { if (!isNormalMode()) change((s) => { s.off = !on; }); };
export function forceEconomy(on: boolean): void {
  if (forced === on) return;
  forced = on;
  change(() => {});
}
/** Cash and bank together; without the economy money is no object */
export const funds = (): number => (view.on ? view.cash + view.bank : Infinity);
export const zl = (n: number): string => `${Math.round(n).toLocaleString('pl-PL')} zł`;

/** `counts`: the part that was earned in this rent round, all of it as a rule */
export function earn(amount: number, text: string, counts = amount): void {
  const sum = Math.round(amount);
  if (!view.on || sum <= 0) return;
  const before = view.earned;
  change((s) => { s.cash += sum; s.earned = Math.min(MAX, before + Math.max(0, Math.round(counts))); }, sum, text);
  tell('earn', sum, Math.round(counts));
  if (!isNormalMode()) return;
  let bonus = 0;
  for (let level = levelAt(before) + 1; level <= levelAt(view.earned); level++) bonus += level * LEVEL_BONUS;
  if (bonus) change((s) => { s.cash += bonus; }, bonus, 'Premia za nowy poziom');
}

/** Cash first */
function take(s: Saved, sum: number): void {
  const cash = Math.min(s.cash, sum);
  s.cash -= cash;
  s.bank = Math.max(0, s.bank - (sum - cash));
}

/** False = not enough, and nothing is taken */
export function pay(amount: number, text: string): boolean {
  const sum = Math.round(amount);
  if (!view.on || sum <= 0) return true;
  if (funds() < sum) return false;
  change((s) => take(s, sum), -sum, text);
  return true;
}

/** A stake: cash only, money in the bank has to be withdrawn first. False = not enough, and nothing is taken. The casino tells the result */
export function stakeCash(amount: number): boolean {
  const sum = Math.round(amount);
  if (!view.on || sum <= 0 || view.cash < sum) return false;
  change((s) => { s.cash = Math.max(0, s.cash - sum); });
  tell('stake', sum);
  return true;
}
/** Into the safe of the hall (rent/). False = not that much cash, and nothing is taken */
export function putInSafe(amount: number): boolean {
  const sum = Math.round(amount);
  if (!view.on || sum <= 0 || view.cash < sum) return false;
  change((s) => { s.cash = Math.max(0, s.cash - sum); }, -sum, 'Do sejfu');
  return true;
}
export function winCash(amount: number): void {
  const sum = Math.round(amount);
  if (!view.on || sum <= 0) return;
  change((s) => { s.cash += sum; });
  tell('win', sum);
}
/** Only a line in the HUD about money that has moved already */
export const noteMoney = (amount: number, text: string): void => change(() => {}, amount, text);

/** Takes whatever is there: nobody ends up in debt */
export function payFine(amount: number, text: string): void {
  const sum = Math.min(funds(), Math.round(amount));
  if (view.on && sum > 0) change((s) => take(s, sum), -sum, text);
}

/** Stopped by the police: the cash is gone, the fine comes out of the bank. Returns the cash that was taken */
export function payArrest(fine: number): number {
  if (!view.on) return 0;
  const { cash } = view;
  const sum = cash + Math.min(view.bank, Math.round(fine));
  if (sum > 0) change((s) => { s.bank = Math.max(0, s.bank - Math.round(fine)); s.cash = 0; }, -sum, 'Zatrzymanie: mandat i cała gotówka');
  return cash;
}

/** The fine paid in cash at the roadside, the rest of it stays. False = there is not enough */
export function payOnTheSpot(fine: number, text = 'Mandat zapłacony na miejscu'): boolean {
  const sum = Math.round(fine);
  if (!view.on || view.cash < sum) return false;
  change((s) => { s.cash -= sum; }, -sum, text);
  return true;
}

export function deposit(): void {
  const sum = view.cash;
  if (!view.on || sum <= 0) return;
  change((s) => { s.bank += s.cash; s.cash = 0; }, 0, `Wpłacono ${zl(sum)}`);
  tell('deposit', sum);
}
/** Out of the bank at a cash machine */
export function withdraw(): void {
  const sum = view.withdrawal;
  if (!view.on || sum <= 0) return;
  change((s) => {
    const out = Math.min(sum, s.bank);
    s.bank -= out;
    s.cash += out;
  }, 0, `Wypłacono ${zl(sum)}`);
}

export const paidTuning = (carId: string): number => saved.tuning.find(([id]) => id === carId)?.[1] ?? 0;
export function notePaidTuning(carId: string, sum: number): void {
  if (sum <= paidTuning(carId)) return;
  change((s) => { s.tuning = [...s.tuning.filter(([id]) => id !== carId), [carId, Math.round(sum)] as [string, number]].slice(-KEPT); });
}

/** True the first time only */
export function claimRace(id: string): boolean {
  if (saved.races.includes(id)) return false;
  change((s) => { s.races = [...s.races, id].slice(-KEPT); });
  return true;
}
