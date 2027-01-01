import { useSyncExternalStore } from 'react';
import { acquireUiModal } from '../utils/uiModal';
import { isSurvivalOn } from './survival';
import { modeKey } from '../mode/gameMode';

/**
 * Hunger, tiredness and alcohol of the local player. They never kill: hunger leaves less breath for sprinting,
 * tiredness shuts the eyes for a moment, alcohol makes the car and the legs wander, and the police can tell.
 */
const KEY = modeKey('planer_hali_potrzeby_v1');
const MAX = 100;
/** From full to nothing (s of play) */
const FOOD_S = 200 * 60;
const REST_S = 280 * 60;
export const HUNGRY = 30;
export const TIRED = 35;
const DROWSY = 15;
/** Promille: of one beer, burnt per second, what the police let pass and where the barman stops pouring */
const BEER = 0.35;
const SOBER_PER_S = 0.15 / 60;
export const LEGAL = 0.2;
const TOO_DRUNK = 2;
const NAP_MS = 5000;
const NAP_SOBERS = 0.6;
const SAVE_MS = 15_000;

const share = (v: unknown, or: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : or);
let food = MAX;
let rest = MAX;
let promille = 0;
try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
  food = share(raw?.food, MAX, MAX);
  rest = share(raw?.rest, MAX, MAX);
  promille = share(raw?.promille, 0, 4);
} catch { /* start fresh */ }

let asleep = false;
let savedAt = 0;
function save(): void {
  savedAt = performance.now();
  try { localStorage.setItem(KEY, JSON.stringify({ food: Math.round(food), rest: Math.round(rest), promille: Math.round(promille * 100) / 100 })); } catch { /* not kept */ }
}

export interface NeedsView { food: number; rest: number; /** One digit after the point */ promille: number; asleep: boolean; drowsy: boolean }
const look = (): NeedsView => ({
  food: Math.ceil(food), rest: Math.ceil(rest), promille: Math.round(promille * 10) / 10, asleep, drowsy: isSurvivalOn() && rest < DROWSY,
});
let view = look();
const listeners = new Set<() => void>();
function publish(): void {
  const next = look();
  if ((Object.keys(next) as Array<keyof NeedsView>).every((k) => next[k] === view[k])) return;
  view = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useNeeds = (): NeedsView => useSyncExternalStore(subscribe, () => view);

/** Every frame of the walkthrough */
export function stepNeeds(dt: number): void {
  if (isSurvivalOn()) {
    food = Math.max(0, food - (MAX / FOOD_S) * dt);
    rest = Math.max(0, rest - (MAX / REST_S) * dt);
  }
  promille = Math.max(0, promille - SOBER_PER_S * dt);
  if (performance.now() - savedAt > SAVE_MS) save();
  publish();
}

export function eat(foodUp: number, restUp: number): void {
  food = Math.min(MAX, food + foodUp);
  rest = Math.min(MAX, rest + restUp);
  save();
  publish();
}
export const canDrink = (): boolean => promille < TOO_DRUNK;
export function drinkBeer(): void {
  promille += BEER;
  eat(4, 0);
}
export const promilleNow = (): number => promille;
export const isOverLimit = (): boolean => promille > LEGAL;

/** Most stamina there can be (%) */
export const staminaCap = (): number => (isSurvivalOn() ? 40 + 60 * Math.min(1, food / HUNGRY) : MAX);

/** -1..1 times how drunk: which way things wander right now. 0 when sober enough */
export function sway(): number {
  if (promille <= LEGAL) return 0;
  const t = performance.now() / 1000;
  return (Math.sin(t * 0.9) * 0.6 + Math.sin(t * 0.37 + 2) * 0.4) * Math.min(1, promille / 1.6);
}

/** In a parked car. The keys are off meanwhile */
export function nap(): void {
  if (asleep) return;
  asleep = true;
  const wake = acquireUiModal();
  publish();
  window.setTimeout(() => {
    asleep = false;
    wake();
    rest = MAX;
    promille = Math.max(0, promille - NAP_SOBERS);
    save();
    publish();
  }, NAP_MS);
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __needs?: unknown }).__needs = {
    view: () => view, set: (f: number, r: number, p: number) => { [food, rest, promille] = [f, r, p]; publish(); },
  };
}
