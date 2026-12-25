import { useSyncExternalStore } from 'react';
import { showCityNotice } from '../city/cityNotice';
import { meetPrize } from '../economy/rewards';
import { claimRace, earn } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { raidMeet } from '../police/police';
import { isPoliceOn } from '../police/policeSettings';
import { isTrafficOn } from '../traffic/trafficSettings';
import type { SceneObject } from '../types';
import { flashCar } from '../utils/carLights';
import { registerMapPlace } from '../utils/mapLayers';
import type { CarStatePacket, MultiplayerPlayer } from '../utils/multiplayer';
import { localPlayerPose, remotePlayerPosesRef } from '../utils/playerPresence';
import { CATEGORIES, LOTS } from './lots';

/**
 * Meets on car parks. Whoever calls one runs it: their game sees who has come, presents the cars one by one, counts
 * the votes (a flash of the headlights towards a car) and tells the room once a second. When they leave, the next one
 * on the car park carries on from the last state. The longer it lasts and the louder it is, the sooner somebody calls
 * the police; then everybody's game sends the police after its own player.
 *
 * Travels in the `rescue` message, like the games in src/qte: hosts and the room server pass it on unread, up to
 * 500 characters. That is why players are their slots here, not their long ids.
 */

const TICK_MS = 500;
const TELL_MS = 1000;
/** Nothing heard from whoever runs the meet: it is over */
const SILENT_MS = 20_000;
const GATHER_MAX_S = 15 * 60;
const COUNTDOWN_S = 45;
/** Everybody who drives has come */
const ALL_HERE_S = 8;
const SHOW_S = 20;
const LAST_S = 15;
const RESULT_S = 22;
const WARN_S = 15;
/** A car counts once it stands (m/s), and is gone this much further out than the edge */
const STANDS = 2.5;
const LEFT = 1.2;
/** The police: % per second, more for a second of noise of one car, and where in between the call is made */
const RISK_RATE = 0.22;
const RISK_NOISE = 1.5;
const RISK_FROM = 50;
const FLASH_GAP_MS = 1300;
/** Votes count within 60 degrees of where the car points */
const AIM = 0.5;
const TITLE_MS = 12_000;

const PHASES = ['gather', 'show', 'last', 'result', 'warn', 'over'] as const;
export type MeetPhase = (typeof PHASES)[number];
type Why = 'cancel' | 'few' | 'guard' | 'police';
const WHY: readonly Why[] = ['cancel', 'few', 'guard', 'police'];

/** As it goes over the wire. Players are slots of the roster */
export interface MeetState {
  id: number;
  round: number;
  /** Whose game runs it */
  run: number;
  lot: number;
  cat: number;
  phase: MeetPhase;
  /** Seconds left in this phase, -1 = until something happens */
  left: number;
  here: number[];
  order: number[];
  /** Whose car is presented: place in `order` */
  i: number;
  votes: Array<[voter: number, car: number]>;
  win: number;
  risk: number;
  /** The risk at which somebody makes the call. Kept from the players */
  limit: number;
  why: Why;
}

export interface MeetWorld {
  objects: readonly SceneObject[];
  players: readonly MultiplayerPlayer[];
  localPeerId: string | null;
  drivingCarId: string | null;
  getLiveCarPose: (carId: string) => { x: number; z: number; rotY: number } | null;
}

let world: MeetWorld = { objects: [], players: [], localPeerId: null, drivingCarId: null, getLiveCarPose: () => null };
export const setMeetWorld = (next: MeetWorld): void => { world = next; };

let send: ((data: unknown) => void) | null = null;
let meet: MeetState | null = null;
/** performance.now() at the end of the phase */
let until = Infinity;
let heardAt = 0;
let toldAt = 0;
let gatherSince = 0;
let lastTick = 0;
/** Meets that are over: a late packet must not bring them back */
const ended = new Set<number>();
/** Last car of everybody: they may get out and walk around */
const cars = new Map<string, string>();
/** Runner: who had a slot, and where their car was a moment ago */
const slotOf = new Map<number, string>();
const spots = new Map<number, { x: number; z: number }>();
let loud = false;
let pops = -1;
let noiseAt = 0;
let flashedAt = -Infinity;
let titleAt = 0;
let ownGoal: ReturnType<typeof getGpsGoal> = null;
let unmark: (() => void) | null = null;

/** Titles won in this room: peerId -> category */
let titles: ReadonlyMap<string, number> = new Map();

