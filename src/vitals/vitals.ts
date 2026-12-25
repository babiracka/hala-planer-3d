import { useSyncExternalStore } from 'react';
import { closingSpeedOf, peekCarDamage } from '../utils/carDamage';
import { staminaCap, stepNeeds } from '../needs/needs';
import { acquireUiModal } from '../utils/uiModal';

/**
 * Health and stamina of the local player; nobody else in the room sees them. Health goes down in heavy crashes
 * (also as a passenger) and when a car runs us over, and comes back after a while. At zero we pass out for a few
 * seconds on the spot. Stamina is what sprinting on foot costs.
 */

const MAX = 100;

/** Closing speed (m/s) a body takes without harm, about 27 km/h: the same as where car parts start to come off */
const SAFE_SPEED = 7.5;
/** Health lost per m/s above it: 50 km/h into a wall costs about 30, 100 km/h all of it */
const CRASH_HARM = 5;
/** On foot any hit hurts: health lost at once, and per m/s of the launch (11 m/s at most) */
const RUN_OVER_BASE = 10;
const RUN_OVER_HARM = 5;
/** Bounces of one crash (s): only what is above the hardest one so far counts */
const SAME_CRASH_S = 0.5;

const HEAL_DELAY_S = 10;
const HEAL_PER_S = 3;
const KNOCKOUT_MS = 4500;
const WAKE_HEALTH = 40;

const SPRINT_PER_S = MAX / 9;
const REST_PER_S = MAX / 7;
const REST_DELAY_S = 0.8;
/** Out of breath: no sprinting until this much is back */
const SECOND_WIND = 30;

let health = MAX;
let stamina = MAX;
let winded = false;
let sinceHurt = Infinity;
let sinceSprint = Infinity;
let wake: (() => void) | null = null;
const crash = { at: -1e9, seen: -1e9, loss: 0 };

/** Whole percents, so that the HUD renders only when a number on it changes. `hits` counts the times we got hurt */
export interface VitalsView { health: number; stamina: number; winded: boolean; out: boolean; hits: number }
let view: VitalsView = { health: MAX, stamina: MAX, winded: false, out: false, hits: 0 };
const listeners = new Set<() => void>();
function publish(hits = view.hits): void {
  const next: VitalsView = { health: Math.ceil(health), stamina: Math.ceil(stamina), winded, out: wake !== null, hits };
  if (next.health === view.health && next.stamina === view.stamina && next.winded === view.winded && next.out === view.out && hits === view.hits) return;
  view = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useVitals = (): VitalsView => useSyncExternalStore(subscribe, () => view);

/** Unconscious: the car brakes by itself, the keys are off */
export const isKnockedOut = (): boolean => wake !== null;

function hurt(loss: number): void {
  if (loss <= 0 || wake) return;
  health = Math.max(0, health - loss);
  sinceHurt = 0;
  if (health <= 0) {
    wake = acquireUiModal();
    // A timer, not the frame loop: the keys must come back even if the walkthrough is left meanwhile
    window.setTimeout(() => {
      wake?.();
      wake = null;
      health = WAKE_HEALTH;
      publish();
    }, KNOCKOUT_MS);
  }
  publish(view.hits + 1);
}

/** A car hit us on foot and threw us at this speed (m/s) */
export function hurtByCar(launchSpeed: number): void {
  hurt(RUN_OVER_BASE + launchSpeed * RUN_OVER_HARM);
}

/** The damage model already knows every hit of the car, by us or by others, also when somebody else drives */
function feelCrash(carId: string): void {
  const hit = peekCarDamage(carId)?.lastImpact;
  const now = performance.now() / 1000;
  if (!hit || hit.time === crash.seen) return;
  crash.seen = hit.time;
  // An old dent of a car we have just got into
  if (now - hit.time > 1) return;
  if (hit.time - crash.at > SAME_CRASH_S) {
    crash.at = hit.time;
    crash.loss = 0;
  }
  const loss = (closingSpeedOf(hit.severity) - SAFE_SPEED) * CRASH_HARM;
  if (loss <= crash.loss) return;
  hurt(loss - crash.loss);
  crash.loss = loss;
}

/** On foot: is there breath to run? Asked every frame, `wanted` = the key is down and we are moving */
export function trySprint(wanted: boolean, dt: number): boolean {
  if (!wanted || winded) return false;
  stamina = Math.max(0, stamina - SPRINT_PER_S * dt);
  sinceSprint = 0;
  if (stamina <= 0) winded = true;
  return true;
}

/** Every frame of the walkthrough. `carId`: the car we sit in, at the wheel or not */
export function stepVitals(carId: string | null, dt: number): void {
  stepNeeds(dt);
  if (carId) feelCrash(carId);
  sinceHurt += dt;
  sinceSprint += dt;
  if (!wake && sinceHurt > HEAL_DELAY_S) health = Math.min(MAX, health + HEAL_PER_S * dt);
  if (sinceSprint > REST_DELAY_S) stamina = Math.min(staminaCap(), stamina + REST_PER_S * dt);
  if (stamina >= SECOND_WIND) winded = false;
  publish();
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __vitals?: unknown }).__vitals = { view: () => view, hurt };
}
