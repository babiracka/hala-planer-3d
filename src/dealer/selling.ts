import { roundPrice } from '../economy/theft';
import { hasNoCat, leaksOil, PAPERS, papersOf, carConditionPercent } from '../utils/carDamage';
import type { SceneObject } from '../types';
import { roundNow, TAKES_OFF, worth } from './offers';
import { FAULT, isHot } from './past';
import { modeKey } from '../mode/gameMode';

/** What the lot gives for a player's car. Their gauge does not lie */
const MARGIN = 0.6;
/** Cars from the hall's catalogue cost nothing, so they are worth little here */
const NO_PAPERTRAIL = 0.35;
export interface Bid { price: number; reasons: string[] }

export function bidFor(car: SceneObject): Bid {
  const condition = carConditionPercent(car.id);
  const reasons: string[] = [];
  let sum = worth(car.kind) * MARGIN * Math.max(0.2, condition / 100);
  if (condition < 100) reasons.push(`Stan nadwozia ${condition}%`);
  const known: Array<[boolean, number, string]> = [
    [hasNoCat(car.id), FAULT.noCat, 'Brak katalizatora'],
    [leaksOil(car.id), FAULT.oil, 'Cieknie olej'],
    [papersOf(car.id) === PAPERS.taken, FAULT.papers, 'Brak ważnego przeglądu'],
    [isHot(car), FAULT.stolen, 'Kradzione, więc po cichu'],
  ];
  let off = 0;
  for (const [is, bit, text] of known) if (is) { off += TAKES_OFF[bit]; reasons.push(text); }
  sum *= 1 - off;
  if (!car.past) { sum *= NO_PAPERTRAIL; reasons.push('Bez umowy kupna'); }
  return { price: roundPrice(sum), reasons };
}

/** They buy one car for each new set of offers */
const KEY = modeKey('planer_hali_komis_v1');
export const hasBoughtNow = (): boolean => { try { return localStorage.getItem(KEY) === String(roundNow()); } catch { return false; } };
export const noteBought = (): void => { try { localStorage.setItem(KEY, String(roundNow())); } catch { /* full or blocked: then it buys again */ } };
