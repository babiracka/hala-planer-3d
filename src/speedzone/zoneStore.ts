import { useSyncExternalStore } from 'react';

/** What the HUD shows. Written by the driving loop, only when something visible changes */
export interface ZoneRun {
  zone: number;
  /** Average so far (km/h, whole) */
  avg: number;
  /** Way done (%) and what is left (hundreds of metres) */
  done: number;
  left: number;
}
export interface ZoneResult {
  zone: number;
  kmh: number;
  /** Time between the cameras, unrounded */
  seconds: number;
  stars: number;
  /** Our best before this run, null = the first one */
  before: number | null;
  prize: number;
}
export interface ZoneView { run: ZoneRun | null; result: ZoneResult | null }

let view: ZoneView = { run: null, result: null };
const listeners = new Set<() => void>();
export const getZoneView = (): ZoneView => view;
export function setZoneView(next: Partial<ZoneView>): void {
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
export const subscribeZoneView = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useZoneView = (): ZoneView => useSyncExternalStore(subscribeZoneView, getZoneView);
