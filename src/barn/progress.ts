import { useSyncExternalStore } from 'react';
import { foundCount, subscribeProgress } from '../discovery/progress';
import type { SceneObject } from '../types';
import { PLACES } from './places';
import { DONE, findId, today } from './wreck';
import { modeKey } from '../mode/gameMode';

/** What this player has been told and has found. In this browser only */
const KEY = modeKey('planer_hali_stodoly_v1');
/** Discovered districts and villages for one more clue at a time */
const AREAS_PER_CLUE = 10;
/** After so many seconds of searching the map shows a circle this wide (m) */
const NARROW: ReadonlyArray<readonly [seconds: number, radius: number]> = [[480, 6000], [900, 2500], [1320, 900], [1740, 300]];

interface Found {
  day: number;
  step: number;
  /** Has been towed to the hall: a layout without it (never saved) does not send it back to its barn */
  home: boolean;
}
interface Saved {
  /** Tells our finds from those of friends in the same hall */
  tag: string;
  /** Clues already looked at */
  seen: number;
  /** The clue we are after: the one last looked at */
  active: number;
  /** Seconds of searching, by place */
  time: number[];
  found: Record<number, Found>;
}

const num = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : or);
function read(): Saved {
  let raw: Partial<Saved> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* Broken or blocked: start over */ }
  const found: Record<number, Found> = {};
  PLACES.forEach((_, i) => {
    const f = raw.found?.[i];
    if (f) found[i] = { day: num(f.day, today()), step: Math.min(DONE, Math.floor(num(f.step))), home: f.home === true };
  });
  return {
    tag: typeof raw.tag === 'string' && /^[a-z0-9]{4,12}$/.test(raw.tag) ? raw.tag : Math.random().toString(36).slice(2, 10).padEnd(4, '0'),
    seen: num(raw.seen), active: Math.min(PLACES.length - 1, Math.floor(num(raw.active))),
    time: PLACES.map((_, i) => num(raw.time?.[i])), found,
  };
}
let saved = read();
const listeners = new Set<() => void>();
function change(next: Partial<Saved>): void {
  saved = { ...saved, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* Kept for this visit only */ }
  listeners.forEach((fn) => fn());
}
change({});

export const getBarns = (): Saved => saved;
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  const off = subscribeProgress(fn);
  return () => { listeners.delete(fn); off(); };
};
export const useBarns = (): Saved => useSyncExternalStore(subscribe, getBarns);

/** One clue to start with, one more for every find and for getting to know the country. They come in the order of PLACES */
export const clueCount = (): number =>
  Math.min(PLACES.length, 1 + Object.keys(saved.found).length + Math.floor(Math.max(0, foundCount() - 1) / AREAS_PER_CLUE));
export const useClueCount = (): number => useSyncExternalStore(subscribe, clueCount);
export const isOpen = (place: number): boolean => place < clueCount();

export const ownId = (place: number): string => findId(place, saved.tag);
/** Our finds in this hall, by place */
export const ownPlace = (o: SceneObject): number => (o.barn && o.id === ownId(o.barn.place) ? o.barn.place : -1);

export function lookAtClue(place: number): void {
  const seen = Math.max(saved.seen, clueCount());
  if (seen !== saved.seen || place !== saved.active) change({ seen, active: place });
}
export function noteFound(place: number): Found {
  const f = saved.found[place] ?? { day: today(), step: 0, home: false };
  if (!saved.found[place]) change({ found: { ...saved.found, [place]: f } });
  return f;
}
export function noteStep(place: number, step: number): void {
  const f = saved.found[place];
  if (f && f.step < step) change({ found: { ...saved.found, [place]: { ...f, step } } });
}

export function noteHome(place: number): void {
  const f = saved.found[place];
  if (f && !f.home) change({ found: { ...saved.found, [place]: { ...f, home: true } } });
}

/** Seconds of looking around for the clue we are after. True when the map has just closed in on it */
export function search(seconds: number): boolean {
  const { active, time, found } = saved;
  if (found[active] || !isOpen(active)) return false;
  const before = stageOf(active);
  change({ time: time.map((t, i) => (i === active ? t + seconds : t)) });
  return stageOf(active) > before;
}
const stageOf = (place: number): number => NARROW.filter(([s]) => saved.time[place] >= s).length;

/** Where on the map to look for the car we are after, or null: not yet */
export function searchCircle(): { x: number; z: number; r: number } | null {
  const place = saved.active;
  const stage = stageOf(place);
  if (!stage || saved.found[place] || !isOpen(place)) return null;
  const r = NARROW[stage - 1][1];
  // Not in the middle, or the circle would give it away
  const turn = place * 2.4 + stage * 1.9;
  return { x: PLACES[place].x + Math.sin(turn) * r * 0.55, z: PLACES[place].z + Math.cos(turn) * r * 0.55, r };
}
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__barns = { PLACES, get: getBarns, search, circle: searchCircle };
