import { useSyncExternalStore } from 'react';
import { isOnSite } from '../city/bounds';
import { HALL, type SceneObject } from '../types';
import { localPlayerPose } from '../utils/playerPresence';
import { sanitizeObjects } from '../utils/sanitizeLayout';
import { handedOverIds, rentItemsOf, roundObjects } from './rentItems';
import { monthOf, safeTotal, type Month, type RentItem, type Round, type RoundResult } from './rules';
import { modeKey } from '../mode/gameMode';

/**
 * The rent round for the rest of the game: what the objects of the hall say about it, and what this browser remembers
 * of the player (the month reached, the bailiff).
 */

// --- This player ------------------------------------------------------------------------------------

const KEY = modeKey('planer_hali_czynsz_v1');
/** Rounds settled already */
const KEPT = 50;
/** Enough for a room of friends; crypto.randomUUID is not there on a plain http address */
export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
interface Saved { player: string; month: number; bailiff: boolean; claimed: string[] }

function read(): Saved {
  let raw: Partial<Saved> | null = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null; } catch { /* a fresh start */ }
  return {
    player: typeof raw?.player === 'string' && raw.player ? raw.player.slice(0, 80) : newId(),
    month: typeof raw?.month === 'number' && Number.isInteger(raw.month) && raw.month > 0 ? raw.month : 0,
    bailiff: raw?.bailiff === true,
    claimed: Array.isArray(raw?.claimed) ? raw.claimed.filter((id) => typeof id === 'string') : [],
  };
}
let saved = read();
function save(patch: Partial<Saved>): void {
  saved = { ...saved, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* for this session only */ }
}
save({});

/** One for each browser: the id in the room is another one after the tab was closed */
export const playerId = (): string => saved.player;
export const getMonth = (): number => saved.month;
export const setMonth = (month: number): void => save({ month });
export const hasBailiff = (): boolean => saved.bailiff;
export const setBailiff = (on: boolean): void => save({ bailiff: on });
/** True the first time only */
export function claimRound(round: string): boolean {
  if (saved.claimed.includes(round)) return false;
  save({ claimed: [...saved.claimed, round].slice(-KEPT) });
  return true;
}

// --- Playing alone: the hall is not saved by itself, so the round is kept aside ----------------------

const SOLO_KEY = modeKey('planer_hali_runda_v1');
export function loadSoloRound(): SceneObject[] {
  try { return sanitizeObjects(JSON.parse(localStorage.getItem(SOLO_KEY) ?? '[]')); } catch { return []; }
}
let soloSaved: string | null = null;
export function saveSoloRound(objects: readonly SceneObject[]): void {
  const next = JSON.stringify(roundObjects(objects));
  if (next === soloSaved) return;
  soloSaved = next;
  try { localStorage.setItem(SOLO_KEY, next); } catch { /* for this session only */ }
}

// --- The round --------------------------------------------------------------------------------------

export interface RentView {
  /** Only while it is on, the few seconds of counting at the end included */
  round: Round | null;
  result: RoundResult | null;
  items: RentItem[];
  total: number;
  /** Cars in the hall that count */
  cars: ReadonlySet<string>;
  /** The month a permanent hall is in; null = there is none, or nobody has played for the rent in it yet */
  hallMonth: number | null;
}
const NOTHING: RentView = { round: null, result: null, items: [], total: 0, cars: new Set(), hallMonth: null };
let view = NOTHING;
let signature = '';
const listeners = new Set<() => void>();

/** Whenever the hall changes */
export function setRentObjects(objects: readonly SceneObject[]): void {
  const items = rentItemsOf(objects);
  const next = items.length ? JSON.stringify(items) : '';
  if (next === signature) return;
  signature = next;
  const safe = items.find((i) => i.t === 'safe');
  const round = safe?.t === 'safe' ? safe.round : null;
  view = items.length
    ? { round, result: safe?.t === 'safe' ? safe.result : null, items, total: round ? safeTotal(items, round.id) : 0, cars: handedOverIds(objects), hallMonth: (safe?.t === 'safe' ? safe.month : undefined) ?? null }
    : NOTHING;
  listeners.forEach((fn) => fn());
}
export const getRent = (): RentView => view;
export const useRent = (): RentView => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getRent);

export const isRoundOn = (): boolean => view.round !== null;
export const roundMonth = (): Month | null => view.round && monthOf(view.round.month);
export const isHandedOver = (carId: string): boolean => view.cars.has(carId);

/** Why there is no fast travel right now, or null: out of the hall is fine, the way home has to be driven */
export const rentTravelBlock = (): string | null =>
  isRoundOn() && !isOnSite(localPlayerPose.x, localPlayerPose.z) ? 'W trakcie rundy do hali trzeba dojechać' : null;

const WALL = 0.5;
export const isInHall = (x: number, z: number): boolean =>
  x > WALL && x < HALL.LENGTH - WALL && z > WALL && z < HALL.WIDTH - WALL;
