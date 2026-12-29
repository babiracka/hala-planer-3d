import { useSyncExternalStore } from 'react';

/** A layer of the planner turned on and off in the menu "Widok" */
export function savedSwitch(key: string, on = true): { toggle: () => void; use: () => boolean } {
  try {
    const saved = localStorage.getItem(key);
    if (saved) on = saved === '1';
  } catch { /* no storage */ }
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  };
  return {
    toggle: () => {
      on = !on;
      try {
        localStorage.setItem(key, on ? '1' : '0');
      } catch { /* until the page is closed */ }
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, () => on),
  };
}
