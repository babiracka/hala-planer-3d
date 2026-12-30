import { useSyncExternalStore } from 'react';
import { takeFreshConverters } from '../rent/roundMoney';
import { earn } from './wallet';
import { modeKey } from '../mode/gameMode';

/**
 * Catalytic converters cut out (qte/catTheft.ts) and not sold yet: what each is worth, the oldest first. Kept in this
 * browser, like the wallet. Saves from before the prices differed hold just their number.
 */
const KEY = modeKey('planer_hali_katalizatory_lup_v1');
const OLD_PRICE = 900;
const MAX = 999;

/** What may turn up under a car. About 360 zł on average: a row of parked cars gives three a minute, with no risk */
const GRADES = [
  { chance: 0.3, from: 60, to: 160, name: 'Tani zamiennik' },
  { chance: 0.5, from: 200, to: 450, name: 'Zwykły katalizator' },
  { chance: 0.17, from: 550, to: 900, name: 'Oryginał, prawie nowy' },
  { chance: 0.03, from: 1200, to: 1800, name: 'Trafiony! Pełno platyny' },
];
function roll(): { name: string; price: number } {
  let r = Math.random();
  const grade = GRADES.find((g) => (r -= g.chance) < 0) ?? GRADES[1];
  return { name: grade.name, price: Math.round((grade.from + Math.random() * (grade.to - grade.from)) / 10) * 10 };
}

let held: readonly number[] = [];
/** Without storage: only what this tab knows */
let stored = true;
function read(): readonly number[] {
  if (!stored) return held;
  let text: string | null;
  try { text = localStorage.getItem(KEY); } catch { return held; }
  try {
    const raw: unknown = JSON.parse(text ?? '0');
    if (Array.isArray(raw)) {
      return raw.filter((v): v is number => typeof v === 'number' && v > 0 && v <= 10_000).slice(0, MAX);
    }
    return Number.isInteger(raw) && (raw as number) > 0 ? Array<number>(Math.min(MAX, raw as number)).fill(OLD_PRICE) : [];
  } catch { return []; }
}
held = read();
const listeners = new Set<() => void>();
function set(next: readonly number[]): void {
  held = next.slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(held)); stored = true; } catch { stored = false; }
  listeners.forEach((fn) => fn());
}

const sum = (prices: readonly number[]): number => prices.reduce((a, b) => a + b, 0);

export const convertersHeld = (): number => held.length;
export function useConverters(): { count: number; worth: number } {
  const list = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => held);
  return { count: list.length, worth: sum(list) };
}
/** How many there are now */
export const converterCount = (): number => read().length;
/** One more, of a random grade. `count` and `worth`: of all that are held now */
export function addConverter(): { name: string; price: number; count: number; worth: number } {
  const found = roll();
  // Another tab may have sold some meanwhile
  set([...read(), found.price]);
  return { ...found, count: held.length, worth: sum(held) };
}
export function sellConverters(): void {
  const sold = read();
  const n = sold.length;
  set([]);
  // Those from before the rent round are the oldest, so the fresh ones are at the end
  if (n > 0) earn(sum(sold), `Katalizatory: ${n} szt.`, sum(sold.slice(n - takeFreshConverters(n))));
}
