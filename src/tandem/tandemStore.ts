import { useSyncExternalStore } from 'react';
import type { GhostRun } from '../ghost/format';
import { TandemHost } from './engine';
import { loadGhost } from './records';
import type { TandemAction, TandemDriver, TandemPlayer, TandemState } from './types';

/** Our id in a match alone */
export const SOLO_ID = 'solo';

/** The match in the room, our own one against a ghost, and what the HUD shows. The frame loop (drive.ts) writes too */
export interface TandemView {
  room: TandemState | null;
  solo: TandemState | null;
  /** Our id in the room, null = not in a room */
  me: string | null;
  /** The course whose start we stand at */
  near: string | null;
  /** Busy with something else, a race for one */
  blocked: boolean;
  menu: boolean;
  /** The match whose card we have closed */
  closed: string | null;
  error: string | null;
  /** Live: from bumper to bumper (m), null = the other one is not there yet; own angle (degrees) */
  gap: number | null;
  slip: number;
  note: string | null;
  /** Chased alone */
  ghost: GhostRun | null;
}

let view: TandemView = {
  room: null, solo: null, me: null, near: null, blocked: false, menu: false, closed: null, error: null, gap: null, slip: 0, note: null, ghost: null,
};
const listeners = new Set<() => void>();
export const getTandem = (): TandemView => view;
export function setTandem(next: Partial<TandemView>): void {
  if (Object.entries(next).every(([k, v]) => view[k as keyof TandemView] === v)) return;
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useTandem = (): TandemView => useSyncExternalStore(subscribe, getTandem);

/** An invitation from the room goes before the results of a run alone */
export const currentMatch = (v: TandemView = view): TandemState | null => (v.solo?.phase === 'finished' && v.room?.phase === 'lobby' && v.room.id !== v.closed ? v.room : v.solo ?? v.room);
/** Our place in the current match, -1 = we only watch */
export function mySeat(v: TandemView = view): number {
  const match = currentMatch(v);
  const id = match && match === v.solo ? SOLO_ID : v.me;
  return match && id ? match.drivers.findIndex((d) => d.peerId === id) : -1;
}
/** Taking part in one that is not over yet */
export const isInTandem = (): boolean => { const match = currentMatch(); return !!match && match.phase !== 'finished' && match.phase !== 'lobby' && mySeat() >= 0; };
/** On the start line, waiting for the signal: the car brakes, whatever the pedals say */
export function isTandemHeld(): boolean {
  const match = currentMatch();
  return match?.phase === 'countdown' && performance.now() < match.at && mySeat() >= 0;
}

let send: ((action: TandemAction) => void) | null = null;
export function connectTandem(me: string | null, to: (action: TandemAction) => void): () => void {
  send = to;
  setTandem({ me });
  return () => { send = null; setTandem({ me: null, room: null }); };
}
export const onTandemState = (room: TandemState | null): void => setTandem({ room });
export const onTandemError = (error: string): void => setTandem({ error });

// === Alone ===

let host: TandemHost | null = null;
let player: TandemPlayer = { peerId: SOLO_ID, nickname: 'Ty', carId: null };

/** Every frame */
export function stepSolo(carId: string | null, now: number): void {
  player = { ...player, carId };
  if (!host) return;
  host.tick([player], now);
  publish();
}
function publish(): void {
  const solo = host?.snapshot() ?? null;
  if (!solo) host = null;
  setTandem({ solo });
}
export async function startSolo(place: string, kind: 'both' | 'chase'): Promise<void> {
  const ghost = kind === 'chase' ? await loadGhost(place) : null;
  if (kind === 'chase' && !ghost) return setTandem({ error: 'Nie udało się wczytać zapisanego ducha' });
  host = new TandemHost();
  host.startSolo(player, place, kind, performance.now());
  setTandem({ ghost, menu: false, closed: null, error: null });
  publish();
}

export function act(action: TandemAction): void {
  setTandem({ error: null });
  // An action for the room, while the results of a run alone may still be on the screen
  if (host && (action.type === 'create' || currentMatch() !== view.solo)) { host = null; setTandem({ solo: null, ghost: null }); }
  if (!host) return send?.(action);
  const now = performance.now();
  if (action.type === 'rematch' && view.solo?.solo === 'both') setTandem({ ghost: null });
  const error = host.action(SOLO_ID, action, [player], now);
  if (error) setTandem({ error });
  publish();
}
/** Gives the match up, or closes its results */
export function leaveMatch(): void {
  const match = currentMatch();
  if (!match) return;
  if (match === view.solo) { host = null; setTandem({ solo: null, ghost: null }); return; }
  if (match.phase === 'finished' || mySeat() < 0) setTandem({ closed: match.id });
  else act({ type: 'leave', id: match.id });
}
export const partnerOf = (match: TandemState, seat: number): TandemDriver | undefined => match.drivers[1 - seat];