let view: { meet: MeetState | null } = { meet };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = (): void => { view = { meet }; listeners.forEach((fn) => fn()); };
export const useMeet = (): MeetState | null => useSyncExternalStore(subscribe, () => view).meet;
export const useMeetTitles = (): ReadonlyMap<string, number> => useSyncExternalStore(subscribe, () => titles);
export const getMeet = (): MeetState | null => meet;
/** A meet may be an event of the room (src/events): whoever did not sign up for it keeps their own goal in the GPS */
let invited = (): boolean => true;
export const setMeetInvite = (fn: () => boolean): void => { invited = fn; };
export const isMeetOn = (): boolean => meet !== null;
export const useInRoom = (): boolean => useSyncExternalStore(subscribe, () => send !== null);

const player = (slot: number): MultiplayerPlayer | undefined => world.players.find((p) => p.slot === slot);
const slotById = (peerId: string | null): number => world.players.find((p) => p.peerId === peerId)?.slot ?? -1;
export const mySlot = (): number => slotById(world.localPeerId);
export const nameOf = (slot: number): string => player(slot)?.nickname ?? 'Gracz';
export const secondsLeft = (): number => (until === Infinity ? -1 : Math.max(0, Math.ceil((until - performance.now()) / 1000)));
export const carOf = (slot: number): SceneObject | undefined => {
  const id = cars.get(player(slot)?.peerId ?? '');
  return id ? world.objects.find((o) => o.id === id) : undefined;
};
const placeOf = (slot: number): { x: number; z: number; rotY: number } | null => {
  const car = carOf(slot);
  return car ? world.getLiveCarPose(car.id) ?? { x: car.x, z: car.z, rotY: car.rotationY } : null;
};
export const withTitle = (p: MultiplayerPlayer, all: ReadonlyMap<string, number>): MultiplayerPlayer => {
  const cat = all.get(p.peerId);
  return cat === undefined ? p : { ...p, nickname: `${p.nickname} · ${CATEGORIES[cat].title}` };
};

// --- the lights --------------------------------------------------------------------------------

/** The car our headlights are pointed at and that may get our vote now, -1 = none */
export function aimedAt(): number {
  const me = mySlot();
  if (!meet || !world.drivingCarId || !meet.order.includes(me)) return -1;
  const from = world.getLiveCarPose(world.drivingCarId);
  if (!from || (meet.phase !== 'show' && meet.phase !== 'last')) return -1;
  let best = AIM;
  let found = -1;
  for (const slot of meet.phase === 'show' ? [meet.order[meet.i]] : meet.order) {
    const to = slot === me ? null : placeOf(slot);
    if (!to) continue;
    const [dx, dz] = [to.x - from.x, to.z - from.z];
    const ahead = (dx * Math.sin(from.rotY) + dz * Math.cos(from.rotY)) / (Math.hypot(dx, dz) || 1);
    if (ahead > best) { best = ahead; found = slot; }
  }
  return found;
}

/** Works anywhere; during a meet it is also a vote */
export function flashLights(): void {
  const now = performance.now();
  const carId = world.drivingCarId;
  if (!carId || now - flashedAt < FLASH_GAP_MS) return;
  flashedAt = now;
  flashCar(carId);
  const v = aimedAt();
  send?.({ op: 'meet', t: 'flash', ...(v >= 0 ? { id: meet!.id, v } : null) });
  if (v >= 0) {
    // At once on our screen too, whoever counts
    vote(mySlot(), v);
    emit();
  }
}

/** The last flash counts */
function vote(voter: number, car: number): void {
  if (!meet || voter === car || (meet.phase !== 'show' && meet.phase !== 'last')) return;
  const at = meet.order.indexOf(car);
  if (!meet.order.includes(voter) || at < 0 || (meet.phase === 'show' && at > meet.i)) return;
  meet = { ...meet, votes: [...meet.votes.filter(([who]) => who !== voter), [voter, car]] };
}

/** About 30 times a second while we drive: smoking tyres and bangs from the exhaust are heard by the neighbours */
export function noteMeetCar(s: Omit<CarStatePacket, 'type' | 'peerId'>): void {
  if (!meet) return;
  const bangs = s.engine?.[4] ?? 0;
  if (s.rearWheelSlip > 0.45 || s.frontWheelSlip > 0.45 || (pops >= 0 && bangs !== pops)) loud = true;
  pops = bangs;
}

// --- running it --------------------------------------------------------------------------------

