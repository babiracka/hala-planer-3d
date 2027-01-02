import { showCityNotice } from '../city/cityNotice';
import { PUSHED_OUT } from '../economy/rewards';
import { earn } from '../economy/wallet';
import { getTeleport, requestTeleport } from '../travel/teleport';
import type { DriftCarState } from '../utils/driftPhysics';
import { cancelGesture, currentGesture, startGesture } from '../utils/playerMoves';
import { localPlayerPose } from '../utils/playerPresence';
import { isOnSite } from '../city/bounds';
import { fillRuts } from '../utils/softGround';
import { playBeat, playHit } from './beatSound';
import { POINTS, RhythmTrack, type Arrow, type Verdict } from './rhythm';
import { TRAP_TEXT, trapAt, type Trap } from './traps';

/**
 * A car that stops in gravel, a ditch or a bush is stuck. A friend on foot pushes, the driver rocks it, both hitting
 * arrows to one beat, until it is out; or the tow truck comes. The driver's game keeps the score and tells the room
 * about it, the friend's game reports its hits. Everybody judges their own arrows, so a slow line spoils nothing.
 */

const FAST_KMH = 30;
const FAST_WITHIN_MS = 4000;
const SLOW_KMH = 8;
const STUCK_AFTER_S = 0.7;
/** Wheels this deep (0..1) that still spin for so long have dug the car in; the first warning comes earlier */
const DUG_IN = 0.85;
const DUG_AFTER_S = 2.5;
const DIGGING = 0.4;
const DUG_TEXT = 'Auto się zakopało!';
const TOW_S = 40;
const HELP_REACH = 6;
const TOGETHER = 1;
/** How far the car is moved while it is worked on (m), and by one hit */
const SLIDE = 1.2;
const ROCK = 0.16;
const ROCK_MS = 380;
const HEARTBEAT_MS = 1000;
/** Nothing heard from the other one for this long: gone */
const SILENT_MS = 5000;

interface StuckCar {
  carId: string;
  trap: Trap;
  x: number;
  z: number;
  rotY: number;
  /** Way out: 1 = forwards, -1 = back where it came from */
  dir: 1 | -1;
  length: number;
  progress: number;
  helper: string | null;
  seed: number;
}

interface OwnStuck extends StuckCar {
  text: string;
  helperSeen: number;
  /** Beats hit by the driver and by the friend */
  hits: [Set<number>, Set<number>];
  tow: number;
  loaded: boolean;
  kickAt: number;
  stepAt: number;
  sentAt: number;
}

let own: OwnStuck | null = null;
let track: RhythmTrack | null = null;
let helping: { peerId: string; car: StuckCar } | null = null;
let asked: { peerId: string; at: number } | null = null;
const others = new Map<string, { car: StuckCar; at: number }>();
let feedback: { text: string; good: boolean; at: number } | null = null;
let streak = 0;

let fastAt = -Infinity;
let slowFor = 0;
let dugFor = 0;
let warned = false;
let trapDir = { x: 0, z: 0 };
/** Freed here: not caught again before it has left the place */
let immune = false;
let towHeld = false;
let racing = false;
let lastBeat = -Infinity;

/** Tests only */
let stickNow = false;

let myId: string | null = null;
let send: ((data: unknown) => void) | null = null;
export function setRescueLink(peerId: string | null, sender: ((data: unknown) => void) | null): void {
  myId = peerId;
  send = sender;
  if (sender) return;
  others.clear();
  asked = null;
  if (helping) endHelp();
  if (own) dropHelper(own);
}
export const setRescueRacing = (on: boolean): void => { racing = on; };

const live = (): boolean => own !== null && performance.now() - own.stepAt < 1000;
/** Fast travel must not do the tow truck's job */
export const isCarStuck = (): boolean => live() && !own!.loaded;
/** The arrows belong to the mini game now */
export const isInRescue = (): boolean => track !== null;
export const isHelping = (): boolean => helping !== null;

export interface RescueView {
  stuck: { text: string; tow: number } | null;
  /** Somebody near needs a push */
  offer: boolean;
  game: { driver: boolean; progress: number } | null;
}
export function getRescueView(): RescueView {
  return {
    stuck: live() && !own!.loaded ? { text: own!.text, tow: Math.ceil(own!.tow) } : null,
    offer: !helping && !live() && carToHelp() !== null,
    game: track ? { driver: !helping, progress: (helping ? helping.car : own)?.progress ?? 0 } : null,
  };
}
export const getTrack = (): RhythmTrack | null => track;
export const getFeedback = () => feedback;

