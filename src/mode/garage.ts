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

/** Ids that the shop and the used-car lot give; the default hall has names instead, the same for everybody */
const isBoughtId = (id: string): boolean => /-\d{13}(-\d+)?$/.test(id) || id.startsWith('komis-');
const isLasting = (o: SceneObject): boolean => !isTestCar(o.id) && !isExamCar(o.id) && (!isStolen(o.id) || isOnSite(o.x, o.z));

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
