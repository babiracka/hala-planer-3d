import { useSyncExternalStore } from 'react';

/** The planner without perspective: parallel lines stay parallel and sizes do not depend on the distance */
const KEY = 'planer_hali_ortho';

let on = load();
const listeners = new Set<() => void>();

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function toggleOrtho(): void {
  on = !on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch { /* until the page is closed */ }
  listeners.forEach((l) => l());
}

export const useOrtho = (): boolean =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, () => on);
