import { useSyncExternalStore } from 'react';
import { isCityBuilding, isCityWater, cityBumpAt, hitsCityWall } from '../city/cityWorld';
import { showCityNotice } from '../city/cityNotice';
import { earn, isEconomyOn, zl } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { isOnSite } from '../city/bounds';
import { getGroundY } from '../utils/geometry';
import { playKnockdownSound } from '../utils/knockdownAudio';
import { registerMapPlace } from '../utils/mapLayers';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { remotePlayerPosesRef } from '../utils/playerPresence';
import { rig, trailerPoint, wrapAngle } from '../utils/trailer';
import { TRAILERS } from '../utils/trailerTypes';
import {
  DESTINATIONS, drawCargo, drawDestination, farePay, layOut, MOVABLES, payFor, strapsFor, type Destination, type Place,
} from './cargo';

/**
 * Moving house: furniture on the trailer across the city, with fewer straps than things to strap down. Every thing has
 * a number that says how loose it is; at 1 it falls off and lies there until somebody brings it back. No physics.
 *
 * One player keeps the job (`holder`): whoever drives the trailer, because the falls come from the way it is driven.
 * It passes on when somebody else takes the wheel, and when the holder leaves. The others get the whole state every
 * second and after every change, and ask the holder for what they do. All of it travels in the `rescue` message, which
 * the room server passes on unread, up to 500 characters: hence the short lists. Nothing of it is ever saved.
 */

export type Where = 'deck' | 'road' | 'carried';
const WHERE: readonly Where[] = ['deck', 'road', 'carried'];

export interface Item {
  /** Index in MOVABLES */
  kind: number;
  strapped: boolean;
  where: Where;
  falls: number;
  /** 0..1 */
  loose: number;
  /** On the road */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Carried: the roster slot of the player who has it */
  by: number;
}
export interface Job {
  id: string;
  /** Goes up whenever the job passes to somebody else: the higher one wins */
  turn: number;
  /** Null = us */
  holder: string | null;
  to: number;
  /** Index in TRAILERS */
  trailer: number;
  /** Straight from where it began (m) */
  metres: number;
  /** Who helped: a bit for each roster slot */
  crew: number;
  items: Item[];
}

let job: Job | null = null;
/** Being packed by us, nobody else knows yet */
let packing = false;
let places: Place[] = [];
export const getJob = (): Job | null => job;
export const getPlaces = (): readonly Place[] => places;
export const isPacking = (): boolean => packing;

// --- the room ----------------------------------------------------------------------------------

let players: readonly MultiplayerPlayer[] = [];
let myId: string | null = null;
let send: ((data: unknown) => void) | null = null;
/** Just come into a room: a job that is on there already goes before ours */
let settledAt = 0;
let sentAt = 0;
let heardAt = 0;
/** Jobs that are over: a late message must not bring them back */
const over = new Set<string>();

const SETTLE_MS = 3000;
const HEARTBEAT_MS = 1000;
const SILENT_MS = 20_000;

export function setMovingPlayers(list: readonly MultiplayerPlayer[]): void { players = list; followSlot(); }
export function setMovingLink(peerId: string | null, sender: ((data: unknown) => void) | null): void {
  myId = peerId;
  send = sender;
  settledAt = performance.now() + SETTLE_MS;
  // Left the room: whoever stays there goes on with it, and so does the trailer
  if (!sender && job && (job.holder !== null || players.length > 1)) drop();
  followSlot();
}
const slotOf = (peerId: string | null): number => players.find((p) => p.peerId === peerId)?.slot ?? 0;
const mySlot = (): number => slotOf(myId);
export const peerInSlot = (slot: number): string | null => players.find((p) => (p.slot ?? 0) === slot)?.peerId ?? null;
const isMine = (): boolean => job !== null && job.holder === null;
const crewSize = (crew: number): number => {
  const here = players.length ? players.filter((p) => crew & (1 << (p.slot ?? 0))).length : 1;
  return Math.max(1, here);
};
/** Our place in the room changes when we come or go: in a job of our own, our part in it and what we carry go along */
let slotWas = 0;
function followSlot(): void {
  const slot = mySlot();
  if (job && isMine() && slot !== slotWas) {
    if (job.crew & (1 << slotWas)) job.crew = (job.crew & ~(1 << slotWas)) | (1 << slot);
    for (const it of job.items) if (it.where === 'carried' && it.by === slotWas) it.by = slot;
  }
  slotWas = slot;
}
const joinCrew = (slot: number): void => { if (job) job.crew |= 1 << slot; };

