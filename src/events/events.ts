import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { claimRace } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { setMeetInvite } from '../meet/meet';
import { registerMapPlace } from '../utils/mapLayers';
import { cargoAt, carrierOf, hotCargo } from './hotCargo';
import { plannedNow } from './calendar';
import { EVENTS, MEET } from './catalog';
import { MAX_BILL } from './cityBill';
import { onOwnHit } from './damage';
import { heldBy } from './hold';
import { PHASES, WHY, type EventState, type GameEvent, type Step, type Why } from './types';
import { isInRoom, isLeader, leaderSlot, mySlot, peerOf, setActLink, setInRoom, slotOfPeer, slots } from './world';

/**
 * Events for everybody in the room: announced by the game itself, for those who feel like it. The game of the room's
 * leader draws and runs them and tells the room once a second; when they leave, the next leader's carries on from the
 * last state. The list is in catalog.ts, what keeps the events away in hold.ts.
 *
 * Travels in the `rescue` message, like the meets (src/meet) and the games in src/qte: hosts and the room server pass
 * it on unread, up to 500 characters. That is why players are their slots here, not their long ids.
 */

const TICK_MS = 500;
const TELL_MS = 1000;
/** Nothing heard from the leader: it is over */
const SILENT_MS = 20_000;
const MIN = 60_000;
/** Of play in the room: before the first event, and from the end of one to the next. Alone they are rare */
const FIRST_MS = 8 * MIN;
const GAP_MS = 15 * MIN;
const SOLO_GAP_MS = 40 * MIN;
/** Nothing could be drawn: tried again after so long */
const RETRY_MS = MIN;
/** Everybody has answered */
const ANSWERED_S = 5;
const RESULT_S = 15;

let ev: EventState | null = null;
/** performance.now() at the end of the phase */
let until = Infinity;
let heardAt = 0;
let toldAt = 0;
let lastTick = 0;
let nextAt = Infinity;
/** The one before: not twice in a row */
let last = -1;
/** Start of the weekly one announced last */
let plannedDone = 0;
let send: ((data: unknown) => void) | null = null;
/** Events that are over: a late packet must not bring them back */
const ended = new Set<number>();
/** What we have answered, before the leader knows */
let answer: { id: number; yes: boolean; at: number } | null = null;
let lines: string[] = [];
/** Leader: who had a slot. Somebody new may have got it since */
const peers = new Map<number, string | undefined>();
let ownGoal: ReturnType<typeof getGpsGoal> = null;
let unmark: (() => void) | null = null;

const KEY = 'planer_hali_wydarzenia_v1';
let auto = true;
try { auto = localStorage.getItem(KEY) !== 'off'; } catch { /* on */ }

export interface EventView { ev: EventState | null; auto: boolean; /** Our prize and fine, on the board */ lines: string[] }
let view: EventView = { ev, auto, lines };
const listeners = new Set<() => void>();
const emit = (): void => { view = { ev, auto, lines }; listeners.forEach((fn) => fn()); };
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useEvents = (): EventView => useSyncExternalStore(subscribe, () => view);
export const getEvent = (): EventState | null => ev;
export const secondsLeft = (): number => (until === Infinity ? -1 : Math.max(0, Math.ceil((until - performance.now()) / 1000)));
export const defOf = (s: EventState): GameEvent => EVENTS[s.ev];
/** In it, or on the way there */
export const amIn = (s: EventState): boolean => (answer?.id === s.id ? answer.yes : s.in.includes(mySlot()));
export const haveAnswered = (s: EventState): boolean => answer?.id === s.id || s.in.includes(mySlot()) || s.no.includes(mySlot());
export const isFull = (s: EventState): boolean => s.in.length >= (defOf(s).max ?? Infinity) && !s.in.includes(mySlot());
export const canEnter = (s: EventState): boolean => (s.phase === 'offer' || (s.phase === 'run' && defOf(s).late)) && !isFull(s);

/** Kept in this browser: whoever leads the room decides whether the game announces events by itself */
export function setAuto(on: boolean): void {
  auto = on;
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* for this session only */ }
  if (on) schedule(FIRST_MS / 2);
  emit();
}
const alone = (): boolean => slots().length < 2;
const schedule = (ms = alone() ? SOLO_GAP_MS : GAP_MS): void => { nextAt = performance.now() + ms; };