export function startMeet(lot: number): void {
  if (meet || !send || !LOTS[lot]) return;
  gatherSince = performance.now();
  take({
    id: 1 + Math.floor(Math.random() * 1e9), round: 0, run: mySlot(), lot, cat: Math.floor(Math.random() * CATEGORIES.length),
    phase: 'gather', left: -1, here: [], order: [], i: 0, votes: [], win: -1, risk: 0,
    limit: RISK_FROM + Math.floor(Math.random() * (100 - RISK_FROM)), why: 'cancel',
  }, Infinity);
  tell();
}
export function cancelMeet(): void { if (meet?.run === mySlot()) finish('cancel'); }
export function hurryMeet(): void {
  if (meet?.run !== mySlot() || meet.phase !== 'gather' || meet.here.length < 2) return;
  newRound(performance.now());
  tell();
}

function tell(): void {
  if (!meet) return;
  toldAt = performance.now();
  const { why, phase, risk, left: _, ...rest } = meet;
  send?.({ op: 'meet', t: 'state', s: { ...rest, risk: Math.round(risk * 10) / 10, phase: PHASES.indexOf(phase), why: WHY.indexOf(why), left: secondsLeft() } });
}

function enter(phase: MeetPhase, seconds: number, more: Partial<MeetState> = {}): void {
  take({ ...meet!, ...more, phase }, performance.now() + seconds * 1000);
}

function finish(why: Why): void {
  enter('over', 0, { why });
}

function newRound(now: number): void {
  const m = meet!;
  const order = m.here.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Another category each time
  const cat = m.round ? (m.cat + 1 + Math.floor(Math.random() * (CATEGORIES.length - 1))) % CATEGORIES.length : m.cat;
  enter('show', SHOW_S, { round: m.round + 1, cat, order, i: 0, votes: [], win: -1 });
  gatherSince = now;
}

export const votesFor = (m: MeetState, slot: number): number => m.votes.filter(([, car]) => car === slot).length;

/** Most votes; level on votes, the one the category fits best */
function winner(m: MeetState): number {
  const worth = (slot: number): number => { const car = carOf(slot); return car ? CATEGORIES[m.cat].measure(car) : -Infinity; };
  return m.order.reduce((best, slot) => {
    const n = votesFor(m, slot);
    if (!n) return best;
    const most = best < 0 ? 0 : votesFor(m, best);
    return n > most || (n === most && worth(slot) > worth(best)) ? slot : best;
  }, -1);
}

function whoIsHere(dt: number): number[] {
  const lot = LOTS[meet!.lot];
  const here: number[] = [];
  for (const p of world.players) {
    const { slot } = p;
    if (slot === undefined) continue;
    const at = placeOf(slot);
    const mode = p.peerId === world.localPeerId ? localPlayerPose.mode : remotePlayerPosesRef.current.get(p.peerId)?.mode;
    if (!at || mode === 'plan') { spots.delete(slot); continue; }
    const before = spots.get(slot);
    spots.set(slot, { x: at.x, z: at.z });
    const off = Math.hypot(at.x - lot.x, at.z - lot.z);
    const stands = before !== undefined && Math.hypot(at.x - before.x, at.z - before.z) < STANDS * dt;
    if (meet!.here.includes(slot) ? off < lot.radius * LEFT : off < lot.radius && stands) here.push(slot);
  }
  // In the order they came
  return [...meet!.here.filter((s) => here.includes(s)), ...here.filter((s) => !meet!.here.includes(s))];
}

