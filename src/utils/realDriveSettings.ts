import { useSyncExternalStore } from 'react';
import type { ObjectKind } from '../types';

/** Trial of the realistic driving mode: off by default, remembered on this device */
const KEY = 'planer_hali_real_driving_v1';
let on = false;
try { on = localStorage.getItem(KEY) === 'on'; } catch { /* no storage */ }
const listeners = new Set<() => void>();

/** Cars that have the data for it (realDrive.ts) */
export const hasRealDriving = (kind: ObjectKind): boolean => kind === 'bmw_e46_coupe' || kind === 'bmw_e46_compact';

/** Is this car driven by the realistic physics? Its times and records do not count */
export const isRealDriving = (kind: ObjectKind): boolean => on && hasRealDriving(kind);

export function toggleRealDriving(): void {
  on = !on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useRealDriving = (): boolean => useSyncExternalStore(subscribe, () => on);

/** Set by the driving loop every frame: records and the league look here */
let running = false;
export function setRealRun(now: boolean): void {
  if (now === running) return;
  running = now;
  listeners.forEach((fn) => fn());
}
export const isRealRun = (): boolean => running;
export const useRealRun = (): boolean => useSyncExternalStore(subscribe, () => running);
