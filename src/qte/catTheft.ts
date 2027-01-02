import { showCityNotice } from '../city/cityNotice';
import { cutParked, isParkedId, parkedInReach } from '../city/parkedCars';
import { addConverter } from '../economy/converters';
import { isEconomyOn, zl } from '../economy/wallet';
import { CATALOG, type SceneObject } from '../types';
import { hasNoCat, removeCat } from '../utils/carDamage';
import type { MultiplayerPlayer } from '../utils/multiplayer';
import { isElectric } from '../utils/noCat';
import { cancelGesture, currentGesture, startGesture } from '../utils/playerMoves';
import { localPlayerPose } from '../utils/playerPresence';
import { playBeat, playHit } from './beatSound';
import { POINTS, RhythmTrack, type Arrow, type Tempo, type Verdict } from './rhythm';
import { setAlarmSound, setGrinderSound } from './theftSound';
import { modeKey } from '../mode/gameMode';

/**
 * Cutting the catalytic converter out of a friend's parked car, or one on a car park (parkedCars.ts), to the same beat as pulling a car out (carRescue.ts).
 * A miss makes noise, and enough of it sets the car's alarm off. A friend may dance next to it to drown the grinder.
 *
 * The cutter's game keeps the score and tells the room, the dancer's reports its hits. Both travel in the `rescue`
 * message, with an `op` of their own. That the car has no converter any more is part of its damage (carDamage.ts).
 */

/** Quicker than pulling a car out, and it speeds up */
const TEMPO: Tempo = { fromMs: 500, toMs: 350, ramp: 20, rest: 0.2, goodMs: 140 };
/** Progress per arrow. About 13 s with plain hits, 7 s with perfect ones only */
const CUT: Record<Verdict, number> = { perfect: 6, good: 5, miss: -4 };
/** More for every perfect hit in a row after the first, up to COMBO_MAX of them */
const COMBO_BONUS = 2;
const COMBO_MAX = 5;
const TOGETHER = 2;
const MISS_NOISE = 20;
const COVER_HIT = 6;
const COVER_MISS = 8;
/** Noise that fades by itself (per second) */
const CALM = 2;
const COVER_REACH = 6;
const ALARM_MS = 10_000;
const LOCK_MS = 60_000;
const HEARTBEAT_MS = 1000;
const SILENT_MS = 5000;
const GRINDER_HEARD = 45;
const ALARM_HEARD = 160;

interface Cut {
  carId: string;
  label: string;
  x: number;
  z: number;
  rotY: number;
  width: number;
  length: number;
  progress: number;
  noise: number;
  helper: string | null;
  seed: number;
}
interface OwnCut extends Cut {
  /** It is out: marks the car */
  take: () => void;
  spot: { x: number; z: number; yaw: number };
  helperSeen: number;
  hits: [Set<number>, Set<number>];
  sentAt: number;
}
export interface Alarm { x: number; z: number; rotY: number; width: number; length: number; until: number }

let own: OwnCut | null = null;
let covering: { peerId: string; cut: Cut } | null = null;
let asked: { peerId: string; at: number } | null = null;
let track: RhythmTrack | null = null;
let feedback: { text: string; good: boolean; at: number } | null = null;
let streak = 0;
/** Perfect hits in a row */
let combo = 0;
let lastBeat = -Infinity;
let steppedAt = 0;
const others = new Map<string, { cut: Cut; at: number }>();
/** By car */
const alarms = new Map<string, Alarm>();
const locks = new Map<string, number>();

let target: { car: SceneObject; reachable: () => boolean } | null = null;
/** The car next to us on foot, null = none. `reachable`: it is not up on a lift or on the trailer */
export function setCatTarget(car: SceneObject | null, reachable: () => boolean): void {
  target = car ? { car, reachable } : null;
}
let players: readonly MultiplayerPlayer[] = [];
export function setTheftPlayers(list: readonly MultiplayerPlayer[]): void { players = list; }

