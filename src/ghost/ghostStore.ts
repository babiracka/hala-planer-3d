import { useSyncExternalStore } from 'react';
import { isArrested } from '../police/arrest';
import { getPaintBayCarId } from '../utils/paintContainer';
import { getTrackTimerSnapshot } from '../utils/trackTimer';
import { decodeRun, encodeRun, HASH_KEY, type GhostRun } from './format';

/** The challenge being raced and the last run of our own. The frame loop writes, the HUD shows */
export interface GhostView {
  challenge: GhostRun | null;
  /** The question on the whole screen, before the challenge is taken up */
  asked: boolean;
  /** On the way to the start: wait for this car to be ours */
  going: string | null;
  running: boolean;
  /** Behind the ghost (+) or ahead of it (−), ms */
  gap: number | null;
  /** Our own finished run; `gap` when it was a race against the ghost */
  result: { run: GhostRun; gap: number | null; url: string | null } | null;
  message: string | null;
}

let view: GhostView = { challenge: null, asked: false, going: null, running: false, gap: null, result: null, message: null };
const listeners = new Set<() => void>();
export const getGhostView = (): GhostView => view;
export function setGhostView(next: Partial<GhostView>): void {
  view = { ...view, ...next };
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useGhostView = (): GhostView => useSyncExternalStore(subscribe, getGhostView);

/** Who signs our runs; set by the HUD */
export const ghostDriver = { nick: 'Gracz' };

/** What Enter does now: send our run, set off for the start again, or nothing. The question of Tor Krzywa goes first */
export function ghostAction(): 'send' | 'again' | null {
  const { challenge, asked, going, running, result } = view;
  if (asked || going || getTrackTimerSnapshot().phase === 'prompt') return null;
  // Enter belongs to the paint shop, or skips the arrest
  if (getPaintBayCarId() !== null || isArrested()) return null;
  if (result) return result.gap !== null && result.gap >= 0 ? 'again' : 'send';
  return challenge && !running ? 'again' : null;
}
/** The key a pad's up or down stands for while a card is on the screen, or null */
export const ghostPadKey = (up: boolean): string | null => (up ? ghostAction() && 'Enter' : ghostAction() && view.result && 'KeyN');

/** Shows our run and works out its link right away: browsers let us copy only in the very moment of the click */
export function showResult(run: GhostRun, gap: number | null): void {
  const result = { run, gap, url: null };
  setGhostView({ result });
  encodeRun(run, window.location.origin + window.location.pathname).then(
    (url) => { if (view.result === result) setGhostView({ result: { ...result, url } }); },
    () => setGhostView({ message: 'Ta przeglądarka nie potrafi zapisać przejazdu w linku' }),
  );
}

/** The challenge survives a refresh (a new build comes out many times a day), but only in this tab */
const KEY = 'planer_hali_duch_v1';

export function endChallenge(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
  setGhostView({ challenge: null, asked: false, going: null, running: false, gap: null, result: null });
}

/** Takes the challenge out of the address, so that it does not end up in links to rooms and layouts */
export async function readChallengeLink(): Promise<void> {
  let code = new URLSearchParams(window.location.hash.slice(1)).get(HASH_KEY);
  try {
    if (code) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      sessionStorage.setItem(KEY, code);
    } else code = sessionStorage.getItem(KEY);
  } catch { /* private mode */ }
  if (!code) return;
  try {
    const challenge = await decodeRun(code);
    setGhostView({ challenge, asked: true, going: null, running: false, gap: null, result: null, message: null });
  } catch (e) {
    endChallenge();
    setGhostView({ message: (e as Error).message });
  }
}