// --- our answer ----------------------------------------------------------------------------------

export function answerEvent(yes: boolean): void {
  if (!ev || (yes && !canEnter(ev))) return;
  answer = { id: ev.id, yes, at: performance.now() };
  if (isLeader()) { apply(note(ev, mySlot(), yes)); tell(); } else send?.({ op: 'event', t: yes ? 'in' : 'no', id: ev.id });
  const place = defOf(ev).place?.(ev.p);
  if (yes && place && setGpsGoal(place)) ownGoal = getGpsGoal();
  if (!yes) dropGoal();
  emit();
}
function dropGoal(): void {
  // The cargo has moved its goal since
  if (getGpsGoal() && (getGpsGoal() === ownGoal || getGpsGoal()!.name.startsWith(hotCargo.name))) clearGpsGoal();
  ownGoal = null;
}
function note(s: EventState, slot: number, yes: boolean): Partial<EventState> {
  const rest = { in: s.in.filter((p) => p !== slot), no: s.no.filter((p) => p !== slot) };
  if (!yes) return { in: rest.in, no: s.phase === 'offer' ? [...rest.no, slot] : [], score: s.score.filter(([who]) => who !== slot) };
  if (s.in.includes(slot) || s.in.length >= (defOf(s).max ?? 32)) return {};
  return { in: [...rest.in, slot], no: rest.no };
}

// --- running it ----------------------------------------------------------------------------------

/** Why the leader cannot start this one now, or null */
export function startBlock(i: number): string | null {
  const def = EVENTS[i];
  const held = heldBy();
  if (ev) return 'Trwa inne wydarzenie';
  if (held) return `Najpierw skończcie: ${held}`;
  if (alone() && !def.solo) return 'Potrzebne są dwie osoby w pokoju';
  return null;
}
/** By hand from the map; it is announced like any other */
export function startEvent(i: number): void {
  if (!isLeader() || startBlock(i)) return;
  const p = EVENTS[i].draw();
  if (p === null) { showCityNotice('Teraz się nie da: trwa wyścig lub zlot albo za mało aut jest w pobliżu'); return; }
  offer(i, p);
  answerEvent(true);
}
function offer(i: number, p: number, seconds = EVENTS[i].offerS): void {
  peers.clear();
  take({ id: 1 + Math.floor(Math.random() * 1e9), ev: i, phase: 'offer', p, in: [], no: [], score: [], d: [], race: '', why: 'done' }, performance.now() + seconds * 1000);
  tell();
}
export function cancelEvent(): void { if (isLeader()) finish('cancel'); }
export function hurryEvent(): void {
  if (isLeader() && ev?.phase === 'offer' && ev.in.length >= defOf(ev).min) begin(performance.now());
}

function tell(): void {
  if (!ev) return;
  toldAt = performance.now();
  const { phase, why, score, race, ...rest } = ev;
  send?.({ op: 'event', t: 'state', s: {
    ...rest, phase: PHASES.indexOf(phase), why: WHY.indexOf(why), left: secondsLeft(), score: score.map(([slot, n]) => [slot, Math.round(n)]), ...(race && { race }),
  } });
}

function apply(step: Step): void {
  if (!step || !ev) return;
  const { until: end, end: why, ...patch } = step;
  ev = { ...ev, ...patch };
  if (end !== undefined) until = end;
  if (why === 'result') take({ ...ev, phase: 'result' }, performance.now() + RESULT_S * 1000);
  else if (why) finish(why);
}
function finish(why: Why): void {
  if (!ev) return;
  if (why !== 'done') defOf(ev).abort?.(ev);
  take({ ...ev, phase: 'over', why }, performance.now());
}
function begin(now: number): void {
  if (!ev) return;
  if (ev.in.length < defOf(ev).min) { finish('few'); return; }
  ev = { ...ev, phase: 'run', no: [] };
  until = Infinity;
  apply(defOf(ev).start(ev, now));
  tell();
}

