/**
 * Remembers the multiplayer room this tab is in, so a page refresh (e.g. to load a new build)
 * brings the player straight back into the same room instead of breaking it.
 *
 * sessionStorage: per tab, survives a reload, gone when the tab closes. A short TTL guards
 * against browsers that restore sessionStorage with a tab days later.
 */

import { isValidRoomCode } from './roomCode';

export type RoomRole = 'host' | 'guest';

export interface RoomSession {
  roomCode: string;
  role: RoomRole;
  nickname: string;
  /** Host: newest published layout revision, so revisions keep increasing after a reload */
  layoutRev: number;
  /** The room is on the room server (then everybody is a guest). Missing: at a player's, over PeerJS */
  via?: 'server';
  /** An own code without a hall on the server (HallMode in halls.ts) */
  hall?: 'copy' | 'unsaved';
  savedAt: number;
}

export interface RoomLayoutSnapshot {
  roomCode: string;
  objects: unknown;
  liftHeight: unknown;
}

const SESSION_KEY = 'smardzow_room_session_v1';
const LAYOUT_KEY = 'smardzow_room_layout_v1';
const DAMAGE_KEY = 'smardzow_room_damage_v1';
const CLIENT_ID_KEY = 'smardzow_client_id_v1';
const VERSION_RELOAD_KEY = 'smardzow_version_reload_v1';
const SESSION_TTL_MS = 3 * 60 * 60 * 1000;

/** Short build id (commit hash) baked in by vite.config.ts. DEV: `?fakeVersion=x` overrides it. */
export const APP_VERSION: string = (() => {
  const built = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
  if (import.meta.env.DEV) {
    try {
      const fake = new URLSearchParams(window.location.search).get('fakeVersion');
      if (fake) return fake.slice(0, 16);
    } catch {
      // ignore
    }
  }
  return built;
})();

/** Build time (ms) baked in by vite.config.ts: tells which of two different versions is newer */
export const APP_BUILD_TIME: number = typeof __APP_BUILD_TIME__ === 'number' ? __APP_BUILD_TIME__ : 0;

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    // ignore
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let cachedClientId: string | null = null;

/** Stable id of this tab's player: the host uses it to recognise a guest who reloaded */
export function getClientId(): string {
  if (cachedClientId) return cachedClientId;
  try {
    const stored = sessionStorage.getItem(CLIENT_ID_KEY);
    if (stored) {
      cachedClientId = stored;
      return stored;
    }
    const id = randomId();
    sessionStorage.setItem(CLIENT_ID_KEY, id);
    cachedClientId = id;
    return id;
  } catch {
    cachedClientId = randomId();
    return cachedClientId;
  }
}

export function loadRoomSession(): RoomSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<RoomSession>;
    if (
      !s ||
      typeof s.roomCode !== 'string' ||
      !isValidRoomCode(s.roomCode) ||
      (s.role !== 'host' && s.role !== 'guest') ||
      typeof s.savedAt !== 'number' ||
      Date.now() - s.savedAt > SESSION_TTL_MS
    ) {
      clearRoomSession();
      return null;
    }
    return {
      roomCode: s.roomCode,
      role: s.role,
      nickname: typeof s.nickname === 'string' ? s.nickname : '',
      layoutRev: typeof s.layoutRev === 'number' && s.layoutRev >= 0 ? s.layoutRev : 0,
      ...(s.via === 'server' ? { via: s.via } : {}),
      ...(s.hall === 'copy' || s.hall === 'unsaved' ? { hall: s.hall } : {}),
      savedAt: s.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveRoomSession(session: Omit<RoomSession, 'savedAt'>): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, savedAt: Date.now() }));
  } catch {
    // ignore (private mode / quota)
  }
}

/** Refreshes the TTL (and optionally the layout revision) of the stored room, if it matches */
export function touchRoomSession(roomCode: string, layoutRev?: number): void {
  const s = loadRoomSession();
  if (!s || s.roomCode !== roomCode) return;
  saveRoomSession({ ...s, ...(layoutRev !== undefined ? { layoutRev } : {}) });
}

export function clearRoomSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(LAYOUT_KEY);
    sessionStorage.removeItem(DAMAGE_KEY);
  } catch {
    // ignore
  }
}

/** Host: last layout the room was told, so a reloaded host brings the same hall back */
export function saveRoomLayoutSnapshot(snapshot: RoomLayoutSnapshot): void {
  try {
    sessionStorage.setItem(LAYOUT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore (quota): the host falls back to its local layout
  }
}

/** Untrusted (old build may have written it): sanitize the result before use */
export function loadRoomLayoutSnapshot(roomCode: string): RoomLayoutSnapshot | null {
  try {
    const raw = sessionStorage.getItem(LAYOUT_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<RoomLayoutSnapshot>;
    if (!s || s.roomCode !== roomCode) return null;
    return { roomCode, objects: s.objects, liftHeight: s.liftHeight };
  } catch {
    return null;
  }
}

/** Host: the room's car damage (damageSync.ts), so it survives the host's reload */
export function saveRoomDamage(roomCode: string, damage: unknown): void {
  try {
    sessionStorage.setItem(DAMAGE_KEY, JSON.stringify({ roomCode, damage }));
  } catch {
    // ignore (quota / private mode)
  }
}

/** Untrusted: sanitize the result before use */
export function loadRoomDamage(roomCode: string): unknown {
  try {
    const s = JSON.parse(sessionStorage.getItem(DAMAGE_KEY) ?? 'null') as { roomCode?: unknown; damage?: unknown } | null;
    return s && s.roomCode === roomCode ? s.damage : null;
  } catch {
    return null;
  }
}

/**
 * Host runs another build: may this tab reload to pick it up? At most once per host version and
 * once per 5 minutes overall, so a stale cached index.html (or a misbehaving host) can't make it
 * reload in a loop.
 */
export function claimVersionReload(hostVersion: string): boolean {
  try {
    const raw = sessionStorage.getItem(VERSION_RELOAD_KEY);
    const last = raw ? (JSON.parse(raw) as { v?: unknown; at?: unknown }) : null;
    if (last && (last.v === hostVersion || (typeof last.at === 'number' && Date.now() - last.at < 5 * 60_000))) {
      return false;
    }
    sessionStorage.setItem(VERSION_RELOAD_KEY, JSON.stringify({ v: hostVersion, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}
