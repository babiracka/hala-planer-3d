/**
 * Police and speed cameras on / off, the same way as fuel (fuelSettings.ts): alone everybody decides for themselves,
 * in a room its host does for all, in `env.police` of `env_state`. Without traffic there is no police either: it
 * needs the streets and the car models of the traffic.
 */
import { isNormalMode } from '../mode/gameMode';

const STORAGE_KEY = 'planer_hali_police_v1';

let own = true;
try { own = isNormalMode() || localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* private mode */ }
let room: { host: boolean; on: boolean } | null = null;
const listeners = new Set<() => void>();
const notify = (): void => { listeners.forEach((fn) => fn()); };

export const isPoliceOn = (): boolean => (room ? room.on : own);
/** Somebody else's room: only its host may switch */
export const isPoliceLocked = (): boolean => room !== null && !room.host;

export function setPoliceOn(on: boolean): void {
  if (isPoliceLocked() || isNormalMode()) return;
  own = on;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  if (room) room.on = on;
  notify();
}

/** Who takes over the host's rights goes on with what the room had */
export function enterPoliceRoom(host: boolean): void {
  room = { host, on: room ? room.on : own };
  notify();
}

export function leavePoliceRoom(): void {
  if (!room) return;
  room = null;
  notify();
}

/** Guest: what the host's `env_state` says. Older hosts say nothing */
export function applyHostPolice(env: unknown): void {
  const on = (env as { police?: unknown } | null)?.police;
  if (typeof on !== 'boolean' || !isPoliceLocked() || room?.on === on) return;
  room!.on = on;
  notify();
}

export function subscribePolice(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