function run(now: number, dt: number): void {
  let s = ev!;
  if (heldBy() && (s.phase === 'offer' || s.phase === 'run')) { finish('hold'); return; }
  const here = slots();
  for (const slot of new Set([...s.in, ...s.no])) {
    const same = here.includes(slot) && (!peers.has(slot) || peers.get(slot) === peerOf(slot));
    if (same) peers.set(slot, peerOf(slot));
    else { peers.delete(slot); s = { ...s, ...note(s, slot, false), no: s.no.filter((p) => p !== slot) }; }
  }
  ev = s;
  const { phase } = s;
  if (phase === 'offer') {
    if (here.every((slot) => s.in.includes(slot) || s.no.includes(slot))) {
      if (!s.in.length) { finish('few'); return; }
      // The weekly ones begin on the hour
      const plan = plannedNow();
      if (plan?.ev !== s.ev || plan.p !== s.p) until = Math.min(until, now + ANSWERED_S * 1000);
    }
    if (now >= until) begin(now);
  } else if (phase === 'run') {
    if (!s.in.length) { finish('few'); return; }
    apply(defOf(s).run(s, now, dt));
    // Nobody scored, or an event without a board of its own has run out
    if (ev?.phase === 'run' && now >= until) apply({ end: defOf(s).result && ev.score.length ? 'result' : 'empty' });
  } else if (now >= until) finish('done');
  if (ev && (ev.phase !== phase || now - toldAt > TELL_MS - 50)) tell();
}

/** What the leader's game does while nothing is on */
function draw(now: number): void {
  if (!auto || heldBy()) return;
  const plan = plannedNow();
  if (plan && (!alone() || EVENTS[plan.ev].solo)) {
    if (plan.left !== null && plannedDone !== plan.start && EVENTS[plan.ev].draw() !== null) { plannedDone = plan.start; offer(plan.ev, plan.p, plan.left); }
    return;
  }
  if (now < nextAt) return;
  const pool = EVENTS.flatMap((def, i) => {
    if (alone() ? !def.solo : i === last) return [];
    const p = def.draw();
    return p === null ? [] : [{ i, p }];
  });
  if (!pool.length) { schedule(RETRY_MS); return; }
  const { i, p } = pool[Math.floor(Math.random() * pool.length)];
  offer(i, p);
}

/** Every game takes every new phase through here, its own too */
function take(next: EventState, end: number): void {
  const fresh = ev?.id !== next.id;
  const def = defOf(next);
  const mine = !fresh && ev !== null && amIn(ev);
  if (fresh) { if (ev) drop(); lines = []; last = next.ev; }
  const ending = next.phase === 'result' && ev?.phase !== 'result';
  // The leader's word settles it, once ours has had the time to get there
  if (answer?.yes && (next.in.includes(mySlot()) || performance.now() - answer.at > 4000)) answer = null;
  ev = next;
  until = end;
  heardAt = performance.now();
  if (next.phase === 'over') {
    // Before `ev` is gone: whoever runs it has to say so
    if (isLeader()) tell();
    ended.add(next.id);
    if (mine && next.why !== 'done') {
      showCityNotice(`${def.name}: ${next.why === 'few' ? 'za mało chętnych' : next.why === 'empty' ? 'koniec, nikt nie zdobył punktów' : next.why === 'hold' ? 'przerwane, zaczyna się inny tryb' : 'odwołane'}`);
    }
    drop();
    return;
  }
  if (ending) {
    onOwnHit(null);
    dropGoal();
    // A reload shows the board again, but pays only once
    if (next.in.includes(mySlot()) && claimRace(`event:${next.id}`)) lines = def.result?.(next) ?? [];
  }
  emit();
}
function drop(): void {
  ev = null;
  until = Infinity;
  onOwnHit(null);
  dropGoal();
  unmark?.();
  unmark = null;
  schedule();
  emit();
}

function tick(): void {
  const now = performance.now();
  const dt = Math.min(3, (now - lastTick) / 1000);
  lastTick = now;
  if (mySlot() < 0) return;
  if (!ev) { if (isLeader()) draw(now); return; }
  if (isLeader()) run(now, dt);
  else if (now - heardAt > SILENT_MS) { drop(); return; }
  if (!ev) return;
  if (ev.phase === 'run') defOf(ev).play?.(ev, amIn(ev), secondsLeft());
  mark();
  emit();
}
/** The cargo on the maps of those who are after it; it moves, and they read the places live */
function mark(): void {
  unmark?.();
  unmark = null;
  if (!ev || ev.phase === 'result' || !amIn(ev)) return;
  const place = defOf(ev).place?.(ev.p);
  if (defOf(ev) === hotCargo && ev.phase === 'run') {
    if (carrierOf(ev) !== mySlot()) unmark = registerMapPlace({ id: 'event', name: hotCargo.name, ...cargoAt(ev), icon: 'flag', pinned: true });
  } else if (place && ev.phase === 'offer') unmark = registerMapPlace({ id: 'event', name: place.name, x: place.x, z: place.z, icon: 'flag', pinned: true });
}

