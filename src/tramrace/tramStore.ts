import { useSyncExternalStore } from 'react';
import { modeKey } from '../mode/gameMode';

/** What the HUD shows. Written by the driving loop, only when something visible changes */
export interface TramOffer {
  from: string;
  to: string;
  /** Way by the streets (m) */
  road: number;
  /** Whole seconds until the tram leaves */
  leaves: number;
  /** Seconds the driver of the tram gives us */
  ahead: number;
  best: number | null;
  stars: number;
}
export interface TramRun {
  to: string;
  /** Metres left, ours and the tram's */
  mine: number;
  tram: number;
  /** Way done (%), ours and the tram's */
  mineDone: number;
  tramDone: number;
  /** Penalties count */
  leading: boolean;
  penalty: number;
  ahead: number;
  /** Limit at the speed camera in front, 0 = none */
  radar: number;
}
export interface TramResult {
  to: string;
  won: boolean;
  /** Seconds before the tram, after the penalties; below 0 = behind it; null = still on the way when it got there */
  margin: number | null;
  penalty: number;
  stars: number;
  before: number | null;
  prize: number;
  quote: string;
}
export interface TramView {
  /** Standing at a stop; `waiting`: taken, and the tram has not left yet */
  offer: TramOffer | null;
  waiting: boolean;
  run: TramRun | null;
  result: TramResult | null;
}

let view: TramView = { offer: null, waiting: false, run: null, result: null };
const listeners = new Set<() => void>();
export const getTramView = (): TramView => view;
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
export function setTramView(next: Partial<TramView>): void {
  if ((Object.keys(next) as Array<keyof TramView>).every((k) => same(view[k], next[k]))) return;
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useTramView = (): TramView => useSyncExternalStore(subscribe, getTramView);

/** Is there a tram to challenge right now? For the pad */
export const canRaceTram = (): boolean => view.offer !== null && !view.waiting;

// ---------------------------------------------------------------------------
// The best result on each stretch, on this device
// ---------------------------------------------------------------------------

const KEY = modeKey('planer_hali_tramwaj_v1');
export interface TramRecord { /** Seconds before the tram */ margin: number; stars: number }

function read(): Record<string, TramRecord> {
  const out: Record<string, TramRecord> = {};
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const [id, r] of Object.entries(raw as Record<string, Partial<TramRecord> | null>)) {
      if (typeof r?.margin === 'number' && Number.isFinite(r.margin)) out[id] = { margin: r.margin, stars: Math.max(0, Math.min(3, Math.round(Number(r.stars) || 0))) };
    }
  } catch { /* a fresh start */ }
  return out;
}
let records = read();
export const tramRecord = (id: string): TramRecord | null => records[id] ?? null;
export function saveTramRecord(id: string, margin: number, stars: number): void {
  // Another tab may have raced meanwhile
  records = { ...records, ...read() };
  const old = records[id];
  records[id] = { margin: Math.max(old?.margin ?? -Infinity, margin), stars: Math.max(old?.stars ?? 0, stars) };
  try { localStorage.setItem(KEY, JSON.stringify(records)); } catch { /* for this session only */ }
}
