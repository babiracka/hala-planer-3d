import { isOnSite } from '../city/bounds';
import { isTestCar } from '../dealer/past';
import { isStolen } from '../economy/theft';
import { isExamCar } from '../licence/exam';
import { withoutRent } from '../rent/rentItems';
import type { SceneObject } from '../types';
import { sanitizeLayoutPayload } from '../utils/sanitizeLayout';
import { isNormalMode, modeKey } from './gameMode';

/**
 * In the normal mode the hall saves itself: what was paid for must not depend on a button. In somebody else's room the
 * hall on the screen is theirs, so there only the things bought meanwhile get into the save.
 */
export const LAYOUT_KEY = modeKey('planer_hali_3d_layout_v13');

/** The hall on the screen is our own one */
let home = true;
export const isHomeHall = (): boolean => home;
export function setHomeHall(on: boolean): void { home = on; }

/** The player has not picked the first car yet: the ones on offer are not theirs, and a reload shows the choice again */
let starterDue = false;
export function setStarterDue(on: boolean): void { starterDue = on; }
export const STARTER_PREFIX = 'starter-';

/** Ids that the shop, the used-car lot and the choice of the first car give; the default hall has names instead, the same for everybody */
export const isBoughtId = (id: string): boolean => /-\d{13}(-\d+)?$/.test(id) || id.startsWith('komis-') || id.startsWith(STARTER_PREFIX);
const isLasting = (o: SceneObject): boolean => !(starterDue && o.id.startsWith(STARTER_PREFIX)) && !isTestCar(o.id) && !isExamCar(o.id) && (!isStolen(o.id) || isOnSite(o.x, o.z));

let written = '';
function write(objects: readonly SceneObject[]): void {
  const json = JSON.stringify(objects);
  if (json === written) return;
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), liftHeight: 0, objects }));
    written = json;
  } catch { /* full or blocked: the next time maybe */ }
}
function read(): SceneObject[] | null {
  try { return sanitizeLayoutPayload(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null'))?.objects ?? null; } catch { return null; }
}

/** Now and then, and when the page closes */
export function saveGarage(objects: SceneObject[]): void {
  if (!isNormalMode()) return;
  if (home) return write(withoutRent(objects).filter(isLasting));
  const saved = read();
  if (!saved) return;
  // Paint, tuning, fuel and repairs of our cars come along; where they stand at home stays
  write(saved.map((o) => {
    const now = isBoughtId(o.id) ? objects.find((other) => other.id === o.id) : undefined;
    return now ? { ...now, x: o.x, z: o.z, y: o.y, rotationY: o.rotationY } : o;
  }));
}

/** Bought in somebody else's hall: it waits for us at home too */
export function keepInGarage(things: readonly SceneObject[]): void {
  if (!isNormalMode() || home) return;
  const ids = new Set(things.map((o) => o.id));
  write([...(read() ?? []).filter((o) => !ids.has(o.id)), ...things]);
}
export function dropFromGarage(id: string): void {
  if (!isNormalMode() || home) return;
  const saved = read();
  if (saved?.some((o) => o.id === id)) write(saved.filter((o) => o.id !== id));
}
/** In somebody else's room: takes things out of our own hall, which is not on the screen */
export function takeFromGarage(wanted: (o: SceneObject) => boolean): SceneObject[] {
  if (!isNormalMode() || home) return [];
  const saved = read() ?? [];
  const taken = saved.filter(wanted);
  if (taken.length > 0) write(saved.filter((o) => !wanted(o)));
  return taken;
}