function run(now: number, dt: number): void {
  // Somebody new may have got the place of somebody who left
  slotOf.forEach((peerId, slot) => {
    if (player(slot)?.peerId === peerId) return;
    slotOf.delete(slot);
    spots.delete(slot);
    meet!.here = meet!.here.filter((s) => s !== slot);
  });
  for (const p of world.players) if (p.slot !== undefined) slotOf.set(p.slot, p.peerId);

  const here = whoIsHere(dt);
  const changed = String(here) !== String(meet!.here);
  meet = { ...meet!, here };
  const { phase } = meet;
  const over = now >= until;
  if (here.length >= 2 && phase !== 'warn') meet.risk = Math.min(100, meet.risk + RISK_RATE * dt);

  if (phase === 'warn') {
    if (over) finish(isPoliceOn() && isTrafficOn() ? 'police' : 'guard');
    return;
  }
  if (meet.risk >= meet.limit) {
    // Votes given so far are not wasted
    const voting = phase === 'show' || phase === 'last';
    enter('warn', WARN_S, voting ? { win: winner(meet) } : {});
    tell();
    return;
  }

  if (phase === 'gather') {
    if (now - gatherSince > GATHER_MAX_S * 1000) { finish('few'); return; }
    if (here.length < 2) until = Infinity;
    else {
      if (until === Infinity) until = now + COUNTDOWN_S * 1000;
      if (world.players.every((p) => p.slot !== undefined && (here.includes(p.slot) || p.ride))) until = Math.min(until, now + ALL_HERE_S * 1000);
    }
    if (over && here.length >= 2) newRound(now);
  } else if (phase === 'show' || phase === 'last') {
    const current = meet.order[meet.i];
    const stay = (s: number): boolean => here.includes(s);
    const order = meet.order.filter(stay);
    if (phase === 'show') order.push(...here.filter((s) => !order.includes(s)));
    const votes = meet.votes.filter(([a, b]) => stay(a) && stay(b));
    if (order.length < 2) { gatherSince = now; enter('gather', Infinity, { order: [], votes: [], i: 0 }); }
    else if (phase === 'last') {
      meet = { ...meet, order, votes };
      if (over || votes.length === order.length) enter('result', RESULT_S, { win: winner(meet) });
    } else {
      const gone = !order.includes(current);
      // With the car gone the next one has moved into its place
      const i = gone ? meet.order.slice(0, meet.i).filter(stay).length : order.indexOf(current) + (over ? 1 : 0);
      if (i >= order.length) enter('last', LAST_S, { order, votes, i: order.length - 1 });
      else if (gone || over) enter('show', SHOW_S, { order, votes, i });
      else meet = { ...meet, order, votes };
    }
  } else if (phase === 'result' && over) {
    if (here.length >= 2) newRound(now);
    else { gatherSince = now; enter('gather', Infinity, { order: [], votes: [], i: 0, win: -1 }); }
  }
  if (meet && (changed || meet.phase !== phase || now - toldAt > TELL_MS - 50)) tell();
}

/** Every game takes every new state through here, its own too */
function take(next: MeetState, end: number): void {
  const fresh = meet?.id !== next.id;
  if (fresh) { slotOf.clear(); spots.clear(); }
  meet = next;
  until = end;
  heardAt = performance.now();
  const lot = LOTS[next.lot];
  if (next.phase === 'over') {
    // Before `meet` is gone: whoever runs it has to say so
    if (next.run === mySlot()) tell();
    ended.add(next.id);
    leave(next);
    drop();
    return;
  }
  if (fresh) {
    unmark?.();
    unmark = registerMapPlace({ id: 'meet', name: `Spot: ${lot.name}`, x: lot.x, z: lot.z, icon: 'flag', pinned: true });
    if (!invited()) showCityNotice(`Spot: ${lot.name}`);
    else if (setGpsGoal({ x: lot.x, z: lot.z, name: `Spot: ${lot.name}`, radius: lot.radius - 25 })) {
      ownGoal = getGpsGoal();
      showCityNotice(`Czwartkowy spot: ${lot.name}. GPS prowadzi`);
    }
  }
  if (next.win >= 0 && (next.phase === 'result' || next.phase === 'warn')) {
    const who = player(next.win)?.peerId;
    if (who && titles.get(who) !== next.cat) titles = new Map(titles).set(who, next.cat);
    if (who === world.localPeerId && claimRace(`meet:${next.id}:${next.round}`)) {
      earn(meetPrize(next.order.length), `Spot: ${CATEGORIES[next.cat].title}`);
    }
  }
  emit();
}

/** What the end of a meet means for us */
function leave(m: MeetState): void {
  const lot = LOTS[m.lot];
  const me = localPlayerPose;
  const near = me.valid && me.mode !== 'plan' && Math.hypot(me.x - lot.x, me.z - lot.z) < lot.radius * 1.6;
  if (m.why === 'police') {
    if (near && isPoliceOn() && (world.drivingCarId || me.mode === 'walk')) raidMeet();
    else showCityNotice('Spot rozgoniony przez policję');
  } else {
    showCityNotice(m.why === 'guard' ? 'Ochrona zamyka parking. Koniec spotu' : m.why === 'few' ? 'Spot odwołany: nikt nie dojechał' : 'Spot odwołany');
  }
}

function drop(): void {
  meet = null;
  until = Infinity;
  pops = -1;
  loud = false;
  unmark?.();
  unmark = null;
  if (ownGoal && getGpsGoal() === ownGoal) clearGpsGoal();
  ownGoal = null;
  emit();
}

