import type { SceneObject } from '../types';
import { isValidRoomCode } from './roomCode';
import { sanitizeLayoutPayload } from './sanitizeLayout';

/**
 * Permanent halls this browser has been to (kept by the room server, server/src/halls.ts), for the way back, and a
 * copy of the last one, to play on while the server is away. The ten autosaves are no good for that: an hour of
 * playing alone pushes the hall out of them.
 */

/** server: saved there. copy: a known hall without its server. unsaved: an own code nobody keeps. null: any other room */
export type HallMode = 'server' | 'copy' | 'unsaved' | null;

const HALLS_KEY = 'smardzow_halls_v1';
const COPY_KEY = 'smardzow_hall_copy_v1';
const KEPT = 3;

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore (private mode / quota)
  }
}

/** The last one visited first */
export function knownHalls(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(HALLS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((c): c is string => typeof c === 'string' && isValidRoomCode(c)).slice(0, KEPT) : [];
  } catch {
    return [];
  }
}

export function rememberHall(code: string): void {
  write(HALLS_KEY, [code, ...knownHalls().filter((c) => c !== code)].slice(0, KEPT));
}

/** Its copy goes too */
export function forgetHall(code: string): void {
  write(HALLS_KEY, knownHalls().filter((c) => c !== code));
  if (loadHallCopy(code)) write(COPY_KEY, null);
}

export function saveHallCopy(code: string, objects: SceneObject[]): void {
  write(COPY_KEY, { code, savedAt: Date.now(), objects });
}

/** null: this browser has no copy of this hall */
export function loadHallCopy(code: string): SceneObject[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(COPY_KEY) ?? 'null') as { code?: unknown } | null;
    return raw?.code === code ? sanitizeLayoutPayload(raw)?.objects ?? null : null;
  } catch {
    return null;
  }
}
