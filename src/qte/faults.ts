import type { SceneObject } from '../types';
import { carConditionPercent, hasNoCat, leaksOil, peekCarDamage } from '../utils/carDamage';
import { getStockTire, getTireSize } from '../utils/carTuning';
import { Differential } from '../utils/tireModel';
import { pokeMm } from '../utils/wheelFitment';

/** How far a wheel may stick out of its arch (mm) */
const POKE = 10;
const WORST_CONDITION = 70;
/** From here on in WINDOW_TINTS and EXHAUST_OPTIONS nobody can look away */
const DARK_TINT = 2;
const STRAIGHT_PIPE = 2;

/** What the police and the inspector have against a car. A factory one in good shape has nothing to fear */
export function faultsOf(car: SceneObject): string[] {
  const { id, kind, tuning: t } = car;
  const found: string[] = [];
  if (leaksOil(id)) found.push('wyciek oleju');
  if (hasNoCat(id)) found.push('brak katalizatora');
  if (t) {
    if (t.exhaust >= STRAIGHT_PIPE) found.push('prosta rura');
    if (t.windowTint >= DARK_TINT) found.push('ciemne szyby');
    if (t.neon) found.push('neony');
    const [stock, tire] = [getStockTire(kind), getTireSize(kind, t)];
    const poke = (front: boolean): number => pokeMm(kind, stock, tire, t, front) ?? -Infinity;
    if (poke(true) > POKE || poke(false) > POKE) found.push('koła poza nadkolem');
    if (t.differential === Differential.Welded) found.push('spawany dyfer');
  }
  const damage = peekCarDamage(id);
  if (damage && (damage.flatTires || damage.tireOff >= 0)) found.push('opony');
  if (carConditionPercent(id) < WORST_CONDITION) found.push('rozbite nadwozie');
  return found;
}