function tick(): void {
  const now = performance.now();
  const dt = Math.min(3, (now - lastTick) / 1000);
  lastTick = now;
  if (!send) return;
  for (const p of world.players) {
    if (!p.carId) continue;
    cars.forEach((id, who) => { if (id === p.carId && who !== p.peerId) cars.delete(who); });
    cars.set(p.peerId, p.carId);
  }
  // Everybody repeats their own title, for those who came later
  const own = titles.get(world.localPeerId ?? '');
  if (own !== undefined && now - titleAt > TITLE_MS) { titleAt = now; send({ op: 'meet', t: 'title', cat: own }); }
  if (!meet) return;

  const me = mySlot();
  if (loud && now - noiseAt > 1000) {
    noiseAt = now;
    loud = false;
    if (meet.here.includes(me)) {
      if (meet.run === me) meet.risk = Math.min(100, meet.risk + RISK_NOISE);
      else send({ op: 'meet', t: 'noise', id: meet.id });
    }
  }
  if (meet.run !== me && !player(meet.run)) {
    // The one who ran it has left
    const heir = meet.here.find((s) => player(s));
    if (heir === undefined) { ended.add(meet.id); drop(); showCityNotice('Spot odwołany'); return; }
    if (heir === me) { meet = { ...meet, run: me }; gatherSince = now; }
  }
  if (meet.run === me) run(now, dt);
  else if (now - heardAt > SILENT_MS) { drop(); return; }
  emit();
}

let timer = 0;
/** In a room or not. Everything about a meet and the titles stays in the room */
export function setMeetLink(sender: ((data: unknown) => void) | null): void {
  send = sender;
  window.clearInterval(timer);
  if (sender) {
    lastTick = performance.now();
    timer = window.setInterval(tick, TICK_MS);
  } else {
    drop();
    ended.clear();
    cars.clear();
    titles = new Map();
  }
  emit();
}

// --- from the others (untrusted) -----------------------------------------------------------------

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const slots = (v: unknown): number[] | null => (Array.isArray(v) && v.length <= 32 && v.every((s) => int(s, 0, 31)) ? v : null);

function readState(raw: unknown): MeetState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const [here, order] = [slots(r.here), slots(r.order)];
  if (!here || !order || !int(r.id, 1, 1e9) || !int(r.round, 0, 1e4) || !int(r.run, 0, 31) || !int(r.lot, 0, LOTS.length - 1)) return null;
  if (!int(r.cat, 0, CATEGORIES.length - 1) || !int(r.phase, 0, PHASES.length - 1) || !int(r.why, 0, WHY.length - 1)) return null;
  if (!int(r.left, -1, 3600) || !int(r.win, -1, 31) || !int(r.i, 0, 31) || !int(r.limit, 0, 100)) return null;
  if (typeof r.risk !== 'number' || !(r.risk >= 0 && r.risk <= 100)) return null;
  if (!Array.isArray(r.votes) || r.votes.length > 32 || !r.votes.every((v) => slots(v)?.length === 2)) return null;
  const phase = PHASES[r.phase];
  if (phase === 'show' && r.i >= order.length) return null;
  return {
    id: r.id, round: r.round, run: r.run, lot: r.lot, cat: r.cat, phase, left: r.left, here, order, i: r.i,
    votes: r.votes as MeetState['votes'], win: r.win, risk: r.risk, limit: r.limit, why: WHY[r.why],
  };
}

export function onMeetMessage(peerId: string, data: unknown): void {
  const m = data as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || m.op !== 'meet' || !send) return;
  const from = slotById(peerId);
  if (m.t === 'flash') {
    const carId = world.players.find((p) => p.peerId === peerId)?.carId;
    if (carId) flashCar(carId);
    if (meet && m.id === meet.id && int(m.v, 0, 31)) { vote(from, m.v); emit(); }
  } else if (m.t === 'title') {
    if (!int(m.cat, 0, CATEGORIES.length - 1) || titles.get(peerId) === m.cat) return;
    titles = new Map(titles).set(peerId, m.cat);
    emit();
  } else if (m.t === 'noise') {
    if (meet && m.id === meet.id && meet.run === mySlot()) meet.risk = Math.min(100, meet.risk + RISK_NOISE);
  } else if (m.t === 'state') {
    const s = readState(m.s);
    if (!s || s.run !== from || ended.has(s.id)) return;
    // Two called at the same moment: everybody goes to the same one
    if (meet && meet.id !== s.id && (meet.id < s.id || s.phase === 'over')) return;
    take(s, s.left < 0 ? Infinity : performance.now() + s.left * 1000);
  }
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__meet = {
    state: () => meet, titles: () => titles, startMeet, flashLights, aimedAt, setRisk: (n: number) => { if (meet) meet.risk = n; }, LOTS,
  };
}