const cm = (v: number): number => Math.round(v * 100) / 100;
function tell(): void {
  sentAt = performance.now();
  if (!job || packing || !isMine() || sentAt < settledAt) return;
  send?.({
    op: 'mv', j: [job.id, job.turn, job.to, Math.round(job.metres), job.crew, job.trailer],
    i: job.items.map((it) => {
      const row = [it.kind, it.strapped ? 1 : 0, WHERE.indexOf(it.where), it.falls, Math.floor(it.loose * 9)];
      if (it.where === 'road') row.push(Math.round(it.x * 10) / 10, Math.round(it.z * 10) / 10, cm(it.y), cm(it.yaw));
      else if (it.where === 'carried') row.push(it.by);
      return row;
    }),
  });
}

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const whole = (v: unknown, lo: number, hi: number): v is number => num(v, lo, hi) && Number.isInteger(v);

function readItem(raw: unknown): Item | null {
  if (!Array.isArray(raw)) return null;
  const [kind, strapped, where, falls, loose, a, b, c, d] = raw as unknown[];
  if (!whole(kind, 0, MOVABLES.length - 1) || !whole(where, 0, 2) || !whole(falls, 0, 1e4) || !num(loose, 0, 9)) return null;
  const it: Item = { kind, strapped: strapped === 1, where: WHERE[where], falls, loose: loose / 9, x: 0, y: 0, z: 0, yaw: 0, by: 0 };
  if (it.where === 'road') {
    if (!num(a, -1e6, 1e6) || !num(b, -1e6, 1e6) || !num(c, -1e4, 1e4) || !num(d, -10, 10)) return null;
    [it.x, it.z, it.y, it.yaw] = [a, b, c, d];
  } else if (it.where === 'carried') {
    if (!whole(a, 0, 30)) return null;
    it.by = a;
  }
  return it;
}
function readJob(m: Record<string, unknown>, holder: string): Job | null {
  if (!Array.isArray(m.j) || !Array.isArray(m.i) || m.i.length < 1 || m.i.length > 8) return null;
  const [id, turn, to, metres, crew, trailer] = m.j as unknown[];
  if (typeof id !== 'string' || id.length > 20 || !whole(turn, 0, 1e6) || !whole(to, 0, DESTINATIONS.length - 1)) return null;
  if (!num(metres, 0, 1e6) || !whole(crew, 0, 2 ** 31 - 1) || !whole(trailer, 0, TRAILERS.length - 1)) return null;
  const items = m.i.map(readItem);
  if (items.some((it) => it === null)) return null;
  return { id, turn, holder, to, trailer, metres, crew, items: items as Item[] };
}

/** Is what another player says about the job to be believed over what we have? */
function goesBefore(next: Job, sender: string): boolean {
  if (!job || packing) return true;
  const now = performance.now();
  const holder = job.holder ?? myId ?? '';
  if (next.id !== job.id) return isMine() ? now < settledAt || sender < holder : now - heardAt > SILENT_MS || sender < holder;
  return next.turn > job.turn || (next.turn === job.turn && sender <= holder);
}

/** From another player: untrusted. The `op`s that start with `mv` of the `rescue` message */
export function onMovingMessage(peerId: string, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const m = raw as Record<string, unknown>;
  if (m.op === 'mv') {
    const next = readJob(m, peerId);
    if (!next || over.has(next.id) || !goesBefore(next, peerId)) return;
    if (packing) showCityNotice('Ktoś już zaczął przeprowadzkę');
    else if (!job) showCityNotice(`Przeprowadzka: ${DESTINATIONS[next.to].name}. Możesz pomóc!`);
    const kinds = next.items.map((it) => it.kind);
    if (job?.id !== next.id || kinds.join() !== job.items.map((it) => it.kind).join()) {
      const at = layOut(kinds, next.trailer);
      if (!at) return;
      places = at;
    }
    packing = false;
    job = next;
    heardAt = performance.now();
  } else if (m.op === 'mv-act') {
    if (isMine() && m.id === job?.id && whole(m.n, -1, 7)) act(String(m.act), m.n, slotOf(peerId));
  } else if (m.op === 'mv-end') {
    if (!job || job.id !== m.id || job.holder !== peerId || !Array.isArray(m.f)) return;
    const falls = job.items.map((_, i) => { const f = (m.f as unknown[])[i]; return whole(f, 0, 1e4) ? f : null; });
    settle(falls, whole(m.crew, 0, 2 ** 31 - 1) ? m.crew : job.crew, whole(m.of, 1, 32) ? m.of : 1);
  } else if (m.op === 'mv-off') {
    if (job?.id !== m.id || job?.holder !== peerId) return;
    over.add(job.id);
    drop();
    showCityNotice('Przeprowadzka odwołana');
  }
}

