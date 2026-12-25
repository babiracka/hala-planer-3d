import { useSyncExternalStore } from 'react';

/** Cars whose bonnet is open here. Not saved and not sent to the others */
const open = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export const isHoodOpen = (carId: string): boolean => open.has(carId);
export function setHoodOpen(carId: string, on: boolean): void {
  if (open.has(carId) === on) return;
  if (on) open.add(carId);
  else open.delete(carId);
  listeners.forEach((fn) => fn());
}
export const useHoodOpen = (carId: string): boolean => useSyncExternalStore(subscribe, () => open.has(carId));
