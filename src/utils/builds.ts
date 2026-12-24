import type { ObjectKind } from '../types';
import { CarTuning, sanitizeTuning } from './carTuning';
import { SETUP_NAME_MAX } from './setups';

/** A whole car (every part, setting, sticker and the paint) kept on this device; fits only the same model */
export interface SavedBuild {
  name: string;
  kind: ObjectKind;
  color: string;
  /** undefined = factory car */
  tuning?: CarTuning;
}

const STORAGE_KEY = 'planer_hali_builds_v1';
/** Per car model */
export const MAX_BUILDS = 12;

export function loadBuilds(): SavedBuild[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b): b is SavedBuild => Boolean(b) && typeof b.name === 'string' && typeof b.kind === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(b.color))
      // Limits of a particular car are checked again when the build goes onto it
      .map((b) => ({ name: b.name.slice(0, SETUP_NAME_MAX), kind: b.kind, color: b.color, tuning: sanitizeTuning(b.tuning, '') }));
  } catch {
    return [];
  }
}

/** Returns false when the browser refuses to keep it (private mode, full storage) */
export function storeBuilds(list: readonly SavedBuild[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