// --- the job from start to end -------------------------------------------------------------------

export interface Result {
  to: Destination;
  rows: Array<{ name: string; falls: number | null }>;
  /** For all of it, and for us alone */
  pay: number;
  mine: number;
  crew: number;
}
let result: Result | null = null;
export function closeResult(): void { result = null; refresh(); }

/** Not here any more. It may go on without us (we have left the room, or hear nothing), and then we can come back to it */
function drop(): void {
  const gps = getGpsGoal()?.name;
  if (job && !packing && (gps === goalName() || gps?.startsWith(LOST))) clearGpsGoal();
  job = null;
  packing = false;
  places = [];
  rig.cargo = false;
  refresh();
}

export function openPacking(): void {
  if (job || view.action?.id !== 'offer') return;
  pack(rig.type, drawDestination());
}
/** Another trailer, still by the hall: other things to move, to the same place */
export function repack(trailer: number): void {
  if (job && packing) pack(trailer, job.to);
}
function pack(trailer: number, to: number): void {
  const kinds = drawCargo(trailer);
  places = layOut(kinds, trailer)!;
  result = null;
  packing = true;
  rig.cargo = true;
  job = {
    id: Math.random().toString(36).slice(2, 10), turn: 0, holder: null, to, trailer,
    metres: Math.hypot(DESTINATIONS[to].x - rig.x, DESTINATIONS[to].z - rig.z), crew: 1 << mySlot(),
    items: kinds.map((kind) => ({ kind, strapped: false, where: 'deck', falls: 0, loose: 0, x: 0, y: 0, z: 0, yaw: 0, by: 0 })),
  };
  refresh();
}
const strapsLeft = (): number => (job ? strapsFor(job.items.length) - job.items.filter((it) => it.strapped).length : 0);
export function toggleStrap(i: number): void {
  const it = packing ? job?.items[i] : undefined;
  if (!it || (!it.strapped && strapsLeft() <= 0)) return;
  it.strapped = !it.strapped;
  refresh();
}
export function startMoving(): void {
  if (!job || !packing) return;
  packing = false;
  // Taken in a room we have only just come into: no need to wait any more
  settledAt = 0;
  leadHome();
  tell();
  refresh();
}
/** Off the packing list, or given up on the way */
export function cancelMoving(): void {
  if (!job) return;
  if (!packing) {
    if (!isMine()) return;
    send?.({ op: 'mv-off', id: job.id });
    showCityNotice('Zlecenie porzucone');
    over.add(job.id);
  }
  drop();
}

function settle(falls: Array<number | null>, crew: number, of: number): void {
  if (!job) return;
  const kinds = job.items.map((it) => it.kind);
  const pay = payFor(kinds, falls, job.metres, job.trailer);
  const helped = (crew & (1 << mySlot())) !== 0;
  const mine = helped ? Math.round(pay / of) : 0;
  result = helped
    ? { to: DESTINATIONS[job.to], rows: kinds.map((k, i) => ({ name: MOVABLES[k].name, falls: falls[i] })), pay, mine, crew: of }
    : null;
  if (helped) earn(mine, 'Przeprowadzka');
  else showCityNotice('Przeprowadzka zakończona');
  over.add(job.id);
  drop();
}
const LOST = 'Zguba: ';
const goalName = (): string => (job ? `Przeprowadzka: ${DESTINATIONS[job.to].name}` : '');
function leadHome(): void {
  if (job) setGpsGoal({ ...DESTINATIONS[job.to], name: goalName(), radius: 14 });
}