let myId: string | null = null;
let send: ((data: unknown) => void) | null = null;
export function setTheftLink(peerId: string | null, sender: ((data: unknown) => void) | null): void {
  myId = peerId;
  send = sender;
  if (sender) return;
  others.clear();
  asked = null;
  if (covering) endCover();
  if (own) dropHelper(own);
}

export interface TheftView {
  game: { cutter: boolean; progress: number; noise: number; combo: number } | null;
  /** Somebody near is cutting and could use a dance */
  offer: boolean;
  /** The car next to us still has its converter, and nobody in it */
  canCut: boolean;
  /** It is one from a car park: no banner of a player's car to put the button in */
  parked: boolean;
}
let view: TheftView = { game: null, offer: false, canCut: false, parked: false };
const listeners = new Set<() => void>();
export const getTheftView = (): TheftView => view;
export function subscribeTheft(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function refresh(): void {
  const cut = own ?? covering?.cut;
  const free = own || covering ? null : carToCut();
  const next: TheftView = {
    game: cut && track ? { cutter: !!own, progress: Math.round(cut.progress), noise: Math.round(cut.noise), combo } : null,
    offer: !own && !covering && cutToCover() !== null,
    canCut: free !== null,
    parked: free !== null && isParkedId(free.carId),
  };
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  listeners.forEach((fn) => fn());
}

export const isInTheft = (): boolean => track !== null;
export const getTheftTrack = (): RhythmTrack | null => track;
export const getTheftFeedback = () => feedback;
export const forEachAlarm = (fn: (a: Alarm) => void): void => alarms.forEach(fn);

function say(text: string, good: boolean): void { feedback = { text, good, at: performance.now() }; }
function startTrack(seed: number, who: 0 | 1): void {
  track = new RhythmTrack(seed, who, performance.now(), TEMPO);
  lastBeat = -Infinity;
  streak = 0;
  combo = 0;
  feedback = null;
}

// --- the converters cut out on this device, without the economy -------------------------------------------------------

const KEY = modeKey('planer_hali_katalizatory_v1');
function countCut(): number {
  let count = 0;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { count?: unknown };
    if (typeof raw.count === 'number' && Number.isFinite(raw.count) && raw.count > 0) count = Math.round(raw.count);
    localStorage.setItem(KEY, JSON.stringify({ count: count + 1 }));
  } catch { /* not counted */ }
  return count + 1;
}

// --- the cutter ---------------------------------------------------------------------------------

const isTaken = (carId: string): boolean => players.some((p) => p.carId === carId || p.ride?.carId === carId);

type CatCar = Pick<OwnCut, 'carId' | 'label' | 'x' | 'z' | 'rotY' | 'width' | 'length' | 'take'>;
const isFree = (carId: string): boolean => {
  if ((locks.get(carId) ?? 0) > performance.now()) return false;
  for (const o of others.values()) if (o.cut.carId === carId) return false;
  return true;
};

/** The car next to us, if there is something to cut out: a player's comes first */
function carToCut(): CatCar | null {
  const me = localPlayerPose;
  if (!me.valid || me.mode !== 'walk') return null;
  if (target) {
    const { car, reachable } = target;
    if (hasNoCat(car.id) || isTaken(car.id) || !isFree(car.id) || isElectric(car) || !reachable()) return null;
    const { width, length } = CATALOG[car.kind];
    return { carId: car.id, label: car.label.slice(0, 40), x: car.x, z: car.z, rotY: car.rotationY, width, length, take: () => removeCat(car.id, car.kind) };
  }
  const p = parkedInReach(me.x, me.z);
  if (!p || !isFree(p.id)) return null;
  return { carId: p.id, label: 'zaparkowane auto', x: p.x, z: p.z, rotY: p.yaw, width: p.width, length: p.length, take: () => cutParked(p.id) };
}

