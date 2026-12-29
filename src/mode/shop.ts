import { showCityNotice } from '../city/cityNotice';
import { funds, getWallet, isEconomyOn, pay, zl } from '../economy/wallet';
import { worth } from '../dealer/offers';
import { PER_PIECE } from '../planner/costs';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { STOCK_POWER_HP } from '../utils/carTuning';
import { isNormalMode } from './gameMode';
import { levelBlock } from './levels';

/** The catalogue of the planner in the normal mode: things cost money, and strong cars wait for a level */

/** New from the catalogue is dearer than used from the lot, but nothing is wrong with it */
const NEW_CAR = 1.3;
const CHEAPEST_CAR = 2_500;
const ANYTHING_ELSE = 200;

export const isCarKind = (kind: ObjectKind): boolean => CATALOG[kind].category === 'car';
export const powerOf = (kind: ObjectKind): number => STOCK_POWER_HP[kind] ?? 120;

export function shopPrice(kind: ObjectKind): number {
  // Ducts, cables and holes are drawn by the metre: too much counting for a game
  if (!isNormalMode() || kind === 'installation' || kind === 'rent') return 0;
  return isCarKind(kind) ? Math.max(CHEAPEST_CAR, Math.round((worth(kind) * NEW_CAR) / 100) * 100) : PER_PIECE[kind] ?? ANYTHING_ELSE;
}

/** Why this car is not for us yet, null = go ahead. Always null in the creative mode */
export const carBlock = (kind: ObjectKind): string | null => (isCarKind(kind) ? levelBlock(powerOf(kind), getWallet().earned) : null);

/** The lot's man drives the car to the hall for us (zł) */
export const deliveryFee = (): number => (isNormalMode() && isEconomyOn() ? 300 : 0);

/** Pays for all of it or for nothing. True: they are ours */
export function buyThings(things: ReadonlyArray<Pick<SceneObject, 'kind'>>): boolean {
  if (!isNormalMode()) return true;
  const block = things.map((t) => carBlock(t.kind)).find((why) => why !== null);
  if (block) { showCityNotice(block); return false; }
  const sum = things.reduce((all, t) => all + shopPrice(t.kind), 0);
  if (!isEconomyOn() || sum === 0) return true;
  if (pay(sum, things.length === 1 ? `Kupione: ${CATALOG[things[0].kind].shortName}` : `Kupione rzeczy: ${things.length}`)) return true;
  showCityNotice(`To kosztuje ${zl(sum)}, masz ${zl(funds())}`);
  return false;
}