// --- what players do -----------------------------------------------------------------------------

/** The trailer this near to the address, a helper's car a bit further (m) */
const ARRIVED = 32;
const HELPER_ARRIVED = 70;
const STANDS = 1.2;
const trailerSpeed = (): number => Math.hypot(rig.vx, rig.vz);
const atGoal = (x: number, z: number, r: number): boolean => !!job && Math.hypot(DESTINATIONS[job.to].x - x, DESTINATIONS[job.to].z - z) < r;

/** Where a player was last seen: somebody who leaves the room with a sofa leaves the sofa there */
const seen = new Map<number, { x: number; z: number; y: number }>();
function carrierAt(slot: number): { x: number; z: number; y: number } | null {
  const id = peerInSlot(slot);
  if (id === myId || (id === null && !players.length)) return { x: me.x, z: me.z, y: me.y };
  const p = id ? remotePlayerPosesRef.current.get(id) : undefined;
  return p ? { x: p.x, z: p.z, y: getGroundY(p.x, p.z, p.y - 1.7) } : null;
}

/** Only where the job is kept */
function act(what: string, n: number, slot: number): void {
  if (!job) return;
  const it = job.items[n];
  if (what === 'take' && it?.where === 'road') {
    it.where = 'carried';
    it.by = slot;
    it.strapped = false;
  } else if (what === 'load' && it && (it.where === 'road' || (it.where === 'carried' && it.by === slot))) {
    it.where = 'deck';
    it.loose = 0;
    it.strapped = strapsLeft() > 0;
  } else if (what === 'finish' && atGoal(rig.x, rig.z, ARRIVED + 10)) {
    const falls = job.items.map((i) => {
      if (i.where === 'deck') return i.falls;
      const at = i.where === 'carried' ? carrierAt(i.by) : null;
      return at && atGoal(at.x, at.z, HELPER_ARRIVED) ? i.falls : null;
    });
    const of = crewSize(job.crew);
    send?.({ op: 'mv-end', id: job.id, f: falls, crew: job.crew, of });
    settle(falls, job.crew, of);
    return;
  } else return;
  joinCrew(slot);
  tell();
  refresh();
}
function ask(what: string, n: number): void {
  if (!job) return;
  if (isMine()) act(what, n, mySlot());
  else send?.({ op: 'mv-act', id: job.id, act: what, n });
}

export interface Action {
  id: 'offer' | 'take' | 'load' | 'finish' | 'lost' | 'goal';
  text: string;
  /** Something right here, not just the way somewhere */
  near: boolean;
}
export interface MovingView {
  action: Action | null;
  packing: { to: string; trailer: number; metres: number; pay: number; straps: number; left: number; items: Array<{ name: string; strapped: boolean; grip: number }> } | null;
  job: {
    to: string; deck: number; road: number; carried: number; all: number;
    /** We drive the trailer: what is about to go */
    shaky: string | null; loose: number; mine: boolean;
  } | null;
  result: Result | null;
}
let view: MovingView = { action: null, packing: null, job: null, result: null };
let target = -1;
const listeners = new Set<() => void>();
export const getMovingView = (): MovingView => view;
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};
export const useMoving = (): MovingView => useSyncExternalStore(subscribe, getMovingView);

/** Us in the world, from the frame loop: the car while in one, with the camera behind it */
const me = { x: 0, y: 0, z: 0, speed: 0, driving: false, riding: false, towing: false, valid: false };
export type Me = typeof me;
export function setMe(next: Me): void { Object.assign(me, next); }

const OFFER_REACH = 6.5;
const TAKE_REACH = { foot: 2.8, car: 5.5 };
const LOAD_REACH = { foot: 6, car: 9 };
/** How much one person can have on them, or on the roof of their car */
const HANDS = { foot: 1, car: 2 };

const metresText = (d: number): string => (d >= 1000 ? `${(d / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(d / 10) * 10} m`);