function say(text: string, good: boolean): void { feedback = { text, good, at: performance.now() }; }

function startTrack(seed: number, who: 0 | 1): void {
  track = new RhythmTrack(seed, who, performance.now());
  lastBeat = -Infinity;
  streak = 0;
  feedback = null;
}

// --- the driver -----------------------------------------------------------------------------

function tellState(o: OwnStuck): void {
  o.sentAt = performance.now();
  const { carId, trap, x, z, rotY, dir, length, progress, helper, seed } = o;
  send?.({ op: 'state', car: { carId, trap, x, z, rotY, dir, length, progress, helper, seed } });
}

function dropHelper(o: OwnStuck): void {
  if (!o.helper) return;
  o.helper = null;
  track = null;
  tellState(o);
}

function release(done: boolean): void {
  if (!own) return;
  send?.({ op: 'free', done });
  fillRuts(own.x, own.z, own.length);
  dugFor = 0;
  own = null;
  if (!helping) track = null;
  slowFor = 0;
  fastAt = -Infinity;
  immune = true;
}

/** A friend's car has pulled it out on a rope (breakdown/rope.ts) */
export function pullOut(): void {
  if (!isCarStuck()) return;
  release(true);
  showCityNotice('Auto wyciągnięte na lince!');
}

function score(o: OwnStuck, who: 0 | 1, beat: number, points: number): void {
  let gain = points;
  if (points > 0) {
    o.hits[who].add(beat);
    o.kickAt = performance.now();
    if (o.hits[1 - who].has(beat)) {
      gain += TOGETHER;
      streak++;
      say(streak > 1 ? `RAZEM! x${streak}` : 'RAZEM!', true);
    }
  } else streak = 0;
  o.progress = Math.max(0, Math.min(100, o.progress + gain));
  if (o.progress >= 100) {
    release(true);
    showCityNotice('Auto wyciągnięte! Można jechać');
  } else tellState(o);
}

/**
 * Once per frame for the car driven here, after its physics. True: it is stuck, and has been put back where it is held.
 * `held`: the key that calls the tow truck
 */
export function stepStuckCar(
  carId: string, ds: DriftCarState, length: number, towing: boolean, held: boolean, dt: number
): boolean {
  const now = performance.now();
  const pressed = held && !towHeld;
  towHeld = held;
  if (own && own.carId !== carId) release(false);
  if (own && Math.hypot(ds.x - own.x, ds.z - own.z) > 5) release(false);
  if (!own) {
    const kmh = Math.hypot(ds.vx, ds.vz) * 3.6;
    if (kmh > FAST_KMH) {
      fastAt = now;
      trapDir = { x: ds.vx, z: ds.vz };
    }
    if (immune && !trapAt(ds.x, ds.z, ds.rotY, length)) immune = false;
    const caught = kmh < SLOW_KMH && now - fastAt < FAST_WITHIN_MS && !racing && !towing && !immune
      ? trapAt(ds.x, ds.z, ds.rotY, length) : null;
    slowFor = caught ? slowFor + dt : 0;
    const digs = ds.dugIn > DIGGING && kmh < SLOW_KMH && Math.max(...ds.wheelSpin) > 0.3;
    if (digs && !warned) showCityNotice('Koła się zakopują: odpuść gaz i spróbuj wstecz');
    warned = digs || (warned && ds.dugIn > 0.2);
    // By the hall nobody is held for good, as with the other traps
    dugFor = digs && ds.dugIn > DUG_IN && kmh < 2 && !racing && !towing && !isOnSite(ds.x, ds.z) ? dugFor + dt : 0;
    const dug = dugFor > DUG_AFTER_S;
    if (!stickNow && !dug && (!caught || slowFor < STUCK_AFTER_S)) return false;
    if (dug) trapDir = { x: Math.sin(ds.rotY), z: Math.cos(ds.rotY) };
    // For the others it is a car in gravel: older games know no other kind
    getStuck(carId, ds, length, caught ?? 'gravel', dug ? DUG_TEXT : undefined);
    stickNow = false;
  }
  const o = own!;
  o.stepAt = now;

  // The truck could not put the car down: back to waiting
  if (o.loaded && !getTeleport()) o.loaded = false;
  if (o.helper) o.tow = 0;
  else if (o.tow > 0) {
    o.tow -= dt;
    if (o.tow <= 0) {
      o.loaded = true;
      requestTeleport({
        x: o.x, z: o.z,
        onArrive: () => { release(false); showCityNotice('Laweta odstawiła auto na drogę'); },
        onFail: () => showCityNotice('Laweta nie dojechała, zadzwoń jeszcze raz'),
      }, 'Laweta wyciąga auto');
    }
  } else if (pressed && !o.loaded) o.tow = TOW_S;

  if (o.helper && now - o.helperSeen > SILENT_MS) {
    dropHelper(o);
    showCityNotice('Pomocnik odszedł');
  }
  if (now - o.sentAt > HEARTBEAT_MS) tellState(o);

  const rock = Math.max(0, 1 - (now - o.kickAt) / ROCK_MS);
  const along = o.dir * ((SLIDE * o.progress) / 100 + ROCK * Math.sin(Math.PI * rock));
  ds.x = o.x + Math.sin(o.rotY) * along;
  ds.z = o.z + Math.cos(o.rotY) * along;
  ds.rotY = o.rotY;
  ds.vx = ds.vz = ds.vFwd = ds.vLat = ds.yawRate = 0;
  ds.colliding = false;
  return true;
}
/** The wheels spin in vain for a moment after a hit */
export const isRocking = (): boolean => own !== null && performance.now() - own.kickAt < ROCK_MS;

