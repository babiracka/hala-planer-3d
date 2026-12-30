import { useSyncExternalStore } from 'react';
import { modeKey } from '../mode/gameMode';

/** What the police HUD shows. Written by the driving loop, only when something visible changes */
export interface Fine { text: string; amount: number; points: number }
export interface RadarCard {
  radar: number;
  kmh: number;
  limit: number;
  /** 0 = within the limit */
  fine: number;
  /** Our best here before this pass (km/h), null = the first one */
  before: number | null;
}
export interface PoliceView {
  /** 0 = not wanted */
  stars: number;
  /** Does the police see us right now? */
  seen: boolean;
  /** How far we are from having shaken them off, and from being stopped (0-20, steps of 5 %) */
  away: number;
  stop: number;
  /** How well a patrol has already made out our wanted car (1-20), 0 = nobody looks */
  stare: number;
  /** Speed limit here (km/h), 0 = unknown or not driving */
  limit: number;
  speeding: boolean;
  /** Fines gathered during this chase (zł) */
  pending: number;
  /** After being caught */
  ticket: Fine[] | null;
  /** What came of looking at the car then, '' = nothing */
  papers: string;
  /** Penalty points and the licence then, '' = no points */
  licence: string;
  /** Paid in cash at the roadside: no prison */
  paid: boolean;
  /** Stopped, and they still listen: what they say, two excuses, the fine, and a bribe with how likely they take it (0-1); null = not enough cash */
  talk: { hello: string; excuses: string[]; fine: number; bribe: { price: number; chance: number } | null } | null;
  /** Cash taken away then (zł) */
  seized: number;
  card: RadarCard | null;
  /** Goes up with every picture a camera takes */
  flash: number;
}

const EMPTY: PoliceView = { stars: 0, seen: false, away: 0, stop: 0, stare: 0, limit: 0, speeding: false, pending: 0, ticket: null, papers: '', licence: '', paid: false, talk: null, seized: 0, card: null, flash: 0 };
let view = EMPTY;
const listeners = new Set<() => void>();

export const getPoliceView = (): PoliceView => view;
export function setPoliceView(next: Partial<PoliceView>): void {
  if ((Object.keys(next) as Array<keyof PoliceView>).every((k) => next[k] === view[k])) return;
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
export const resetPoliceView = (): void => setPoliceView({ ...EMPTY, flash: view.flash });
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const usePoliceView = (): PoliceView => useSyncExternalStore(subscribe, getPoliceView);

// --- what has come together on this device -------------------------------------------------------

const KEY = modeKey('planer_hali_mandaty_v1');
export interface PoliceTotals { fines: number; caught: number; escaped: number }
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
let totals: PoliceTotals = { fines: 0, caught: 0, escaped: 0 };
try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PoliceTotals>;
  totals = { fines: count(raw.fines), caught: count(raw.caught), escaped: count(raw.escaped) };
} catch { /* a fresh start */ }

export const getPoliceTotals = (): PoliceTotals => totals;
export function addPoliceTotals(more: Partial<PoliceTotals>): void {
  totals = { fines: totals.fines + (more.fines ?? 0), caught: totals.caught + (more.caught ?? 0), escaped: totals.escaped + (more.escaped ?? 0) };
  try { localStorage.setItem(KEY, JSON.stringify(totals)); } catch { /* for this session only */ }
}