/** Right at the edge of the car, where we came up to it, looking at it */
function spotAt(car: CatCar): OwnCut['spot'] {
  const { width, length } = car;
  const [s, c] = [Math.sin(car.rotY), Math.cos(car.rotY)];
  const [dx, dz] = [localPlayerPose.x - car.x, localPlayerPose.z - car.z];
  const [lx, lz] = [dx * c - dz * s, dx * s + dz * c];
  const ex = Math.max(-width / 2, Math.min(width / 2, lx));
  const ez = Math.max(-length / 2, Math.min(length / 2, lz));
  let [ox, oz] = [lx - ex, lz - ez];
  const d = Math.hypot(ox, oz);
  [ox, oz] = d > 0.01 ? [ox / d, oz / d] : [lx < 0 ? -1 : 1, 0];
  const [px, pz] = [ex + ox * 0.45, ez + oz * 0.45];
  return {
    x: car.x + px * c + pz * s, z: car.z - px * s + pz * c,
    yaw: Math.atan2(ox * c + oz * s, -ox * s + oz * c),
  };
}

export function startCut(): boolean {
  const car = own || covering ? null : carToCut();
  if (!car) return false;
  own = {
    ...car, progress: 0, noise: 0, helper: null, seed: newSeed(), spot: spotAt(car),
    helperSeen: 0, hits: [new Set(), new Set()], sentAt: 0,
  };
  startTrack(own.seed, 0);
  startGesture('cut');
  tellState(own);
  return true;
}
const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);
/** Where the cutter crouches. `yaw` as of the camera */
export const cuttingSpot = (): OwnCut['spot'] | null => own?.spot ?? null;

function wire(c: Cut): Cut {
  const cm = (v: number) => Math.round(v * 100) / 100;
  return {
    carId: c.carId, label: c.label, x: cm(c.x), z: cm(c.z), rotY: cm(c.rotY), width: c.width, length: c.length,
    progress: Math.round(c.progress), noise: Math.round(c.noise), helper: c.helper, seed: c.seed,
  };
}
function tellState(o: OwnCut): void {
  o.sentAt = performance.now();
  send?.({ op: 'cat', cut: wire(o) });
}

function dropHelper(o: OwnCut): void {
  if (!o.helper) return;
  o.helper = null;
  tellState(o);
  showCityNotice('Ziomek przestał zagłuszać');
}

type End = 'done' | 'alarm' | 'stop';
function endCut(how: End): void {
  if (!own) return;
  const o = own;
  own = null;
  track = null;
  send?.({ op: 'cat-end', how, cut: wire(o) });
  if (currentGesture() === 'cut') cancelGesture();
  if (how === 'done') {
    o.take();
    if (isEconomyOn()) {
      const { name, price, count, worth } = addConverter();
      showCityNotice(`${name}: skup złomu da ${zl(price)}${count > 1 ? ` (razem ${count} szt. za ${zl(worth)})` : ''}`);
    } else showCityNotice(`Masz katalizator! Już ${countCut()}. na koncie`);
  } else if (how === 'alarm') soundAlarm(o);
}

function soundAlarm(c: Cut): void {
  const now = performance.now();
  alarms.set(c.carId, { x: c.x, z: c.z, rotY: c.rotY, width: c.width, length: c.length, until: now + ALARM_MS });
  locks.set(c.carId, now + LOCK_MS);
  showCityNotice(isParkedId(c.carId) ? 'Alarm w zaparkowanym aucie!' : `Alarm w aucie: ${c.label}!`);
}

function score(o: OwnCut, who: 0 | 1, beat: number, points: number): void {
  if (who === 0) {
    o.progress += points;
    if (points < 0) o.noise += MISS_NOISE;
  } else o.noise += points > 0 ? -COVER_HIT : COVER_MISS;
  if (points > 0) {
    o.hits[who].add(beat);
    if (o.hits[1 - who].has(beat)) {
      o.progress += TOGETHER;
      streak++;
      say(streak > 1 ? `RAZEM! x${streak}` : 'RAZEM!', true);
    }
  } else streak = 0;
  o.progress = Math.max(0, Math.min(100, o.progress));
  o.noise = Math.max(0, Math.min(100, o.noise));
  if (o.progress >= 100) endCut('done');
  else if (o.noise >= 100) endCut('alarm');
  else tellState(o);
}

