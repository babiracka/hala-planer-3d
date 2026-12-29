/**
 * Fuel consumption on / off, the same way as traffic (trafficSettings.ts): alone everybody decides for themselves,
 * in a room its host does for all. The host's choice travels in `env.fuel` of `env_state`, which room servers pass on as it is.
 */
import { isNormalMode } from '../mode/gameMode';

const STORAGE_KEY = 'planer_hali_fuel_v1';
const ROOM_KEY = 'planer_hali_fuel_room_v1';

let own = true;
try { own = isNormalMode() || localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* private mode */ }
let room: { code: string; host: boolean; on: boolean } | null = null;
const listeners = new Set<() => void>();
const notify = (): void => { listeners.forEach((fn) => fn()); };

export const isFuelOn = (): boolean => (room ? room.on : own);
/** Somebody else's room: only its host may switch */
export const isFuelLocked = (): boolean => room !== null && !room.host;

function setRoomFuel(on: boolean): void {
  if (!room) return;
  room.on = on;
  try { sessionStorage.setItem(ROOM_KEY, JSON.stringify([room.code, on])); } catch { /* only until a reload */ }
}

export function setFuelOn(on: boolean): void {
  if (isFuelLocked() || isNormalMode()) return;
  own = on;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  setRoomFuel(on);
  notify();
}

export function enterFuelRoom(code: string, host: boolean): void {
  let on = own;
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null');
    if (Array.isArray(saved) && saved[0] === code && typeof saved[1] === 'boolean') on = saved[1];
  } catch { /* nothing remembered */ }
  room = { code, host, on };
  if (host) setRoomFuel(on);
  notify();
}

export function leaveFuelRoom(): void {
  if (!room) return;
  room = null;
  notify();
}

/** Guest: what the host's `env_state` says. Older hosts say nothing */
export function applyHostFuel(env: unknown): void {
  const on = (env as { fuel?: unknown } | null)?.fuel;
  if (typeof on !== 'boolean' || !isFuelLocked() || room?.on === on) return;
  setRoomFuel(on);
  notify();
}

export function subscribeFuel(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
