import { useSyncExternalStore } from 'react';
import type { SceneObject } from '../types';
import { sanitizeObjects } from '../utils/sanitizeLayout';

/** Several objects kept together in the player's own part of the catalogue */
export interface SavedSet { id: string; name: string; objects: SceneObject[] }

const KEY = 'planer_hali_zestawy_v1';
const MAX_SETS = 40;
const MAX_NAME = 40;

let sets: readonly SavedSet[] = load();
const listeners = new Set<() => void>();

function load(): SavedSet[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_SETS).flatMap((s, i): SavedSet[] => {
      const objects = sanitizeObjects(s?.objects);
      return objects.length > 0 && typeof s.name === 'string' ? [{ id: `${i}-${s.id}`.slice(0, 40), name: s.name.slice(0, MAX_NAME), objects }] : [];
    });
  } catch {
    return [];
  }
}

/** false: there is no room for it */
function store(next: readonly SavedSet[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return false;
  }
  sets = next;
  listeners.forEach((l) => l());
  return true;
}

export function saveSet(name: string, objects: readonly SceneObject[]): boolean {
  if (sets.length >= MAX_SETS || objects.length === 0) return false;
  return store([...sets, { id: String(Date.now()), name: name.trim().slice(0, MAX_NAME) || `Zestaw ${sets.length + 1}`, objects: [...objects] }]);
}
export const deleteSet = (id: string): boolean => store(sets.filter((s) => s.id !== id));

export const useSets = (): readonly SavedSet[] =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, () => sets);