// --- the dancer -----------------------------------------------------------------------------------

/** Where the friend is who cuts, and the car whose converter is within reach */
export const coverPlace = (): { x: number; z: number } | null => others.get(cutToCover() ?? '')?.cut ?? null;
export const cutPlace = (): { x: number; z: number } | null => carToCut();
function cutToCover(): string | null {
  const me = localPlayerPose;
  if (!me.valid || me.mode !== 'walk') return null;
  let best = COVER_REACH;
  let found: string | null = null;
  others.forEach(({ cut }, peerId) => {
    const d = Math.hypot(cut.x - me.x, cut.z - me.z);
    if (cut.helper || d > best) return;
    best = d;
    found = peerId;
  });
  return found;
}

export function offerCover(): boolean {
  const peerId = own || covering ? null : cutToCover();
  if (!peerId) return false;
  asked = { peerId, at: performance.now() };
  send?.({ op: 'cat-help', to: peerId });
  return true;
}

function endCover(): void {
  covering = null;
  track = null;
  if (currentGesture() === 'dance') cancelGesture();
}

/** Either of us walks away */
export function stopTheft(): void {
  if (own) endCut('stop');
  if (!covering) return;
  send?.({ op: 'cat-leave', to: covering.peerId });
  endCover();
}

// --- both -----------------------------------------------------------------------------------------

function settle(beat: number, verdict: Verdict): void {
  const points = POINTS[verdict];
  combo = verdict === 'perfect' ? combo + 1 : 0;
  say(verdict === 'perfect' ? (combo > 1 ? `IDEALNIE! x${combo}` : 'IDEALNIE!') : verdict === 'good' ? 'Dobrze' : own ? 'HAŁAS!' : 'Pudło', points > 0);
  playHit(points > 0, combo);
  if (own) score(own, 0, beat, CUT[verdict] + COMBO_BONUS * Math.min(COMBO_MAX, Math.max(0, combo - 1)));
  else if (covering) send?.({ op: 'cat-hit', to: covering.peerId, seed: covering.cut.seed, beat, points });
}

export function pressTheftArrow(arrow: Arrow): void {
  const hit = track?.press(arrow, performance.now());
  if (hit) settle(hit.beat, hit.verdict);
}

let warnedIn: string | null = null;
/** Every frame at the wheel: whoever gets in is told once what is missing */
export function noteCatOf(carId: string): void {
  if (warnedIn === carId) return;
  warnedIn = carId;
  if (hasNoCat(carId)) showCityNotice('Ktoś wyciął katalizator! W hali założysz nowy');
}

