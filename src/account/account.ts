/**
 * The player's account. The game keeps its progress in localStorage as it always has; this copies those entries to
 * the server as they change, and brings them back before the game starts (its modules read them on import, so
 * main.tsx loads the game only after AccountGate lets it).
 */
import { useSyncExternalStore } from 'react';
import { AccountFailure, callAccount, HAS_ACCOUNTS } from './api';
import type { Opened, Save, SaveChanges, SignedIn } from './protocol';

const KEY = 'hala_konto_v1';
const NICK_KEY = 'planer_hali_mp_nick_v1';
/** Progress from before the account, when the account already had its own */
const BEFORE_KEY = 'hala_sprzed_konta_v1';

/** Entries of the game, except for those about this computer and not about the player */
const OURS = /^(planer_hali_|smardzow_|hala-planer-)/;
const OF_THIS_COMPUTER = new Set([
  NICK_KEY,
  'planer_hali_graphics_v1', 'planer_hali_car_audio_v1', 'planer_hali_wheel_v1', 'planer_hali_gearbox_v1', 'planer_hali_real_driving_v1',
  'planer_hali_gps_voice_v1', 'planer_hali_rally_voice_v1',
]);

const LOOK_MS = 5000;
const RETRY_MS = 15_000;

/** `token` '': signed out, but the progress in this browser is still this player's */
interface Owner { nick: string; token: string }

/** `elsewhere` and `signed_out` end the game in this browser until it is reloaded */
export type SaveState = 'saved' | 'saving' | 'offline' | 'too_big' | 'elsewhere' | 'signed_out';
let state: SaveState = 'saved';
const listeners = new Set<() => void>();
function setState(next: SaveState): void {
  if (state === next) return;
  state = next;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useSaveState = (): SaveState => useSyncExternalStore(subscribe, () => state);

function readOwner(): Owner | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Owner> | null;
    return typeof raw?.nick === 'string' && typeof raw.token === 'string' ? { nick: raw.nick, token: raw.token } : null;
  } catch { return null; }
}
let owner = HAS_ACCOUNTS ? readOwner() : null;

/** null: the game runs without accounts */
export const accountNick = (): string | null => owner?.nick ?? null;
export const isSignedIn = (): boolean => Boolean(owner?.token);

function setOwner(next: Owner): void {
  owner = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    localStorage.setItem(NICK_KEY, next.nick);
  } catch { /* for this session only */ }
}

/** Is this entry a player's progress? */
export const isProgress = (key: string): boolean => OURS.test(key) && !OF_THIS_COMPUTER.has(key);

function readLocal(): Save {
  const save: Save = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && isProgress(key)) save[key] = localStorage.getItem(key) ?? '';
  }
  return save;
}

/** What the server has, as far as we know */
let known: Save = {};

function changes(local: Save): SaveChanges | null {
  const out: SaveChanges = {};
  for (const key in local) if (local[key] !== known[key]) out[key] = local[key];
  for (const key in known) if (!(key in local)) out[key] = null;
  return Object.keys(out).length ? out : null;
}

function putInBrowser(save: Save): void {
  for (const key in readLocal()) if (!(key in save)) localStorage.removeItem(key);
  known = {};
  for (const key in save) {
    // No room for it here: left out of `known` too, or it would be taken for removed
    try { localStorage.setItem(key, save[key]); known[key] = save[key]; } catch { /* stays on the server */ }
  }
}

let sending: Promise<void> | null = null;

/** Sends what changed. Throws when it could not */
async function send(leaving = false): Promise<void> {
  if (!owner?.token || state === 'elsewhere' || state === 'signed_out') return;
  const local = readLocal();
  const diff = changes(local);
  if (!diff) return setState('saved');
  if (state === 'saved') setState('saving');
  try {
    await callAccount('save', { token: owner.token, body: { changes: diff }, leaving });
    known = local;
    setState('saved');
  } catch (e) {
    const reason = e instanceof AccountFailure ? e.reason : 'offline';
    setState(reason === 'elsewhere' || reason === 'signed_out' || reason === 'too_big' ? reason : 'offline');
    throw e;
  }
}
/** One at a time: an older one must not arrive last */
function sync(): Promise<void> {
  sending ??= send().finally(() => { sending = null; });
  return sending;
}

let started = false;
function keepSaving(): void {
  if (started) return;
  started = true;
  const look = (): void => {
    sync().catch(() => {}).finally(() => {
      if (state !== 'elsewhere' && state !== 'signed_out') setTimeout(look, state === 'offline' || state === 'too_big' ? RETRY_MS : LOOK_MS);
    });
  };
  setTimeout(look, LOOK_MS);
  // Also when the page closes, and after `pagehide`, in which the game writes its last things. What does not make it
  // is still in the browser and goes out when the game starts here again
  document.addEventListener('visibilitychange', () => { if (document.hidden) send(true).catch(() => {}); });
}

/** Signs in with what the server gave us, and leaves the right progress in the browser */
async function enter(signed: SignedIn): Promise<void> {
  const { save } = await callAccount<Opened>('open', { token: signed.token });
  const before = owner;
  const another = before !== null && before.nick.toLowerCase() !== signed.nick.toLowerCase();
  // A new account takes over the progress made here before there were accounts
  if (another || Object.keys(save).length > 0) {
    if (!before) {
      const local = readLocal();
      try { if (Object.keys(local).length) localStorage.setItem(BEFORE_KEY, JSON.stringify(local)); } catch { /* no room for a copy */ }
    }
    putInBrowser(save);
  }
  if (another) sessionStorage.clear(); // the room of the previous player
  setOwner(signed);
  keepSaving();
}

export const login = async (nick: string, password: string): Promise<void> =>
  enter(await callAccount<SignedIn>('login', { body: { nick, password } }));
export const register = async (nick: string, password: string, invite: string): Promise<void> =>
  enter(await callAccount<SignedIn>('register', { body: { nick, password, invite } }));

/** The browser remembers the player. false: it has to be asked. Without the server the game starts from what is here */
export async function resume(): Promise<boolean> {
  if (!owner?.token) return false;
  try {
    const { save, yours } = await callAccount<Opened>('open', { token: owner.token });
    if (yours) known = save;
    else putInBrowser(save);
  } catch (e) {
    if (!(e instanceof AccountFailure) || (e.reason !== 'offline' && e.reason !== 'disk')) {
      setOwner({ ...owner, token: '' });
      throw e;
    }
    setState('offline');
  }
  keepSaving();
  return true;
}

/** The progress stays in the browser until somebody else signs in, so it has to be on the server first */
export async function logout(): Promise<void> {
  if (!owner) return;
  await sync();
  await sync();
  await callAccount('logout', { token: owner.token });
  setOwner({ ...owner, token: '' });
  window.location.reload();
}

/** A question to the server in the name of the signed-in player */
export const callSignedIn = <T>(what: string, body: unknown): Promise<T> => callAccount<T>(what, { token: owner?.token, body });

export const changePassword = (old: string, next: string): Promise<unknown> =>
  callAccount('password', { token: owner?.token, body: { old, next } });
