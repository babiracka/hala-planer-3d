import { useSyncExternalStore } from 'react';
import { takeFreshConverters } from '../rent/roundMoney';
import { earn } from './wallet';

/** Catalytic converters cut out (qte/catTheft.ts) and not sold yet. Kept in this browser, like the wallet */
const KEY = 'planer_hali_katalizatory_lup_v1';
export const CONVERTER_PRICE = 900;
const MAX = 999;

let count = 0;
/** Without storage: only what this tab knows */
let stored = true;
function read(): number {
  if (!stored) return count;
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isInteger(n) && n > 0 ? Math.min(MAX, n) : 0;
  } catch { return count; }
}
count = read();
const listeners = new Set<() => void>();
function set(next: number): void {
  count = Math.min(MAX, next);
  try { localStorage.setItem(KEY, String(count)); stored = true; } catch { stored = false; }
  listeners.forEach((fn) => fn());
}

export const convertersHeld = (): number => count;
export const useConverters = (): number => useSyncExternalStore(
  (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  () => count
);
/** How many there are now */
export const converterCount = (): number => read();
export function addConverter(): number {
  // Another tab may have sold some meanwhile
  set(read() + 1);
  return count;
}
export function sellConverters(): void {
  const n = read();
  set(0);
  if (n > 0) earn(n * CONVERTER_PRICE, `Katalizatory: ${n} szt.`, takeFreshConverters(n) * CONVERTER_PRICE);
}
