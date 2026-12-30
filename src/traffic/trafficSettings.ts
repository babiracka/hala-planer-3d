/**
 * Traffic on / off. Alone, everybody switches it for themselves (remembered on this device). In a room the host
 * switches it for all; the others only see it. The room's setting is remembered for its code as long as the tab
 * lives: a host who reloads, or a guest who opens the room again after the host is gone, goes on with it.
 */
import { isNormalMode } from '../mode/gameMode';

const STORAGE_KEY = 'planer_hali_traffic_v1';
const ROOM_KEY = 'planer_hali_traffic_room_v1';

let own = true;
try { own = isNormalMode() || localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* private mode */ }
let room: { code: string; host: boolean; on: boolean } | null = null;
let forced = false;
const listeners = new Set<() => void>();
const notify = (): void => { listeners.forEach((fn) => fn()); };

/** What the switch says; `isTrafficOn` also counts a round of "Kameleon", which needs the traffic and leaves the switch alone */
export const trafficSetting = (): boolean => (room ? room.on : own);
export const isTrafficOn = (): boolean => forced || trafficSetting();
export function forceTraffic(on: boolean): void {
  if (on === forced) return;
  forced = on;
  notify();
}
/** Somebody else's room: only its host may switch */
export const isTrafficLocked = (): boolean => room !== null && !room.host;

function setRoomTraffic(on: boolean): void {
  if (!room) return;
  room.on = on;
  try { sessionStorage.setItem(ROOM_KEY, JSON.stringify([room.code, on])); } catch { /* only until a reload */ }
}

export function setTrafficOn(on: boolean): void {
  if (isTrafficLocked() || isNormalMode()) return;
  own = on;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  setRoomTraffic(on);
  notify();
}

export function enterTrafficRoom(code: string, host: boolean): void {
  let on = own;
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null');
    if (Array.isArray(saved) && saved[0] === code && typeof saved[1] === 'boolean') on = saved[1];
  } catch { /* nothing remembered */ }
  room = { code, host, on };
  if (host) setRoomTraffic(on);
  notify();
}

export function leaveTrafficRoom(): void {
  if (!room) return;
  room = null;
  notify();
}

/** Guest: what the host says */
export function applyHostTraffic(on: boolean): void {
  if (!isTrafficLocked() || room?.on === on) return;
  setRoomTraffic(on);
  notify();
}

export function subscribeTraffic(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