setActLink((data) => {
  if (!ev) return;
  if (isLeader()) onAct(mySlot(), data);
  else send?.({ op: 'event', t: 'act', id: ev.id, a: data });
});
function onAct(from: number, data: number[]): void {
  if (ev?.phase !== 'run' || !ev.in.includes(from)) return;
  const step = defOf(ev).act?.(ev, from, data, performance.now());
  if (!step) return;
  apply(step);
  tell();
  emit();
}
setMeetInvite(() => ev?.ev !== MEET || amIn(ev));

/** In a room or not; an event stays in the room it was announced in */
export function setEventLink(sender: ((data: unknown) => void) | null): void {
  send = sender;
  setInRoom(sender !== null);
  if (ev) drop();
  ended.clear();
  answer = null;
  last = -1;
  schedule(sender ? FIRST_MS : SOLO_GAP_MS / 2);
  emit();
}
/** Runs as long as the game is on the screen */
export function runEvents(): () => void {
  lastTick = performance.now();
  if (nextAt === Infinity) schedule(SOLO_GAP_MS / 2);
  const timer = window.setInterval(tick, TICK_MS);
  return () => window.clearInterval(timer);
}

// --- from the others (untrusted) -------------------------------------------------------------------

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const ints = (v: unknown, max: number, lo: number, hi: number): number[] | null => (Array.isArray(v) && v.length <= max && v.every((n) => int(n, lo, hi)) ? v : null);

function readState(raw: unknown): (EventState & { left: number }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const [yes, no, d] = [ints(r.in, 32, 0, 31), ints(r.no, 32, 0, 31), ints(r.d, 8, -1e6, 1e6)];
  if (!yes || !no || !d || !int(r.id, 1, 1e9) || !int(r.ev, 0, EVENTS.length - 1) || !int(r.p, 0, EVENTS[r.ev].variants - 1)) return null;
  if (!int(r.phase, 0, PHASES.length - 1) || !int(r.why, 0, WHY.length - 1) || !int(r.left, -1, 3600)) return null;
  if (!Array.isArray(r.score) || r.score.length > 32 || !r.score.every((v) => ints(v, 2, 0, MAX_BILL)?.length === 2)) return null;
  const race = typeof r.race === 'string' && r.race.length <= 60 ? r.race : '';
  const phase = PHASES[r.phase];
  if (EVENTS[r.ev] === hotCargo && phase === 'run' && d.length < 5) return null;
  return { id: r.id, ev: r.ev, phase, p: r.p, in: yes, no, score: r.score as EventState['score'], d, race, why: WHY[r.why], left: r.left };
}

export function onEventMessage(peerId: string, data: unknown): void {
  const m = data as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || m.op !== 'event' || !send || !isInRoom()) return;
  const from = slotOfPeer(peerId);
  if (from < 0) return;
  if (m.t === 'state') {
    const read = readState(m.s);
    if (!read || from !== leaderSlot() || ended.has(read.id)) return;
    const { left, ...s } = read;
    take(s, left < 0 ? Infinity : performance.now() + left * 1000);
    return;
  }
  if (!ev || m.id !== ev.id || !isLeader()) return;
  if (m.t === 'act') {
    const a = ints(m.a, 4, 0, MAX_BILL);
    if (a) onAct(from, a);
  } else if (m.t === 'no' || (m.t === 'in' && canEnter({ ...ev, in: ev.in.filter((s) => s !== from) }))) {
    apply(note(ev, from, m.t === 'in'));
    tell();
    emit();
  }
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__events = {
    state: () => ev, left: secondsLeft, offer, startEvent, answerEvent, hurryEvent, plannedNow, EVENTS,
    soon: (s = 2) => { nextAt = performance.now() + s * 1000; }, end: (s = 1) => { until = performance.now() + s * 1000; },
  };
}
