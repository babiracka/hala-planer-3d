/** Traffic on / off: remembered on this device. In a room the host's "off" counts for everybody */
const STORAGE_KEY = 'planer_hali_traffic_v1';

let own = true;
try { own = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* private mode */ }
let host: boolean | null = null;
const listeners = new Set<() => void>();

export const isTrafficOn = (): boolean => own && host !== false;
/** Our own choice: what a host tells the room */
export const isOwnTrafficOn = (): boolean => own;

export function setTrafficOn(on: boolean): void {
  own = on;
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  listeners.forEach((fn) => fn());
}

/** null = not in somebody else's room */
export function setHostTraffic(on: boolean | null): void {
  if (host === on) return;
  host = on;
  listeners.forEach((fn) => fn());
}
export const isTrafficOffByHost = (): boolean => host === false;

export function subscribeTraffic(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