function findAction(): Action | null {
  target = -1;
  if (!me.valid || me.riding || result) return null;
  const toTrailer = rig.exists ? Math.hypot(rig.x - me.x, rig.z - me.z) : Infinity;
  const still = trailerSpeed() < STANDS;
  if (!job) {
    if (toTrailer > OFFER_REACH + (me.driving ? 1.5 : 0) || !still || me.speed > STANDS || rig.load || rig.guest || !isOnSite(rig.x, rig.z)) return null;
    return { id: 'offer', text: 'Przeprowadzki i przyczepy', near: true };
  }
  if (packing) return null;
  const how = me.driving ? 'car' : 'foot';
  const slot = mySlot();
  const own = job.items.flatMap((it, i) => (it.where === 'carried' && it.by === slot ? [i] : []));
  let [nearest, at] = [Infinity, -1];
  let reach = Infinity;
  job.items.forEach((it, i) => {
    if (it.where !== 'road') return;
    const d = Math.hypot(it.x - me.x, it.z - me.z);
    if (d < nearest) [nearest, at] = [d, i];
    reach = Math.min(reach, me.towing ? Math.min(d, Math.hypot(it.x - rig.x, it.z - rig.z)) : d);
  });
  if (me.speed < 2.5) {
    if (toTrailer < ARRIVED && still && atGoal(rig.x, rig.z, ARRIVED) && !(own.length && toTrailer < LOAD_REACH[how])) {
      const missing = job.items.filter((it) => it.where === 'road').length;
      return { id: 'finish', text: missing ? `Rozładuj bez zgub (${missing})` : 'Rozładuj i odbierz zapłatę', near: true };
    }
    if (own.length && toTrailer < LOAD_REACH[how] && still) {
      target = own[0];
      return { id: 'load', text: `Odłóż na przyczepę: ${MOVABLES[job.items[target].kind].name}`, near: true };
    }
    if (at >= 0 && reach < TAKE_REACH[how] + (me.towing ? 1 : 0)) {
      target = at;
      const { name } = MOVABLES[job.items[at].kind];
      if (me.towing || toTrailer < LOAD_REACH[how]) return { id: 'load', text: `Wrzuć na przyczepę: ${name}`, near: true };
      if (own.length < HANDS[how]) return { id: 'take', text: `${me.driving ? 'Weź na dach' : 'Podnieś'}: ${name}`, near: true };
      return null;
    }
  }
  const goal = getGpsGoal()?.name;
  if (at >= 0 && own.length < HANDS[how] && !goal?.startsWith(LOST)) {
    target = at;
    return { id: 'lost', text: `Prowadź do zguby (${metresText(nearest)})`, near: false };
  }
  if (goal !== goalName() && at < 0 && !atGoal(me.x, me.z, HELPER_ARRIVED)) return { id: 'goal', text: `Prowadź: ${DESTINATIONS[job.to].name}`, near: false };
  return null;
}

/** What the action is about: the piece of furniture on the road, or the trailer */
export function movingPlace(): { x: number; z: number } | null {
  const item = job?.items[target];
  return item?.where === 'road' ? item : rig.exists ? rig : null;
}

export function doMovingAction(): void {
  const a = view.action;
  if (!a) return;
  if (a.id === 'offer') openPacking();
  else if (a.id === 'goal') leadHome();
  else if (a.id === 'lost') {
    const it = job?.items[target];
    if (it) setGpsGoal({ x: it.x, z: it.z, name: LOST + MOVABLES[it.kind].name, radius: 6 });
  } else {
    const gps = getGpsGoal()?.name;
    ask(a.id, target);
    if (a.id !== 'finish' && gps?.startsWith(LOST)) leadHome();
  }
  refresh();
}

function refresh(): void {
  const items = job?.items ?? [];
  const count = (w: Where): number => items.filter((it) => it.where === w).length;
  const worst = items.reduce<Item | null>((a, it) => (it.where === 'deck' && it.loose > (a?.loose ?? 0) ? it : a), null);
  const next: MovingView = {
    action: findAction(),
    packing: job && packing ? {
      to: DESTINATIONS[job.to].name, trailer: job.trailer, metres: job.metres, pay: farePay(job.metres, job.trailer), straps: strapsFor(items.length), left: strapsLeft(),
      items: items.map((it) => ({ name: MOVABLES[it.kind].name, strapped: it.strapped, grip: MOVABLES[it.kind].grip })),
    } : null,
    job: job && !packing ? {
      to: DESTINATIONS[job.to].name, deck: count('deck'), road: count('road'), carried: count('carried'), all: items.length,
      shaky: me.towing && worst && worst.loose > 0.25 ? MOVABLES[worst.kind].name : null, loose: worst ? Math.min(95, Math.round(worst.loose * 20) * 5) : 0, mine: isMine(),
    } : null,
    result,
  };
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  listeners.forEach((fn) => fn());
}