function getStuck(carId: string, ds: DriftCarState, length: number, trap: Trap, text = TRAP_TEXT[trap]): void {
  const ahead = Math.sin(ds.rotY) * trapDir.x + Math.cos(ds.rotY) * trapDir.z;
  own = {
    carId, trap, text, length, x: ds.x, z: ds.z, rotY: ds.rotY, dir: ahead > 0 ? -1 : 1,
    progress: 0, helper: null, seed: 0, helperSeen: 0, hits: [new Set(), new Set()],
    tow: 0, loaded: false, kickAt: -Infinity, stepAt: 0, sentAt: -Infinity,
  };
}

// --- the friend -----------------------------------------------------------------------------

/** Where the friend's car is that could use a push */
export const helpPlace = (): { x: number; z: number } | null => others.get(carToHelp() ?? '')?.car ?? null;
function carToHelp(): string | null {
  const me = localPlayerPose;
  if (!me.valid || me.mode !== 'walk') return null;
  const now = performance.now();
  let best = HELP_REACH;
  let found: string | null = null;
  others.forEach(({ car, at }, peerId) => {
    const d = Math.hypot(car.x - me.x, car.z - me.z);
    if (car.helper || now - at > SILENT_MS || d > best) return;
    best = d;
    found = peerId;
  });
  return found;
}

export function offerHelp(): boolean {
  const peerId = helping ? null : carToHelp();
  if (!peerId) return false;
  asked = { peerId, at: performance.now() };
  send?.({ op: 'help', to: peerId });
  return true;
}

function endHelp(): void {
  helping = null;
  track = null;
  if (currentGesture() === 'push') cancelGesture();
}

export function stopHelping(): void {
  if (!helping) return;
  send?.({ op: 'leave', to: helping.peerId });
  endHelp();
}

/** Where the friend stands and looks: at the end of the car to push at. `yaw` as of the camera */
export function pushingSpot(): { x: number; z: number; yaw: number } | null {
  if (!helping) return null;
  const { x, z, rotY, dir, length, progress } = helping.car;
  const along = dir * ((SLIDE * progress) / 100 - length / 2 - 0.62);
  return {
    x: x + Math.sin(rotY) * along, z: z + Math.cos(rotY) * along,
    yaw: Math.atan2(-dir * Math.sin(rotY), -dir * Math.cos(rotY)),
  };
}

// --- both -----------------------------------------------------------------------------------

