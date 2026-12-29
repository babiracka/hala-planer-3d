import { useSyncExternalStore } from 'react';
import { makeRecordBook } from '../utils/speedRecords';
import { JUMPS, type StuntJump } from './jumps';
import { modeKey } from '../mode/gameMode';

/** Our longest flights. The book of the speed records keeps metres here; only our own */
export const jumpRecords = makeRecordBook(modeKey('planer_hali_skoki_v1'), JUMPS.length);

export const starsOf = (jump: StuntJump, metres: number | null): number => (metres === null ? 0 : jump.stars.filter((s) => metres >= s).length);
export const metresText = (m: number): string => m.toFixed(1).replace('.', ',');

/** What the HUD shows. Written by the driving loop, only when something visible changes */
export interface StuntFlight { jump: number; metres: number; height: number }
export interface StuntResult {
  jump: number;
  /** Null = it did not work, `why` says what went wrong */
  why: string | null;
  metres: number;
  kmh: number;
  seconds: number;
  stars: number;
  /** Our best before this one, null = the first one */
  before: number | null;
  prize: number;
}
export interface StuntView { flight: StuntFlight | null; result: StuntResult | null }

let view: StuntView = { flight: null, result: null };
const listeners = new Set<() => void>();
export const getStuntView = (): StuntView => view;
export function setStuntView(next: StuntView): void {
  view = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useStuntView = (): StuntView => useSyncExternalStore(subscribe, getStuntView);