// --- the clock: also in a hidden tab, unlike the frames ---------------------------------------------

const pins = new Map<number, () => void>();
export function stepMoving(): void {
  const now = performance.now();
  if (job && !packing) {
    if (isMine()) {
      job.items.forEach((it) => {
        if (it.where !== 'carried') return;
        const at = carrierAt(it.by);
        if (at) seen.set(it.by, at);
        if (!players.length || peerInSlot(it.by) !== null) return;
        const last = seen.get(it.by);
        if (last) Object.assign(it, last, { where: 'road', yaw: 0 });
        else it.where = 'deck';
        tell();
      });
      if (now - sentAt > HEARTBEAT_MS) tell();
    } else if (me.towing) takeOver();
    // The holder has left: one of those who stay goes on, everybody picks the same one
    else if (!players.some((p) => p.peerId === job?.holder)) {
      if (players.length && players.every((p) => p.peerId >= (myId ?? ''))) takeOver();
    } else if (now - heardAt > SILENT_MS) drop();
  }
  // Lost things on both maps
  job?.items.forEach((it, i) => {
    if (it.where === 'road' && !pins.has(i)) {
      pins.set(i, registerMapPlace({ id: `moving-${i}`, name: LOST + MOVABLES[it.kind].name, x: it.x, z: it.z, icon: 'pin' }));
    }
  });
  // Somebody else was quicker to the thing we were led to
  const gps = getGpsGoal()?.name;
  if (job && gps?.startsWith(LOST) && !job.items.some((it) => it.where === 'road' && gps === LOST + MOVABLES[it.kind].name)) leadHome();
  pins.forEach((off, i) => { if (job?.items[i]?.where !== 'road') { off(); pins.delete(i); } });
  refresh();
}
function takeOver(): void {
  if (!job) return;
  job.holder = null;
  job.turn++;
  if (me.towing) {
    joinCrew(mySlot());
    if (!getGpsGoal()) leadHome();
  }
  tell();
}

// --- the ride: only for the driver, every frame ------------------------------------------------------

/** What the load bears without moving at all (g), and how fast it gets loose above that */
const CALM_G = 0.32;
const LOOSEN = 0.45;
/** Side forces count in full, braking and pulling away less */
const ALONG = 0.75;
const STRAP = 5;
/** A bump at 10 m/s, and hitting something with 10 m/s lost at once */
const BUMP = 0.3;
const CRASH = 0.8;
/** Further than this in one frame: not driven there */
const JUMP_M = 60;

const ride = { x: 0, z: 0, vx: 0, vz: 0, rawX: 0, rawZ: 0, ready: false, bumpAt: 0 };
/** After the trailer has moved in this frame */
export function stepRide(delta: number): void {
  rig.cargo = job !== null;
  if (!rig.exists || delta <= 0) { ride.ready = false; return; }
  const dt = Math.min(delta, 0.05);
  const moved = Math.hypot(rig.x - ride.x, rig.z - ride.z);
  const [vx, vz] = [(rig.x - ride.x) / dt, (rig.z - ride.z) / dt];
  const had = ride.ready;
  const lost = Math.hypot(ride.rawX, ride.rawZ) - Math.hypot(vx, vz);
  const old = { x: ride.x, z: ride.z };
  [ride.x, ride.z, ride.ready] = [rig.x, rig.z, true];
  if (!had || moved > 8) {
    ride.vx = ride.vz = ride.rawX = ride.rawZ = 0;
    if (had && moved > JUMP_M && job && isMine()) leaveBehind(old);
    return;
  }
  [ride.rawX, ride.rawZ] = [vx, vz];
  const k = 1 - Math.exp(-dt / 0.14);
  const [dx, dz] = [(vx - ride.vx) * k, (vz - ride.vz) * k];
  ride.vx += dx;
  ride.vz += dz;
  if (!job || packing || !isMine() || !me.towing) return;

  const [s, c] = [Math.sin(rig.yaw), Math.cos(rig.yaw)];
  const along = ((dx * s + dz * c) / dt / 9.81) * ALONG;
  const side = (dx * c - dz * s) / dt / 9.81;
  let shake = Math.max(0, Math.min(1.5, Math.hypot(along, side)) - CALM_G) * LOOSEN * dt;
  const speed = Math.hypot(vx, vz);
  const now = performance.now();
  if (lost > 3) shake += Math.min(1, lost / 10) * CRASH;
  else if (speed > 2 && now > ride.bumpAt && Math.max(cityBumpAt(rig.x, rig.z), cityBumpAt(rig.x + c * 0.9, rig.z - s * 0.9)) > 0.015) {
    ride.bumpAt = now + 700;
    shake += Math.min(2, (speed / 10) ** 2) * BUMP;
  }
  if (shake > 0) shakeLoad(shake, side);
}

