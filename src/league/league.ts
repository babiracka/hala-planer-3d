import { useSyncExternalStore } from 'react';
import { callSignedIn, isSignedIn } from '../account/account';
import { AccountFailure, HAS_ACCOUNTS } from '../account/api';
import { showCityNotice } from '../city/cityNotice';
import { earnOnce } from '../economy/once';
import { isRoundOn } from '../rent/rentStore';
import { challengeName, KIND_NAMES, resultText } from './challenges';
import { challengesOf, isBetter, isOpen, PRIZES, splitId, weekOf, type LeagueView, type Sent } from './rules';
import { isRealRun } from '../utils/realDriveSettings';
import { modeKey } from '../mode/gameMode';

/**
 * Our side of the league of the week: results wait here until the server has them, and the table comes back with the
 * answer. The queue is on the account like all progress, so it never goes out under somebody else's nick.
 */
const KEY = modeKey('planer_hali_liga_v1');
const LOOK_MS = 10 * 60_000;

/** `none`: no accounts here; `old`: the server does not know the league yet */
export type Trouble = 'none' | 'offline' | 'old';
export interface League { view: LeagueView | null; trouble: Trouble | null }

let league: League = { view: null, trouble: HAS_ACCOUNTS ? null : 'none' };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function set(next: Partial<League>): void {
  league = { ...league, ...next };
  listeners.forEach((fn) => fn());
}
export const useLeague = (): League => useSyncExternalStore(subscribe, () => league);
/** Won the last week: their nick is golden until the next one is settled. A title from a meet may follow the nick (withTitle in src/meet) */
export const useIsChampion = (shown: string): boolean => useSyncExternalStore(subscribe, () => league.view?.champions.includes(shown.split(' · ')[0]) ?? false);

function readQueue(): Sent[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return (Array.isArray(raw) ? raw as Array<Partial<Sent> | null> : [])
      .filter((s): s is Sent => typeof s?.week === 'number' && typeof s.id === 'string' && typeof s.value === 'number' && isOpen(s.week, Date.now()));
  } catch { return []; }
}
let queue = readQueue();
function keep(next: Sent[]): void {
  queue = next;
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch { /* for this session only */ }
}

/** Any result of ours that may count: most are not for this week and go no further */
export function leagueResult(id: string, value: number): void {
  const week = weekOf(Date.now());
  if (isRealRun() || !HAS_ACCOUNTS || !challengesOf(week).includes(id)) return;
  const known = mine(id, week);
  if (known !== undefined && !isBetter(id, value, known)) return;
  const waiting = queue.find((s) => s.week === week && s.id === id);
  if (waiting && !isBetter(id, value, waiting.value)) return;
  keep([...queue.filter((s) => s !== waiting), { week, id, value }]);
  void syncLeague();
}
const myRow = (view: LeagueView | null) => view?.rows.find((r) => r.nick === view.you);
const mine = (id: string, week: number): number | undefined => (league.view?.week === week ? myRow(league.view)?.results[id] : undefined);

function payPrizes(view: LeagueView): void {
  // It would count as earned in the round
  if (isRoundOn()) return;
  for (const { week, place } of view.prizes) earnOnce(`liga-${week}`, PRIZES[place - 1] ?? 0, `Liga tygodnia: ${place}. miejsce`);
}

let busy = false;
/** Sends what waits and gets the table */
export async function syncLeague(): Promise<void> {
  if (busy || !HAS_ACCOUNTS || !isSignedIn()) return;
  busy = true;
  const sent = queue;
  try {
    const view = await callSignedIn<LeagueView>('league', { results: sent });
    keep(queue.filter((s) => !sent.includes(s) && isOpen(s.week, Date.now())));
    set({ view, trouble: null });
    const news = sent.filter((s) => s.week === view.week && myRow(view)?.results[s.id] === s.value);
    if (news.length) {
      const { id, value } = news[news.length - 1];
      showCityNotice(`Liga tygodnia, ${KIND_NAMES[splitId(id).kind].toLowerCase()} ${challengeName(id)}: ${resultText(id, value)}, razem ${myRow(view)!.points} pkt`);
    }
    payPrizes(view);
  } catch (e) {
    set({ trouble: e instanceof AccountFailure && e.reason === 'bad_request' ? 'old' : 'offline' });
    return;
  } finally {
    busy = false;
  }
  // Driven while the last ones were on their way
  if (queue.length) void syncLeague();
}

/** Now and then: prizes, the golden nick, and results that could not go out before */
export function watchLeague(): () => void {
  void syncLeague();
  const timer = window.setInterval(() => void syncLeague(), LOOK_MS);
  return () => window.clearInterval(timer);
}
