import { useSyncExternalStore } from 'react';
import { hash } from '../police/posts';
import type { Offer } from './offers';
import { FAULT } from './past';

/** Looking a car over before buying it. The seller has only so much time, and it does not do for everything */
export const MINUTES = 24;
export const COST = { gauge: 3, under: 8, drive: 10 } as const;
/** Where the gauge can be put. The first three are at the front */
export const PANELS = ['Maska', 'Lewy błotnik', 'Prawy błotnik', 'Lewe drzwi', 'Prawe drzwi', 'Klapa'] as const;

export interface Look {
  /** Minutes the seller still has */
  left: number;
  /** Faults seen so far, and those already used to beat the price down */
  found: number;
  argued: number;
  /** Micrometres of paint by panel */
  gauge: Readonly<Record<number, number>>;
  under: boolean;
  drove: boolean;
  /** Far enough at the wheel for everything to come out */
  far: boolean;
}
const FRESH: Look = { left: MINUTES, found: 0, argued: 0, gauge: {}, under: false, drove: false, far: false };

/** By offer: nobody gets more time by walking away and coming back */
const looks = new Map<string, Look>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const lookAt = (o: Offer): Look => looks.get(o.id) ?? FRESH;
export const useLook = (o: Offer): Look => useSyncExternalStore(subscribe, () => lookAt(o));
function change(o: Offer, next: Partial<Look>): void {
  looks.set(o.id, { ...lookAt(o), ...next });
  listeners.forEach((fn) => fn());
}

/** Two of the three panels at the end that was hit have filler under the paint */
function filler(o: Offer, panel: number): number {
  const end = panel < 3 ? FAULT.front : FAULT.rear;
  if (!(o.faults & end)) return 0;
  return Math.floor(hash(o.slot + 50, Number(o.id.split('-')[0])) * 3) === panel % 3 ? 0 : end;
}
export const FACTORY = 180;
export function measure(o: Offer, panel: number): void {
  const look = lookAt(o);
  if (look.left < COST.gauge || panel in look.gauge) return;
  const bit = filler(o, panel);
  const r = hash(Number(o.id.split('-')[0]) + panel, o.slot + 60);
  const um = Math.round(bit ? 450 + r * 1100 : 95 + r * 60);
  change(o, { left: look.left - COST.gauge, found: look.found | bit, gauge: { ...look.gauge, [panel]: um } });
}
export function lookUnder(o: Offer): void {
  const look = lookAt(o);
  if (look.left < COST.under || look.under) return;
  change(o, { left: look.left - COST.under, under: true, found: look.found | (o.faults & (FAULT.oil | FAULT.noCat)) });
}
export const canDrive = (look: Look): boolean => !look.drove && look.left >= COST.drive;
export const startedDrive = (o: Offer): void => change(o, { left: lookAt(o).left - COST.drive, drove: true });
export const droveFar = (o: Offer): void => { if (!lookAt(o).far) change(o, { far: true }); };
/** Noticed at the wheel. True when it was not known yet */
export function notice(o: Offer, bits: number): boolean {
  const { found } = lookAt(o);
  const seen = o.faults & bits;
  if ((found | seen) === found) return false;
  change(o, { found: found | seen });
  return true;
}
export const argue = (o: Offer): void => change(o, { argued: lookAt(o).found });