function settle(beat: number, verdict: Verdict): void {
  const points = POINTS[verdict];
  say(verdict === 'perfect' ? 'IDEALNIE!' : verdict === 'good' ? 'Dobrze' : 'Pudło', points > 0);
  playHit(points > 0);
  if (helping) send?.({ op: 'hit', to: helping.peerId, seed: helping.car.seed, beat, points });
  else if (own) score(own, 0, beat, points);
}

export function pressArrow(arrow: Arrow): void {
  const hit = track?.press(arrow, performance.now());
  if (hit) settle(hit.beat, hit.verdict);
}

/** Once per frame of the overlay */
export function stepRescue(): void {
  const now = performance.now();
  others.forEach((o, id) => { if (now - o.at > SILENT_MS) others.delete(id); });
  if (own?.helper && !live()) dropHelper(own); // the driver got out
  if (helping) {
    if (!others.has(helping.peerId) || localPlayerPose.mode !== 'walk') stopHelping();
    else if (currentGesture() !== 'push') startGesture('push');
  }
  if (!track) return;
  track.step(now, (beat) => settle(beat, 'miss'));
  const beat = Math.floor(track?.beatAt(now) ?? lastBeat);
  if (beat > lastBeat) {
    lastBeat = beat;
    playBeat(beat);
  }
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

function readCar(raw: unknown): StuckCar | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const [x, z, rotY] = [num(r.x, -1e6, 1e6), num(r.z, -1e6, 1e6), num(r.rotY, -1e4, 1e4)];
  const [length, progress, seed] = [num(r.length, 1, 12), num(r.progress, 0, 100), num(r.seed, 0, 2 ** 31)];
  if (x === null || z === null || rotY === null || length === null || progress === null || seed === null) return null;
  if (typeof r.carId !== 'string' || !(r.trap === 'gravel' || r.trap === 'ditch' || r.trap === 'bush')) return null;
  return {
    carId: r.carId.slice(0, 80), trap: r.trap, x, z, rotY, length, progress, seed,
    dir: r.dir === -1 ? -1 : 1, helper: typeof r.helper === 'string' ? r.helper.slice(0, 80) : null,
  };
}

/** From another player: untrusted */
export function onRescueMessage(peerId: string, raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const m = raw as Record<string, unknown>;
  const now = performance.now();
  if (m.op === 'state') {
    const car = readCar(m.car);
    if (!car) return;
    others.set(peerId, { car, at: now });
    if (helping?.peerId === peerId) {
      if (car.helper === myId && car.seed === helping.car.seed) helping.car = car;
      else endHelp();
    } else if (car.helper !== null && car.helper === myId && !helping) {
      // Too late to join: tell the driver at once
      if (asked?.peerId !== peerId || now - asked.at > SILENT_MS || localPlayerPose.mode !== 'walk') {
        send?.({ op: 'leave', to: peerId });
        return;
      }
      asked = null;
      helping = { peerId, car };
      startTrack(car.seed, 1);
      startGesture('push');
    }
  } else if (m.op === 'free') {
    others.delete(peerId);
    if (helping?.peerId !== peerId) return;
    endHelp();
    if (m.done === true) {
      startGesture('dance');
      showCityNotice('Auto wyciągnięte! Dobra robota');
      earn(PUSHED_OUT, 'Pomoc na drodze');
    }
  } else if (m.to !== myId || !own) return;
  else if (m.op === 'help') {
    if (own.helper || own.loaded || !live()) return;
    own.helper = peerId;
    own.helperSeen = now;
    own.seed = Math.floor(Math.random() * 2 ** 31);
    own.hits = [new Set(), new Set()];
    startTrack(own.seed, 0);
    tellState(own);
  } else if (own.helper !== peerId) return;
  else if (m.op === 'leave') {
    dropHelper(own);
    showCityNotice('Pomocnik odszedł');
  } else if (m.op === 'hit' && m.seed === own.seed) {
    const beat = num(m.beat, 0, 1e5);
    const points = num(m.points, POINTS.miss, POINTS.perfect);
    if (beat === null || points === null) return;
    own.helperSeen = now;
    score(own, 1, beat, points);
  }
}

if (import.meta.env.DEV) {
  /** `__rescue.stick()`: the car driven here is stuck where it stands */
  (window as unknown as Record<string, unknown>).__rescue = {
    stick: () => { stickNow = true; }, view: getRescueView, state: () => ({ own, helping, track, others }), pressArrow,
  };
}
