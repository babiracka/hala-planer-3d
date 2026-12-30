/** Fast travel from stop to stop: at which one we stand and where we are going */
import { showCityNotice } from '../city/cityNotice';
import { localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { clearTeleport, getTeleport, requestTeleport, subscribeTeleport } from './teleport';
import { nearestPost, TRAIN, type Stop } from './stops';
import { isOffRails } from './offRails';
import { isNormalMode } from '../mode/gameMode';

export interface TravelState {
  /** The stop we stand at */
  at: Stop | null;
  /** Why one cannot leave right now */
  blocked: string | null;
  /** The list is open */
  open: boolean;
  going: Stop | null;
  /** The big map was opened to choose a stop: a tap does nothing else there */
  picking: boolean;
}

const FADE_MS = 380;
const REVEAL_MS = 160;

let state: TravelState = { at: null, blocked: null, open: false, going: null, picking: false };
let timer = 0;
/** The jump under way has ended at this stop */
let landed: Stop | null = null;
const listeners = new Set<() => void>();

export const getTravel = (): TravelState => state;
export function subscribeTravel(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function setTravel(patch: Partial<TravelState>): void {
  if (Object.entries(patch).every(([k, v]) => state[k as keyof TravelState] === v)) return;
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

/** Can T (or the pad) open the list right now? */
export const canOpenTravel = (): boolean => !isNormalMode() && state.at !== null && !state.blocked && !state.open && !state.going;

/** Everybody who stands here may set off at once, before seeing where the others have landed: each leaves places for those before */
function placeInLine(localId: string | null): number {
  if (!localId) return 0;
  let before = 0;
  remotePlayerPosesRef.current.forEach((p, id) => {
    if (id < localId && Math.hypot(p.x - localPlayerPose.x, p.z - localPlayerPose.z) < 60) before++;
  });
  return Math.min(before, 7);
}

export function travelTo(stop: Stop, localId: string | null): void {
  if (!state.at || state.going || isNormalMode()) return;
  if (state.blocked) return showCityNotice(state.blocked);
  if (stop === state.at) return showCityNotice('Już tu jesteś');
  const { post } = nearestPost(stop, localPlayerPose.x, localPlayerPose.z);
  const skip = placeInLine(localId);
  landed = null;
  setTravel({ going: stop, open: false });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (state.blocked) {
      showCityNotice(state.blocked);
      setTravel({ going: null });
      return;
    }
    requestTeleport({ x: post.x, z: post.z, home: stop.home, yard: stop.kind === 0, clear: stop.kind === TRAIN ? isOffRails : undefined, skip, onArrive: () => { landed = stop; } }, null);
  }, FADE_MS);
}

// However the jump ends, the screen comes back
subscribeTeleport(() => {
  if (getTeleport() || !state.going) return;
  window.clearTimeout(timer);
  // `onArrive` comes a moment after the jump is taken off the list
  timer = window.setTimeout(() => setTravel({ going: null, at: landed }), REVEAL_MS);
});

/** Out of the walkthrough, or a race has begun */
export function cancelTravel(): void {
  window.clearTimeout(timer);
  clearTeleport();
  window.clearTimeout(timer);
  setTravel({ at: null, open: false, going: null });
}
