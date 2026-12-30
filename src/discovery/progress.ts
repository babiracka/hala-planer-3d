/** What this player has discovered, kept in the browser only */
import { AREAS, areaAt } from './areas';
import { modeKey } from '../mode/gameMode';

const KEY = modeKey('planer_hali_discovery_v1');
/** Where everybody starts */
const HOME = 'wroclaw/hala';

interface Saved {
  found: string[];
  /** Found, but the veil hasn't been seen lifting yet */
  fresh: string[];
}

function read(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === 'string') : []);
    if (raw) return { found: ids(raw.found), fresh: ids(raw.fresh) };
  } catch {
    // Broken or blocked storage: start over
  }
  return { found: [HOME], fresh: [] };
}

// Ids this version doesn't know are kept, so that an older tab loses nothing
const saved = read();
const found = new Set([HOME, ...saved.found]);
const fresh = new Set(saved.fresh);
let version = 0;
const listeners = new Set<() => void>();

function changed(): void {
  version++;
  try {
    localStorage.setItem(KEY, JSON.stringify({ found: [...found], fresh: [...fresh] }));
  } catch {
    // Kept for this visit only
  }
  listeners.forEach((fn) => fn());
}

export const isFound = (id: string): boolean => found.has(id);
export const isFresh = (id: string): boolean => fresh.has(id);
export const foundCount = (): number => AREAS.reduce((n, a) => n + (found.has(a.id) ? 1 : 0), 0);
export const progressVersion = (): number => version;

/** Under the veil: no names there */
export function isFogged(x: number, z: number): boolean {
  const a = areaAt(x, z);
  return !a || !found.has(a.id);
}

/** True when it is news */
export function discover(id: string): boolean {
  if (found.has(id)) return false;
  found.add(id);
  fresh.add(id);
  changed();
  return true;
}

export function markRevealed(id: string): void {
  if (fresh.delete(id)) changed();
}

export function subscribeProgress(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