/** `side`: which way the trailer is being pulled, to the left > 0. Things go the other way */
export function shakeLoad(shake: number, side: number): void {
  const hold = TRAILERS[job?.trailer ?? 0].hold;
  let fell = false;
  job?.items.forEach((it, i) => {
    if (it.where !== 'deck') return;
    // Not all at the same moment
    it.loose += (shake * (0.7 + Math.random() * 0.6)) / (MOVABLES[it.kind].grip * (it.strapped ? STRAP : 1) * hold);
    if (it.loose < 1) return;
    fallOff(it, places[i], Math.abs(side) > 0.12 ? -Math.sign(side) : Math.sign(places[i].x) || (Math.random() < 0.5 ? -1 : 1));
    fell = true;
  });
  if (!fell) return;
  tell();
  refresh();
}

const isBlocked = (x: number, z: number): boolean => !isOnSite(x, z) && (isCityBuilding(x, z) || isCityWater(x, z) || hitsCityWall(x, z, 0, 1, 1));
function fallOff(it: Item, at: Place, side: number): void {
  const { closed, l } = TRAILERS[job?.trailer ?? 0];
  const from = trailerPoint(at.x, closed ? -l / 2 - 0.9 : at.z);
  const [ox, oz] = [Math.cos(rig.yaw), -Math.sin(rig.yaw)];
  const t = 0.35;
  const [mx, mz] = [from.x + ride.vx * t, from.z + ride.vz * t];
  // Off that side, else off the other one, else right behind: never into a house or the river
  const spots = (closed ? [0.4, 0] : [1.9 + Math.random() * 0.8, 1.6, -1.6, 0]).map((d) => [mx + ox * side * d, mz + oz * side * d]);
  const [x, z] = spots.find(([px, pz]) => !isBlocked(px, pz)) ?? [from.x, from.z];
  Object.assign(it, { where: 'road', strapped: false, loose: 0, falls: it.falls + 1, x, z, y: getGroundY(x, z, rig.y), yaw: wrapAngle(rig.yaw + Math.random() * 2 - 1) });
  playKnockdownSound(x, z, Math.min(1, 0.4 + MOVABLES[it.kind].grip * 0.4), 0.25);
  showCityNotice(`Spadło: ${MOVABLES[it.kind].name}!`);
}

/** The trailer was moved by magic (a tow truck, a stop, an arrest). The furniture was not */
function leaveBehind(from: { x: number; z: number }): void {
  if (!job || packing) { drop(); return; }
  let n = 0;
  job.items.forEach((it) => {
    if (it.where !== 'deck') return;
    const a = (n++ / 8) * Math.PI * 2;
    const [x, z] = [from.x + Math.cos(a) * 1.8, from.z + Math.sin(a) * 1.8];
    Object.assign(it, { where: 'road', strapped: false, loose: 0, x, z, y: getGroundY(x, z), yaw: a });
  });
  if (n) showCityNotice('Przyczepa przeniesiona, meble zostały na ulicy');
  tell();
}

export const payText = (r: Result): string => (isEconomyOn() ? (r.crew > 1 ? `${zl(r.pay)} na ${r.crew}: dla Ciebie ${zl(r.mine)}` : zl(r.mine)) : '');

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__moving = { job: getJob, view: getMovingView, shake: shakeLoad, act: doMovingAction, me, rig, places: getPlaces, straps: toggleStrap, start: startMoving, to: (i: number) => { if (job) job.to = i; }, destinations: DESTINATIONS };
}
