import { isValidRoomCode, sanitizeRoomCode } from '../utils/roomCode';
import { loadRoomSession } from '../utils/roomSession';

/**
 * The two ways to play. Creative: the planner and the game as they have always been, everything at hand. Normal:
 * a career from one old car, with no fast travel and nothing for free. Each keeps its own progress: entries of the
 * normal mode in localStorage have a suffix. A leaf module, read once: changing the mode reloads the game.
 *
 * A room has a mode of its own, chosen by whoever makes it and sent with the weather (`hostEnv`). While in the room this
 * tab plays in that mode; the player's own one waits.
 */
export type GameMode = 'normal' | 'creative';
export const MODES: Array<[GameMode, string]> = [['normal', 'Normalny'], ['creative', 'Kreatywny']];

const KEY = 'planer_hali_tryb_v1';
/** Somebody who has played before there were modes goes on with what they had */
const BEFORE_MODES = ['planer_hali_portfel_v1', 'planer_hali_3d_layout_v13', 'planer_hali_discovery_v1', 'hala-planer-env-v1'];

function readMode(): GameMode {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'normal' || saved === 'creative') return saved;
    const first: GameMode = BEFORE_MODES.some((k) => localStorage.getItem(k) !== null) ? 'creative' : 'normal';
    localStorage.setItem(KEY, first);
    return first;
  } catch { return 'normal'; }
}

/** Somebody's hall or ghost from a link is shown in creative, and the mode of this player stays as it was */
function isFromLink(): boolean {
  try { return new URLSearchParams(window.location.search).has('layout') || /^#(d|duch)=/.test(window.location.hash); } catch { return false; }
}

/** This tab's mode for a room. `make`: the room is still to be made, after the reload */
interface RoomMode { mode: GameMode; make?: { code?: string } }
const ROOM_KEY = 'hala_tryb_pokoju_v1';

function readRoomMode(): RoomMode | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null') as RoomMode | null;
    if (saved?.mode !== 'normal' && saved?.mode !== 'creative') return null;
    if (saved.make) return saved;
    // Only on the way back into that room: an invite to another one wins, as in App.tsx
    const session = loadRoomSession();
    const invite = sanitizeRoomCode(new URLSearchParams(window.location.search).get('room') ?? '');
    if (session && (!isValidRoomCode(invite) || invite === session.roomCode)) return saved;
    sessionStorage.removeItem(ROOM_KEY);
  } catch { /* no storage: the player's own mode */ }
  return null;
}

const chosen = readMode();
const mode: GameMode = readRoomMode()?.mode ?? (isFromLink() ? 'creative' : chosen);
/** The mode is that of a room, not the player's own */
export const isRoomMode = (): boolean => mode !== chosen && !isFromLink();
export const gameMode = (): GameMode => mode;

export const isNormalMode = (): boolean => mode === 'normal';
/** Where this mode keeps an entry of localStorage */
export const modeKey = (key: string): string => (mode === 'normal' ? `${key}_normal` : key);

/** Said when something would move the player in the normal mode */
export const NO_JUMPS = 'W trybie normalnym wszędzie trzeba dojechać';

export function setGameMode(next: GameMode): void {
  if (next === mode) return;
  try { localStorage.setItem(KEY, next); } catch { return; }
  reloadGame();
}

/** Without what a link brought: it would decide about the mode again */
function reloadGame(): void {
  try { if (!loadRoomSession() && !readRoomMode()?.make) sessionStorage.removeItem(ROOM_KEY); } catch { /* nothing to forget */ }
  const url = new URL(window.location.href);
  url.searchParams.delete('layout');
  url.searchParams.delete('room');
  url.hash = '';
  window.history.replaceState(null, '', url);
  window.location.reload();
}

function setRoomMode(next: RoomMode): boolean {
  try {
    sessionStorage.setItem(ROOM_KEY, JSON.stringify(next));
    return sessionStorage.getItem(ROOM_KEY) !== null;
  } catch { return false; }
}

/** The room we have just entered has another mode: come back into it in that one. False = we cannot, so play on as we are */
export function followRoomMode(next: GameMode): boolean {
  if (next === mode || !loadRoomSession() || !setRoomMode({ mode: next })) return false;
  reloadGame();
  return true;
}

/** A new room in the other mode: the game reloads first, and makes it then (`takeRoomToMake`) */
export function makeRoomInMode(next: GameMode, code?: string): void {
  if (setRoomMode({ mode: next, make: { ...(code ? { code } : {}) } })) reloadGame();
}
export const isRoomToMake = (): boolean => Boolean(readRoomMode()?.make);
export function takeRoomToMake(): { code?: string } | null {
  const waiting = readRoomMode();
  if (!waiting?.make) return null;
  setRoomMode({ mode: waiting.mode });
  return waiting.make;
}

/** Out of the room: the player's own mode again */
export const backToOwnMode = reloadGame;