/** Once per frame of the overlay */
export function stepTheft(): void {
  const now = performance.now();
  const dt = Math.min(0.25, (now - steppedAt) / 1000);
  steppedAt = now;
  if (localPlayerPose.mode !== 'drive') warnedIn = null;
  others.forEach((o, id) => { if (now - o.at > SILENT_MS) others.delete(id); });
  alarms.forEach((a, id) => { if (now > a.until) alarms.delete(id); });

  if (own) {
    own.noise = Math.max(0, own.noise - CALM * dt);
    if (isTaken(own.carId)) {
      endCut('stop');
      showCityNotice('Właściciel wrócił!');
    } else if (localPlayerPose.mode !== 'walk') endCut('stop');
    else {
      if (currentGesture() !== 'cut') startGesture('cut');
      if (own.helper && now - own.helperSeen > SILENT_MS) dropHelper(own);
      if (now - own.sentAt > HEARTBEAT_MS) tellState(own);
    }
  } else if (covering) {
    if (!others.has(covering.peerId) || localPlayerPose.mode !== 'walk') stopTheft();
    else if (currentGesture() !== 'dance') startGesture('dance');
  }

  if (track) {
    track.step(now, (beat) => settle(beat, 'miss'));
    const beat = Math.floor(track?.beatAt(now) ?? lastBeat);
    if (beat > lastBeat) {
      lastBeat = beat;
      playBeat(beat);
    }
  }

  const far = (p: { x: number; z: number }): number => Math.hypot(p.x - localPlayerPose.x, p.z - localPlayerPose.z);
  let grinder = own ? 2 : Infinity;
  others.forEach(({ cut }) => { grinder = Math.min(grinder, far(cut)); });
  setGrinderSound(Math.max(0, 1 - grinder / GRINDER_HEARD));
  let alarm = Infinity;
  alarms.forEach((a) => { alarm = Math.min(alarm, far(a)); });
  setAlarmSound(Math.max(0, 1 - alarm / ALARM_HEARD));
  refresh();
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

function readCut(raw: unknown): Cut | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const [x, z, rotY] = [num(r.x, -1e6, 1e6), num(r.z, -1e6, 1e6), num(r.rotY, -1e4, 1e4)];
  const [width, length, seed] = [num(r.width, 0.5, 4), num(r.length, 1, 12), num(r.seed, 0, 2 ** 31)];
  const [progress, noise] = [num(r.progress, 0, 100), num(r.noise, 0, 100)];
  if (x === null || z === null || rotY === null || width === null || length === null || seed === null) return null;
  if (progress === null || noise === null || typeof r.carId !== 'string') return null;
  return {
    carId: r.carId.slice(0, 80), label: typeof r.label === 'string' ? r.label.slice(0, 40) : 'auto',
    x, z, rotY, width, length, progress, noise, seed, helper: typeof r.helper === 'string' ? r.helper.slice(0, 80) : null,
  };
}

/** From another player: untrusted. The `op`s that start with `cat` of the `rescue` message */
export function onTheftMessage(peerId: string, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const m = raw as Record<string, unknown>;
  const now = performance.now();
  if (m.op === 'cat') {
    const cut = readCut(m.cut);
    if (!cut) return;
    others.set(peerId, { cut, at: now });
    // Both started on the same car: one of the two has to let go
    if (own?.carId === cut.carId && myId !== null && peerId < myId) {
      endCut('stop');
      showCityNotice('Ktoś już tnie to auto');
    }
    if (covering?.peerId === peerId) {
      if (cut.helper === myId && cut.seed === covering.cut.seed) covering.cut = cut;
      else endCover();
    } else if (cut.helper !== null && cut.helper === myId) {
      // Too late to join: tell the cutter at once
      if (own || covering || asked?.peerId !== peerId || now - asked.at > SILENT_MS || localPlayerPose.mode !== 'walk') {
        send?.({ op: 'cat-leave', to: peerId });
        return;
      }
      asked = null;
      covering = { peerId, cut };
      startTrack(cut.seed, 1);
      startGesture('dance');
    }
  } else if (m.op === 'cat-end') {
    others.delete(peerId);
    const cut = readCut(m.cut);
    if (m.how === 'done' && cut && isParkedId(cut.carId)) cutParked(cut.carId);
    if (covering?.peerId === peerId) {
      endCover();
      if (m.how === 'done') showCityNotice('Katalizator wycięty! Dobra robota');
    }
    if (m.how === 'alarm' && cut) soundAlarm(cut);
  } else if (m.to !== myId || !own) return;
  else if (m.op === 'cat-help') {
    if (own.helper) return;
    // A new beat for both, the work done so far stays
    own.helper = peerId;
    own.helperSeen = now;
    own.seed = newSeed();
    own.hits = [new Set(), new Set()];
    startTrack(own.seed, 0);
    tellState(own);
  } else if (own.helper !== peerId) return;
  else if (m.op === 'cat-leave') dropHelper(own);
  else if (m.op === 'cat-hit' && m.seed === own.seed) {
    const beat = num(m.beat, 0, 1e5);
    const points = num(m.points, POINTS.miss, POINTS.perfect);
    if (beat === null || points === null) return;
    own.helperSeen = now;
    score(own, 1, beat, points);
  }
}

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__theft = {
    view: getTheftView, state: () => ({ own, covering, track, others, alarms, locks, target }), startCut, removeCat,
  };
}
