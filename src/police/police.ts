import { isPoliceOn } from './policeSettings';
import { isInWorld, isOnSite } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { cityHeightAt, findCityContact, hitsCityWall, isCityBuilding, isCityOpen } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { boxContact } from '../utils/carContact';
import { HALL_ELEVATION } from '../utils/geometry';
import { localHeading, localPlayerPose } from '../utils/playerPresence';
import { punctureTires } from '../utils/tirePuncture';
import { pointAt, routes, type RoutePoint } from '../traffic/routes';
import { lightAt, RED, type StopLine } from '../traffic/signalPlan';
import { signals } from '../traffic/signals';
import { cars, hitTraffic, isWantedTrafficCar, takeTrafficCar, trafficClock, type OwnCar, type TrafficView } from '../traffic/trafficSim';
import type { SceneObject } from '../types';
import { leaksOil, PAPERS, papersOf, setPapers } from '../utils/carDamage';
import { EXAM_LIMIT, examFault, examSpeed, isInExam } from '../licence/exam';
import { addPoints, isLicenceTaken } from '../licence/licence';
import { isHot } from '../dealer/past';
import { faultsOf } from '../qte/faults';
import { getJob } from '../moving/moving';
import { hasGoods } from '../courier/key';
import { getZoneView } from '../speedzone/zoneStore';
import { endArrest, isArrestOver, startArrest } from './arrest';
import { isOverLimit } from '../needs/needs';
import { bribeChance, bribePrice, OFFENCES, speedFine, speedPoints, TOLERANCE, type OffenceKind } from './fines';
import { lanesNear, tauAt, type Lane } from './lanes';
import { forgetAll, lookOf, remember, rememberReport, timeToKnow, wantedAs, type Look, type Wanted } from './memory';
import { stepGuest, stepStrips, tellRecord } from './policeNet';
import { ESCAPE_PER_STAR, RADAR_RECORD } from '../economy/rewards';
import { earn, getWallet, isEconomyOn, payArrest, payFine, payOnTheSpot } from '../economy/wallet';
import { addPoliceTotals, getPoliceView, resetPoliceView, setPoliceView, type Fine } from './policeStore';
import { flashiness } from './flashy';
import { CHARM_CHANCE, makeTalk, talkAnswer } from './talk';
import { heli, resetHeli, stepHeli } from './heli';
import { besideLane, hash, mannedNear } from './posts';
import { layStrip, siteAhead, strips, wheelsOnSpikes } from './roadblock';
import { MAX_KMH } from '../utils/speedRecords';
import { radarRecords, RADARS } from './radars';
import { isPoliceModel, makeUnit, policeModel, units, type Unit } from './units';

/**
 * The police. Whoever breaks the rules in sight of a police car is wanted: one to five stars, with one to four cars
 * behind them. A chase follows the player's own trail, which is always a way a car can go. Close by they spin the
 * player round, get in front of them and brake, and box them in. Out of sight for long enough they are lost; next to a
 * police car and at a standstill the player is stopped, and pays.
 *
 * Everybody runs only the chase after themselves; the others get the cars (policeNet.ts).
 */

const LOOK = 0.12;
const PATROL_SIGHT = 110;
const TRAFFIC_SIGHT = 80;
const CHASE_SIGHT = 100;
/** Metres between two points of the trail, and how many are kept */
const STEP = 3;
const TRAIL = 500;
/** Slower than this the player is boxed in instead of rammed (m/s) */
const SLOW = 4;
/** How fast a police car goes (m/s): 144 km/h at one star, 202 at five. A quick car gets away from it */
const topSpeed = (): number => 36 + stars * 4;
/** Cars after the player at once, by stars. `few`: a weak computer */
const carsWanted = (few: boolean): number => Math.min(few ? 3 : 4, Math.max(1, stars - 1));
/** Until the next one comes (s) */
const UNIT_EVERY = 9;
/** Out of their sight for this long they have lost us (s): 6 at one star, 21 at five */
const patienceNow = (): number => stars === 1 ? 6 : 6 + stars * 3;
const STOP_NEAR = 11;
const STOP_TIME = 3.5;
/** The ticket stays on the screen for a while after the arrest */
const TICKET_TIME = 5;
/** Paying the fine at the roadside takes this long (s) */
const PAY_TIME = 4;
/** To choose what to say (s); src/police/police.css shows it running out */
const TALK_TIME = 15;
/** From here a patrol takes an interest in a car without papers (m), how long it then looks, and how often it may start (s) */
const PAPERS_SIGHT = 40;
const PAPERS_TIME = 6;
const PAPERS_EVERY = 45;
/** How often they check a car that was stolen before it was bought (s), and how likely they look it up */
const PLATES_EVERY = 45;
const PLATES_CHANCE = 0.4;
/** After being stopped there is time to have the car seen to (s) */
const CAR_PEACE = 120;
/** A patrol recognises a wanted car from here on (m) */
const STARE_SIGHT = 55;
/** Out of its sight all it has made out is gone after this long (s) */
const STARE_FADE = 4;
/** To look up the plates of a car stolen before it was bought (s) */
const PLATES_TIME = 4.5;
/** Tuned cars: how often a patrol nearby makes up its mind (s), how likely it is to mind the wildest one, and how long it then looks (s) */
const TUNING_EVERY = 20;
const TUNING_CHANCE = 0.35;
const TUNING_TIME = 6;
/** After it has looked at one: until the next may, for the wildest and for a hardly tuned one (s) */
const TUNING_PEACE = 150;
const TUNING_PEACE_MOST = 480;
/** After an escape, and between two patrols that take an interest in our car (s) */
const FIRST_STARE = 60;
const STARE_EVERY = 480;
/** The same while they have a witness's description (s) */
const REPORT_STARE_EVERY = 60;
/** Stars when a wanted car is recognised */
const KNOWN_STARS = 2;
/** In a chase an offence brings another star only this long after the last one (s), its fine counts at once */
const STAR_GAP = 35;
/** In sight for this long since the last star: another one, up to three (s) */
const STAR_EVERY = 90;
const STARS_BY_TIME = 3;
/** Around the hall nobody looks (m) */
const HOME_PEACE = 700;
/** Between two roadblocks (s) */
const BLOCK_EVERY = 45;
/** Stars from which they close the road */
const BLOCK_STARS = 3;
/** Part of them, from four stars on, that is spikes instead of cars across the road */
const SPIKES_SHARE = 0.2;
/** The gun and the cameras measure from here on (km/h) */
const SLOWEST = 30;

interface TrailPoint { x: number; z: number; y: number }
let trail: TrailPoint[] = [];
/** Number of the first point still kept: numbers of points never change */
let trailFrom = 0;
/** Last point where the police saw us */
let seenAt = -1;
let lastKnown: TrailPoint | undefined;
let hasContact = false;
let dispatchPending = false;

let stars = 0;
/** Somebody really was after us: only then is getting away worth anything */
let chased = false;
let lastSeen = 0;
let nextStar = 0;
/** When the last star came */
let lastStar = 0;
let nextUnit = 0;
let unitNo = 0;
let nextBlock = 0;
/** The roadblock ahead: where, which way, and whether it is still to be passed */
let block: { x: number; z: number; yaw: number; since: number } | null = null;
let stopping = 0;
let held = false;
/** Held only to pay the fine, until then (s); 0 = an arrest */
let payingUntil = 0;
/** Held, and they listen until then (s); 0 = nothing to decide */
let talkUntil = 0;
let immuneUntil = 0;
let minorPeaceUntil = 0;
let warning: { kind: OffenceKind; since: number; corrected: boolean } | null = null;
let ticketUntil = 0;
/** Neither driving nor on foot since (s): getting out takes a moment */
let absent = 0;
/** They hit us: what our car runs into until then (s) is not our doing */
let shoved = 0;
let cardUntil = 0;
const fines = new Map<OffenceKind, Fine>();
/** Nothing twice for the same thing right away */
const quiet = new Map<string, number>();

/** Our car as the police last saw it in this chase */
let seenLook: Look | null = null;
/** The patrol taking an interest in our car: why, and how far it has got (0-1) */
let stare: { carId: string; look: Wanted | null; hot: boolean; /** The registration papers are gone */ papers: boolean; /** How tuned it looks (0-1), 0 = not what they mind */ wild: number; got: number } | null = null;
/** By the page's own clock: the room's may jump */
let nextStare = 0;

let now = 0;
let nextLook = 0;
let nextPosts = 0;
let racing = false;
let wrongFor = 0;
let limit = 0;
/** Somebody on the ground saw us at the last look: they tell the helicopter */
let told = false;
let lanes: Lane[] = [];
let lines: StopLine[] = [];
let linesAt = { x: Infinity, z: Infinity };
const last = { x: NaN, z: NaN };
/** Posts without room for a car: not looked at again */
const hopeless = new Set<number>();

/** Player as the police sees them */
const me = { x: 0, z: 0, y: 0, vx: 0, vz: 0, v: 0, rotY: 0, length: 4.4, width: 1.8, driving: false, onFoot: false, car: '', object: undefined as SceneObject | undefined };

/** Being written a ticket: the car stays where it is */
export const policeHolds = (): boolean => held;
/** In a race nobody minds how one drives */
export const isPoliceRacing = (): boolean => racing;
export function setPoliceRacing(on: boolean): void { racing = on; if (on) dropChase(); }

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function dropChase(): void {
  hasContact = dispatchPending = told = false;
  calls.clear();
  lastKnown = undefined;
  seenAt = -1;
  if (talkUntil) { talkUntil = 0; held = false; }
  units.forEach((u) => { if (u.role === 'chase' || u.role === 'block') sendHome(u); });
  block = null;
  strips.delete('own');
  chased = false;
  stars = 0;
  stopping = 0;
  seenLook = null;
  stare = null;
  fines.clear();
  setPoliceView({ stars: 0, seen: false, away: 0, stop: 0, stare: 0, pending: 0, talk: null });
}

export function clearPolice(): void {
  hasContact = dispatchPending = told = false;
  calls.clear();
  lastKnown = undefined;
  units.clear();
  strips.clear();
  resetHeli();
  block = null;
  stars = stopping = absent = 0;
  chased = false;
  seenLook = null;
  stare = null;
  // The clock jumps on entering a room: no time from before may stay
  if (held) endArrest();
  held = false;
  payingUntil = talkUntil = 0;
  ticketUntil = cardUntil = immuneUntil = shoved = lastSeen = nextStar = nextUnit = nextBlock = nextLook = nextPosts = 0;
  fines.clear();
  quiet.clear();
  minorPeaceUntil = 0;
  warning = null;
  trail = [];
  trailFrom = 0;
  seenAt = -1;
  last.x = NaN;
  wrongFor = 0;
  resetPoliceView();
}

// ---------------------------------------------------------------------------
// Who sees the player
// ---------------------------------------------------------------------------

function clearLine(x: number, z: number, from: { x: number; z: number } = me): boolean {
  const d = Math.hypot(from.x - x, from.z - z);
  const n = d <= STOP_NEAR ? Math.max(2, Math.ceil(d / 0.5)) : Math.ceil(d / 4);
  for (let i = 1; i < n; i++) if (isCityBuilding(x + ((from.x - x) * i) / n, z + ((from.z - z) * i) / n)) return false;
  return true;
}
const sees = (x: number, z: number, y: number, reach: number): boolean =>
  Math.hypot(me.x - x, me.z - z) < reach && Math.abs(me.y - y) < 7 && clearLine(x, z);

type Witness = ({ unit: Unit } | { key: number }) & { d?: number };
/** The closest police car that sees us, chasing or not. `gun`: only those that can tell our speed, so none of the traffic's */
function witness(gun = false): Witness | null {
  let best = Infinity;
  let found: Witness | null = null;
  units.forEach((u) => {
    if (u.role === 'home' || u.role === 'guest') return;
    const d = Math.hypot(me.x - u.x, me.z - u.z);
    if (d < best && sees(u.x, u.z, u.y, u.role === 'chase' ? CHASE_SIGHT : PATROL_SIGHT)) { best = d; found = { unit: u, d }; }
  });
  if (!gun) cars.forEach((c) => {
    // The crew of the car the fence ordered notices nothing: giving chase it would leave the traffic, and could not be stolen
    if (!isPoliceModel(c.model) || c.hit || c.leaving || isWantedTrafficCar(c.key)) return;
    const d = Math.hypot(me.x - c.x, me.z - c.z);
    if (d < best && sees(c.x, c.z, c.y, TRAFFIC_SIGHT)) { best = d; found = { key: c.key, d }; }
  });
  return found;
}

/** Whoever saw it goes after us */
function pursue(w: Witness): void {
  if ('unit' in w) {
    if (w.unit.role === 'patrol') { w.unit.role = 'chase'; w.unit.siren = true; w.unit.at = -1; quiet.set(w.unit.id, now + 900); }
    return;
  }
  const c = takeTrafficCar(w.key);
  if (!c) return;
  const u = makeUnit(`police:${unitNo++}`, 'chase', c.model, c.x, c.z, c.y, c.yaw, now);
  u.v = Math.hypot(c.vx, c.vz);
}

// ---------------------------------------------------------------------------
// Offences
// ---------------------------------------------------------------------------

function recordSighting(): void {
  lastSeen = now;
  seenAt = trailFrom + trail.length - 1;
  lastKnown = trail[trail.length - 1];
}

function startChase(worth: number): void {
  stars = worth;
  hasContact = told = true;
  dispatchPending = false;
  recordSighting();
  lastStar = now;
  nextStar = now + STAR_EVERY;
  nextUnit = now + 6;
  nextBlock = now + 12;
  stopping = 0;
}

function endEncounter(immunity: number): void {
  immuneUntil = now + immunity;
  warning = null;
  minorPeaceUntil = now + 45;
  // A new serious speeding offence must not inherit the previous chase's debounce.
  quiet.delete('speed');
  quiet.set('tuning', Math.max(quiet.get('tuning') ?? 0, minorPeaceUntil));
}

function offend(kind: OffenceKind, w: Witness, fine: Fine, worth: number, minor = kind === 'red' || kind === 'wrongWay'): void {
  if (racing || isInExam() || now < immuneUntil || (quiet.get(kind) ?? 0) > now) return;
  if (!stars && minor) {
    if (now < minorPeaceUntil) return;
    if (!warning || now - warning.since >= 60) {
      warning = { kind, since: now, corrected: false };
      const advice = kind === 'speed' ? 'Zwolnij w 4 s' : kind === 'wrongWay' ? 'Wróć na swój pas w 4 s' : 'Czerwone światło';
      showCityNotice(`Pouczenie! ${advice}. Kolejne wykroczenie w 60 s = pościg`);
      return;
    }
    // Speed and direction are sampled repeatedly. Each red light is a separate crossing.
    if (!warning.corrected && kind !== 'red' && warning.kind === kind && now - warning.since < 4) return;
  }
  quiet.set(kind, now + (kind === 'ram' ? 5 : 25));
  const old = fines.get(kind);
  // Once per kind, the worst of it; ramming adds up
  if (kind === 'ram' && old) fines.set(kind, { text: fine.text, amount: old.amount + fine.amount, points: fine.points });
  else if (!old || old.amount < fine.amount) fines.set(kind, fine);
  if (!stars) startChase(worth);
  else if (stars < 5 && (kind === 'ram' || !old) && now > lastStar + STAR_GAP) { stars++; lastStar = now; nextStar = now + STAR_EVERY; }
  pursue(w);
}
const offence = (kind: Exclude<OffenceKind, 'speed'>, w: Witness): void => offend(kind, w, OFFENCES[kind], OFFENCES[kind].stars);

const ALARM = 0.4;
/** Nobody of the police saw it: somebody has to get the phone out, call and explain first (s) */
const CALL_TIME: readonly [number, number] = [12, 22];
/** From further away than this no car sent to the scene would find the player (m) */
const CALL_REACH = 260;
type CallKind = 'theft' | 'runOver' | 'drugs';
/** Calls still being made, once per kind. `seenAt`: where on the trail it happened, `look`: the car the witness describes */
const calls = new Map<CallKind, { due: number; at: TrailPoint; seenAt: number; look: Look | null }>();

function phone(kind: CallKind): void {
  if (calls.has(kind)) return;
  calls.set(kind, { due: now + CALL_TIME[0] + Math.random() * (CALL_TIME[1] - CALL_TIME[0]), at: { x: me.x, z: me.z, y: me.y }, seenAt: trailFrom + trail.length - 1,
    look: kind === 'runOver' && me.driving && me.object ? lookOf(me.object) : null });
}

/** The call is over: a car goes to the scene, whoever is far away by then is not found */
function stepCalls(): void {
  if (held) return;
  calls.forEach((call, kind) => {
    if (now < call.due) return;
    calls.delete(kind);
    if (isInExam() || now < immuneUntil) return;
    if (call.look) {
      rememberReport(call.look, call.at.x, call.at.z, [[kind, OFFENCES[kind]]]);
      nextStare = performance.now() / 1000 + FIRST_STARE;
    }
    if (stars) { if (!fines.has(kind)) fines.set(kind, OFFENCES[kind]); return; }
    if (Math.hypot(me.x - call.at.x, me.z - call.at.z) > CALL_REACH) { showCityNotice(call.look ? 'Świadek opisał auto policji. Zmień kolor albo unikaj patroli' : 'Policja dojechała na miejsce, ale ciebie już tam nie ma'); return; }
    called(kind, 1);
    seenAt = call.seenAt;
    lastKnown = call.at;
    showCityNotice('Zgłoszenie przyjęte: policja jedzie na miejsce');
  });
}
/** A car of the traffic was stolen. Seen by the police they come at once; else its alarm may still call them */
export function reportTheft(): void {
  if (!isPoliceOn()) return;
  const w = witness();
  if (w) { offence('theft', w); return; }
  if (stars || racing || now < immuneUntil || Math.random() > ALARM) return;
  phone('theft');
  showCityNotice('Alarm! Ktoś dzwoni na policję');
}

/** A caller reports the scene, not the player's movements afterwards. */
function called(kind: CallKind | 'meet', unitIn: number): void {
  fines.set(kind, OFFENCES[kind]);
  startChase(OFFENCES[kind].stars);
  hasContact = told = false;
  dispatchPending = true;
  nextUnit = now + unitIn;
}

/** We ran over a scooter rider (src/kukirin): there is always somebody who calls them */
export function reportRunOver(): void {
  if (!isPoliceOn()) return;
  const w = witness();
  if (w) offence('runOver', w);
  else if (!stars && !racing && !isInExam() && now >= immuneUntil) phone('runOver');
}

/** A customer of a courier run got the goods (src/courier). In sight of a patrol they come at once, else somebody may call them */
export function reportDeal(chance: number): void {
  if (!isPoliceOn()) return;
  const w = witness();
  if (w) { offence('drugs', w); return; }
  if (stars || racing || isInExam() || now < immuneUntil || Math.random() > chance) return;
  phone('drugs');
  showCityNotice('Sąsiad dzwoni po policję. Znikaj!');
}

/** Somebody called them to a meet on a car park (src/meet): they come for everybody who is there */
export function raidMeet(): void {
  if (!isPoliceOn() || stars || racing) return;
  called('meet', 1);
  showCityNotice('Policja na spocie! Uciekaj');
}

/** The player ran into something. `closing`: how fast; (dx, dz) points from them to it */
export function reportPlayerHit(id: string, closing: number, dx: number, dz: number): void {
  const own = me.vx * dx + me.vz * dz;
  const u = units.get(id);
  if (u) {
    const push = Math.min(12, closing * 0.6);
    u.px += dx * push;
    u.pz += dz * push;
    u.v = Math.max(0, u.v - closing * 0.5);
    if (u.role === 'chase' && closing > 1.5) { u.calm = now + (u.move === 'block' ? 0.3 : 1.2); if (u.move === 'ram') u.side = u.side === 1 ? -1 : 1; }
    // Being rammed by them is not our fault, nor is their braking right in front of us
    const theirs = own <= u.vx * -dx + u.vz * -dz || (u.role === 'chase' && u.move === 'block');
    if (theirs && closing > 2) shoved = now + 2;
    if (!theirs && now > shoved && own > 4 && u.role !== 'guest') offence('ram', { unit: u });
    return;
  }
  if (closing < 3 || own < 2 || now < shoved || !me.driving || racing) return;
  const w = witness();
  if (w) offence('crash', w);
}

/** Red lights: did the car's middle cross a stop line since the last frame? */
function crossedRed(x0: number, z0: number): boolean {
  const data = signals();
  if (!data) return false;
  if (Math.hypot(me.x - linesAt.x, me.z - linesAt.z) > 40) {
    linesAt = { x: me.x, z: me.z };
    lines = data.lines.filter((l) => Math.hypot(l.x - me.x, l.z - me.z) < 90);
  }
  for (const l of lines) {
    const [ux, uz] = [Math.sin(l.yaw), Math.cos(l.yaw)];
    const a = (x0 - l.x) * ux + (z0 - l.z) * uz;
    const b = (me.x - l.x) * ux + (me.z - l.z) * uz;
    if (a >= 0 || b < 0 || Math.abs((me.x - l.x) * uz - (me.z - l.z) * ux) > l.half || Math.abs(me.y - l.y) > 3) continue;
    if (lightAt(data.junctions[l.junction], l.group, now) === RED) return true;
  }
  return false;
}

function passRadars(x0: number, z0: number): void {
  for (const r of RADARS) {
    if (Math.abs(r.x - me.x) > 40 || Math.abs(r.z - me.z) > 40 || Math.abs(r.y - me.y) > 5) continue;
    const [ux, uz] = [Math.sin(r.yaw), Math.cos(r.yaw)];
    const a = (x0 - r.x) * ux + (z0 - r.z) * uz;
    const b = (me.x - r.x) * ux + (me.z - r.z) * uz;
    if ((a < 0) === (b < 0) || Math.abs((me.x - r.x) * uz - (me.z - r.z) * ux) > 14) continue;
    const kmh = Math.min(MAX_KMH, Math.round(me.v * 3.6));
    const key = `radar${r.id}`;
    if (kmh < SLOWEST || (quiet.get(key) ?? 0) > now) continue;
    quiet.set(key, now + 8);
    const before = radarRecords.ownBest(r.id);
    const record = radarRecords.add(r.id, { name: 'Ty', kmh, car: me.car, me: true });
    if (record) tellRecord(r.id, kmh, me.car);
    const fine = racing || isInExam() ? 0 : speedFine(kmh - r.limit);
    if (fine) {
      addPoliceTotals({ fines: fine });
      payFine(fine, 'Mandat z fotoradaru');
      const points = addPoints(speedPoints(kmh - r.limit));
      if (points) showCityNotice(points);
    }
    // After the fine, which is on the card anyway: the wallet shows only the last change
    if (record) earn(RADAR_RECORD, 'Rekord na fotoradarze');
    cardUntil = now + 7;
    setPoliceView({ card: { radar: r.id, kmh, limit: r.limit, fine, before }, flash: getPoliceView().flash + (fine ? 1 : 0) });
  }
}

/** Nobody looks for our car at home, nor while something else is going on */
const isLeftAlone = (): boolean => racing || isInExam() || now < immuneUntil || getJob()?.holder === null || getZoneView().run !== null
  || isOnSite(me.x, me.z) || Math.hypot(me.x, me.z) < HOME_PEACE;

/** A patrol takes its time over a car that is wanted for its looks, or whose plates it runs. In time one gets away from it */
function stareAt(w: Witness | null, dt: number): void {
  const car = me.driving ? me.object : undefined;
  if (stars || !car || (stare && stare.carId !== car.id) || isLeftAlone()) {
    stare = null;
    setPoliceView({ stare: 0 });
    return;
  }
  const near = w !== null && (w.d ?? Infinity) < STARE_SIGHT;
  const clock = performance.now() / 1000;
  if (!stare && near && clock > nextStare) {
    const look = wantedAs(car);
    // Bought on the used-car lot: now and then they run the plates of a car
    let hot = false;
    if (isHot(car) && now > (quiet.get('plates') ?? 0)) {
      quiet.set('plates', now + PLATES_EVERY);
      hot = Math.random() < PLATES_CHANCE;
    }
    if (look || hot) {
      stare = { carId: car.id, look, hot, papers: false, wild: 0, got: 0 };
      nextStare = clock + (look?.reported ? REPORT_STARE_EVERY : STARE_EVERY);
    }
  }
  // No valid inspection: every patrol close enough looks, but there is time to get away
  if (!stare && near && (w.d ?? Infinity) < PAPERS_SIGHT && papersOf(car.id) === PAPERS.taken && now > (quiet.get('papers') ?? 0)) {
    quiet.set('papers', now + PAPERS_EVERY);
    stare = { carId: car.id, look: null, hot: false, papers: true, wild: 0, got: 0 };
  }
  // The more a car stands out, the likelier they want a closer look. One from the factory never does
  if (!stare && near && now > (quiet.get('tuning') ?? 0)) {
    const wild = flashiness(car);
    if (wild > 0) {
      const minds = Math.random() < wild * TUNING_CHANCE;
      quiet.set('tuning', now + (minds ? TUNING_PEACE_MOST + (TUNING_PEACE - TUNING_PEACE_MOST) * wild : TUNING_EVERY));
      if (minds) stare = { carId: car.id, look: null, hot: false, papers: false, wild, got: 0 };
    }
  }
  if (!stare) return;
  const time = Math.min(stare.hot ? PLATES_TIME : Infinity, stare.look ? timeToKnow(stare.look, car, me.x, me.z) : Infinity, stare.papers ? PAPERS_TIME : Infinity, stare.wild ? TUNING_TIME : Infinity);
  stare.got += near ? dt / time : -dt / STARE_FADE;
  if (stare.got >= 1 && w) {
    const { look, hot, papers, wild } = stare;
    stare = null;
    // Not a new offence: the old ones are still to be paid
    look?.fines.forEach(([kind, fine]) => fines.set(kind, fine));
    if (hot) fines.set('theft', { text: 'Auto figuruje jako kradzione', amount: 2000, points: 0 });
    if (wild) fines.set('tuning', { ...OFFENCES.tuning, amount: Math.round((OFFENCES.tuning.amount + 900 * wild) / 50) * 50 });
    if (papers) fines.set('papers', OFFENCES.papers);
    startChase(papers ? OFFENCES.papers.stars : wild ? OFFENCES.tuning.stars : KNOWN_STARS);
    seenLook = lookOf(car);
    pursue(w);
    showCityNotice(look ? 'Patrol rozpoznał auto' : papers ? 'Kontrola: auto bez ważnego przeglądu' : wild ? 'Kontrola: auto za bardzo rzuca się w oczy' : 'Tablice sprawdzone: auto kradzione');
  } else if (stare.got <= 0) stare = null;
  setPoliceView({ stare: stare ? Math.max(1, Math.round(stare.got * 20)) : 0 });
}

/** A few times a second: the limit here, and what the police sees of it */
function watch(dt: number): void {
  lanes = me.driving && !isOnSite(me.x, me.z) ? lanesNear(me.x, me.z, me.y, 10) : [];
  const [fx, fz] = [Math.sin(me.rotY), Math.cos(me.rotY)];
  const ours = lanes.find((l) => l.ux * fx + l.uz * fz > 0.5) ?? lanes[0];
  limit = ours?.limit ?? 0;
  const rawKmh = me.v * 3.6;
  const kmh = Math.round(rawKmh);
  // The examiner minds the speed off the streets as well
  const minded = limit || (isInExam() && me.driving ? EXAM_LIMIT : 0);
  setPoliceView({ limit: racing ? 0 : minded, speeding: minded > 0 && kmh > minded + TOLERANCE });

  // In the middle of a lane, against it, and no lane of our own anywhere near
  const [vx, vz] = [me.vx / Math.max(me.v, 0.1), me.vz / Math.max(me.v, 0.1)];
  const against = me.v > 6 && lanes.length > 0 && lanes[0].d < 1.5 && lanes[0].ux * vx + lanes[0].uz * vz < -0.85
    && !lanes.some((l) => l.d < 2.5 && l.ux * vx + l.uz * vz > 0.5);
  wrongFor = against ? wrongFor + dt : 0;

  if (warning?.kind === 'speed' && limit && kmh <= limit + TOLERANCE) warning.corrected = true;
  if (warning?.kind === 'wrongWay' && !against) warning.corrected = true;

  examSpeed(minded ? rawKmh - minded : 0, dt);
  if (wrongFor > 3.5) examFault('wrongWay');

  const w = witness();
  if (stars) {
    hasContact = w !== null || heli.sees;
    if (hasContact) { recordSighting(); dispatchPending = false; }
    if (w && !('unit' in w)) pursue(w);
    if (hasContact && me.driving && me.object) seenLook = lookOf(me.object);
    told = w !== null;
    setPoliceView({ seen: hasContact });
  }
  stareAt(w, dt);
  if (!w || !me.driving) return;
  const over = kmh - limit;
  const gun = limit && speedFine(over) ? witness(true) : null;
  if (gun) offend('speed', gun, { text: `Prędkość ${kmh} km/h przy ${limit} km/h`, amount: speedFine(over), points: speedPoints(over) }, over > 50 ? 2 : 1, over <= 30);
  if (wrongFor > 3.5) offence('wrongWay', w);
  if (me.object && leaksOil(me.object.id)) offence('oil', w);
}

// ---------------------------------------------------------------------------
// The chase
// ---------------------------------------------------------------------------

function leaveTrail(): void {
  const end = trail[trail.length - 1];
  if (end && Math.hypot(end.x - me.x, end.z - me.z) < STEP) return;
  if (isOnSite(me.x, me.z)) return;
  trail.push({ x: me.x, z: me.z, y: me.y });
  if (trail.length > TRAIL) { trail.shift(); trailFrom++; }
}

function nearestOnTrail(u: Unit): number {
  let best = Infinity;
  let at = trailFrom;
  for (let i = 0; i <= seenAt - trailFrom; i++) {
    const p = trail[i];
    const d = Math.hypot(p.x - u.x, p.z - u.z);
    if (d <= best) { best = d; at = trailFrom + i; }
  }
  return at;
}

/** Where to drive instead of (tx, tz) to get past the traffic, and how fast at most */
const way = { x: 0, z: 0, v: 0 };
function dodge(u: Unit, tx: number, tz: number, want: number): void {
  way.x = tx;
  way.z = tz;
  way.v = want;
  const d = Math.hypot(tx - u.x, tz - u.z);
  if (d < 0.5 || u.v < 1) return;
  const [fx, fz] = [(tx - u.x) / d, (tz - u.z) / d];
  // Nothing behind the player matters
  let nearest = Math.min(8 + u.v * 1.1, Math.max(d, u.dist));
  cars.forEach((c) => {
    if (c.ghost || c.scale < 1 || Math.abs(c.y - u.y) > 2) return;
    const [dx, dz] = [c.x - u.x, c.z - u.z];
    const a = dx * fx + dz * fz;
    if (a < 0 || a > nearest) return;
    const along = c.vx * fx + c.vz * fz;
    // It gets away from us by itself
    if (along > u.v) return;
    const [cos, sin] = [Math.abs(Math.cos(c.yaw - u.yaw)), Math.abs(Math.sin(c.yaw - u.yaw))];
    const need = (u.width + c.width * cos + c.length * sin) / 2 + 0.4;
    // Left of our way, by the time we get there
    const l = dx * fz - dz * fx + (c.vx * fz - c.vz * fx) * Math.min(1, a / Math.max(1, u.v - along));
    if (Math.abs(l) >= need) return;
    nearest = a;
    const side = l > 0 ? -1 : 1;
    for (const k of [side, -side]) {
      const off = l + k * need;
      const [x, z] = [u.x + fx * a + fz * off, u.z + fz * a - fx * off];
      if (hitsCityWall(x, z, Math.atan2(fx, fz), u.width, u.length)) continue;
      way.x = x;
      way.z = z;
      way.v = want;
      return;
    }
    // No room on either side: behind it
    way.x = tx;
    way.z = tz;
    way.v = Math.min(want, Math.max(0, along) + Math.max(0, a - (u.length + c.length) / 2 - 1));
  });
}

/** What it could not get past it pushes aside */
function bump(u: Unit): void {
  cars.forEach((c) => {
    if (c.ghost || c.scale < 1 || Math.abs(c.x - u.x) > 7 || Math.abs(c.z - u.z) > 7 || Math.abs(c.y - u.y) > 2) return;
    const hit = boxContact(u.x, u.z, Math.sin(u.yaw), Math.cos(u.yaw), u.width / 2, u.length / 2, c.x, c.z, Math.sin(c.yaw), Math.cos(c.yaw), c.width / 2, c.length / 2);
    if (!hit) return;
    u.x += hit.nx * hit.pen;
    u.z += hit.nz * hit.pen;
    const closing = (c.vx - u.vx) * hit.nx + (c.vz - u.vz) * hit.nz;
    if (closing <= 0) return;
    hitTraffic(c.id, closing, -hit.nx, -hit.nz, u.x, u.z);
    // Only what it hits head-on slows it down
    u.v *= 1 - 0.4 * Math.max(0, -(hit.nx * Math.sin(u.yaw) + hit.nz * Math.cos(u.yaw))) * Math.min(1, closing / 8);
  });
}

/** Turns towards a point and drives; true = something is in the way */
function steer(u: Unit, tx: number, tz: number, want: number, dt: number, walls: boolean): boolean {
  if (u.role === 'chase') { dodge(u, tx, tz, want); tx = way.x; tz = way.z; want = way.v; }
  if (u.role === 'chase' && hasContact && stars === 1) {
    // Start braking even before the last 40 m: leave room to stop if the driver pulls over.
    const gap = Math.max(0, u.dist - (u.length + me.length) / 2 - 3);
    want = Math.min(want, Math.sqrt(2 * 8 * gap + me.v * me.v));
  }
  const turn = wrap(Math.atan2(tx - u.x, tz - u.z) - u.yaw);
  const speed = Math.min(want, Math.abs(turn) > 0.35 ? Math.max(6, 11 / Math.abs(turn)) : want);
  u.braking = speed < u.v - 0.5 || (u.v < 0.3 && speed < 0.3);
  const power = u.role !== 'chase' ? 1 : u.model === policeModel(true) ? 0.6 : 0.85;
  u.v = speed > u.v ? Math.min(speed, u.v + power * Math.max(2.5, 7.5 - u.v * 0.1) * dt) : Math.max(speed, u.v - 13 * dt);
  const rate = Math.min(2.4, u.v * 0.4, (u.role === 'chase' ? 12 : 15) / Math.max(u.v, 1));
  u.yaw = wrap(u.yaw + Math.max(-rate * dt, Math.min(rate * dt, turn)));
  u.vx = Math.sin(u.yaw) * u.v + u.px;
  u.vz = Math.cos(u.yaw) * u.v + u.pz;
  const fade = Math.exp(-3.5 * dt);
  u.px *= fade;
  u.pz *= fade;
  const [x, z] = [u.x + u.vx * dt, u.z + u.vz * dt];
  const hit = (u.role === 'chase' || (walls && u.v > 0.5)) && hitsCityWall(x, z, u.yaw, u.width, u.length);
  if (hit && !isCityBuilding(x, z)) {
    // Only brushed with its side: it scrapes along
    const c = findCityContact(x, z, u.yaw, u.width, u.length);
    if (c && c.pen < 0.6 && Math.abs(c.nx * Math.sin(u.yaw) + c.nz * Math.cos(u.yaw)) < 0.5) {
      u.x = x + c.nx * c.pen;
      u.z = z + c.nz * c.pen;
      u.v *= 1 - Math.min(0.5, dt);
      return false;
    }
  }
  if (!isInWorld(x, z) || isOnSite(x, z) || hit) {
    u.v *= 0.3;
    u.vx = u.vz = u.px = u.pz = 0;
    return true;
  }
  u.x = x;
  u.z = z;
  if (u.role === 'chase') bump(u);
  return false;
}

/** How fast the trail can be driven from a point on */
function trailSpeed(i: number, v: number): number {
  const ahead = Math.min(seenAt - trailFrom, i + 2 + Math.ceil((v * 0.9) / STEP));
  if (ahead - i < 3) return Infinity;
  const mid = trail[(i + ahead) >> 1];
  const turn = Math.abs(wrap(Math.atan2(trail[ahead].x - mid.x, trail[ahead].z - mid.z) - Math.atan2(mid.x - trail[i].x, mid.z - trail[i].z)));
  return Math.sqrt((10 * (ahead - i) * STEP) / 2 / Math.max(turn, 0.02));
}

/** What a police car next to the player does now. One at a time gets in front, the others ram */
function plan(u: Unit): void {
  let blocked = false;
  units.forEach((o) => { if (o !== u && o.role === 'chase' && o.move === 'block' && o.dist < 40) blocked = true; });
  if (now < u.until && !(u.move === 'ram' && me.v < SLOW && !blocked)) return;
  u.move = !blocked && (me.v < SLOW || u.move === 'ram') ? 'block' : 'ram';
  u.until = now + (u.move === 'block' ? 9 : 6);
  u.side = u.side === 1 ? -1 : 1;
}

/** Close to a driving player: spin them round, box them in. True = ran into a wall */
function attack(u: Unit, dt: number): boolean {
  plan(u);
  // As the player sees it: `a` ahead of them, `l` to their left
  const [fx, fz] = me.v > 3 ? [me.vx / me.v, me.vz / me.v] : [Math.sin(me.rotY), Math.cos(me.rotY)];
  const [dx, dz] = [u.x - me.x, u.z - me.z];
  const a = dx * fx + dz * fz;
  const l = dx * fz - dz * fx;
  const both = (u.length + me.length) / 2;
  const beside = (u.width + me.width) / 2 + 0.3;
  const go = (ta: number, tl: number, want: number, lead: number): boolean =>
    steer(u, me.x + fx * (ta + me.v * lead) + fz * tl, me.z + fz * (ta + me.v * lead) - fx * tl, Math.max(0, Math.min(topSpeed(), want)), dt, true);

  if (me.v < SLOW) {
    // Nearly stopped: one across the nose, the others at the tail or the doors
    if (u.move === 'ram') return go(0, 0, Math.sqrt(12 * Math.max(0, Math.hypot(a, l) - both - 0.3)), 0);
    if (a < both * 0.7) return go(both + 2, u.side * (beside + 0.6), Math.abs(l) < beside && a > -both - 2 ? 3 : 6 + Math.sqrt(12 * Math.max(0, -a - both - 5)), 0);
    return go(both, 0, a < both + 5 && Math.abs(l) < 1.2 ? 0 : 5, 0);
  }
  const same = Math.sin(u.yaw) * fx + Math.cos(u.yaw) * fz > 0.3;
  if (a > 0 && !same) {
    // Coming the other way: drive into their path.
    return go(0, 0, 9, Math.min(1.5, a / (me.v + 9)));
  }
  const lead = Math.max(0.45, Math.min(1, Math.hypot(a, l) / Math.max(u.v, 8)));
  // Just hit them: a little room for the next run-up
  if (now < u.calm) return go(-both - 4, u.side * beside, me.v + (-both - 4 - a) * 0.9, lead);
  if (u.move === 'block') {
    // Past them on one side, then in front, and on the brakes
    if (a < both + 1) return go(both + 6, u.side * (beside + 0.5), me.v + 5 + stars, lead);
    return go(both + 4, 0, a > both + 14 ? me.v - 12 : me.v - 3 - stars, lead);
  }
  // Nose next to their rear wheel, then turn in
  if (a > -both + 0.8 && a < both * 0.4 && Math.abs(l) < beside + 1.2) return go(0, -Math.sign(l) * 0.5, me.v + 2, 0.4);
  const at = -both + 1.6;
  return go(at, u.side * beside, me.v + Math.max(-9, Math.min(8, (at - a) * 0.9 + 2)), lead);
}

/** The player's car is solid for them as well. A little overlap stays: from it the player's car takes the blow */
function touch(u: Unit): void {
  if (!me.driving || u.dist > 12 || Math.abs(me.y - u.y) > 2) return;
  const c = boxContact(u.x, u.z, Math.sin(u.yaw), Math.cos(u.yaw), u.width / 2, u.length / 2, me.x, me.z, Math.sin(me.rotY), Math.cos(me.rotY), me.width / 2, me.length / 2);
  if (!c) return;
  const closing = (me.vx - u.vx) * c.nx + (me.vz - u.vz) * c.nz;
  const out = c.pen - (closing > 1.5 ? 0.12 : 0);
  // Only who drives into the player backs out: a standing police car is not to be pushed aside
  if (out > 0 && u.vx * c.nx + u.vz * c.nz < -0.2) { u.x += c.nx * out; u.z += c.nz * out; }
  // Leaning on a car that stands: no pushing it through a wall
  if (closing <= 1.5 && me.v < SLOW) { u.v = Math.min(u.v, 0.5); u.vx = u.vz = 0; }
}

function chase(u: Unit, order: number, dt: number): void {
  const d = Math.hypot(me.x - u.x, me.z - u.z);
  const top = topSpeed();
  const near = hasContact && d < 40 && now > u.onTrail && Math.abs(me.y - u.y) < 3 && clearLine(u.x, u.z);
  if (near) {
    u.at = -1;
    u.idle = 0;
    if (me.driving && !held && stars >= 2) {
      if (attack(u, dt)) { u.onTrail = now + 1.5; u.side = u.side === 1 ? -1 : 1; }
      touch(u);
      return;
    }
    // At one star, on foot, or being written a ticket: they pull up, one behind the other
    const gap = d - (u.length + me.length) / 2 - 3 - order * 5;
    // An oncoming patrol brakes in its own lane to let the player pass.
    const yieldWay = stars === 1 && me.driving && me.v >= SLOW
      && (u.x - me.x) * me.vx + (u.z - me.z) * me.vz > 0
      && Math.sin(u.yaw) * me.vx + Math.cos(u.yaw) * me.vz <= 0.3 * me.v;
    if (yieldWay) steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, true);
    else if (steer(u, me.x, me.z, held ? 0 : Math.max(0, Math.min(top, gap * 0.9)), dt, d > 8)) u.onTrail = now + 3;
    if (stars === 1 && !held) touch(u);
    return;
  }
  // The player is still on their way to it: it waits for them
  if (hasContact && me.v > 6 && ((u.x - me.x) * me.vx + (u.z - me.z) * me.vz) / (d * me.v) > 0.3) {
    steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, false);
    u.at = -1;
    u.idle = 0;
    return;
  }
  // The last known point can fall out of the rolling buffer before the search expires.
  if (seenAt < trailFrom) { steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, true); return; }
  if (u.at < trailFrom || u.at > seenAt) u.at = nearestOnTrail(u);
  const end = seenAt;
  const reach = 5 + u.v * 0.35;
  const from = u.at;
  while (u.at < end) {
    const p = trail[u.at - trailFrom];
    if (Math.hypot(p.x - u.x, p.z - u.z) > reach) break;
    u.at++;
  }
  const p = trail[u.at - trailFrom];
  const left = (end - u.at) * STEP + Math.hypot(p.x - u.x, p.z - u.z);
  // Lost: it waits where it saw us last
  const want = Math.min(top, trailSpeed(u.at - trailFrom, u.v), left < 6 ? 0 : Math.sqrt(2 * 8 * left) + (hasContact ? me.v : 0));
  steer(u, p.x, p.z, want, dt, true);
  u.idle = u.at > from || left < 8 ? 0 : u.idle + dt;
}

/** Another car on the trail, far enough behind not to be seen coming out of nowhere */
function reinforce(view: TrafficView): void {
  // The next point sets the heading, so both must have been reported.
  const [fx, fz] = me.v > 2 ? [me.vx / me.v, me.vz / me.v] : [Math.sin(me.rotY), Math.cos(me.rotY)];
  const occupied = [...units.values(), ...cars.values()];
  for (let i = seenAt - trailFrom - 1; i >= 0; i--) {
    const p = trail[i];
    const [dx, dz] = [p.x - me.x, p.z - me.z];
    const d = Math.hypot(dx, dz);
    if (d > 260) return;
    if (d < 150 || dx * fx + dz * fz >= 0) continue;
    if ((p.x - view.x) * view.fx + (p.z - view.z) * view.fz >= -5) continue;
    if (occupied.some((u) => Math.hypot(u.x - p.x, u.z - p.z) < 14)) continue;
    const q = trail[i + 1];
    const u = makeUnit(`police:${unitNo++}`, 'chase', policeModel(hash(unitNo, 9) < 0.25), p.x, p.z, p.y, Math.atan2(q.x - p.x, q.z - p.z), now);
    u.at = trailFrom + i;
    u.v = 22;
    dispatchPending = false;
    return;
  }
}

/** From three stars on the road ahead is closed now and then: by cars across it, or by spikes with a car next to them */
function stepBlock(view: TrafficView, more: boolean): void {
  if (block) {
    const [dx, dz] = [me.x - block.x, me.z - block.z];
    const passed = dx * Math.sin(block.yaw) + dz * Math.cos(block.yaw) > 12;
    const d = Math.hypot(dx, dz);
    // Went round it, or some other way
    if (!(passed && d < 150) && d < 420 && now - block.since < 60) return;
    let join = passed && more && hasContact;
    units.forEach((u) => {
      if (u.role !== 'block') return;
      if (join) { u.role = 'chase'; u.at = -1; join = false; } else sendHome(u);
    });
    strips.delete('own');
    block = null;
    nextBlock = now + BLOCK_EVERY;
    return;
  }
  if (stars < BLOCK_STARS || now < nextBlock || !hasContact || !me.driving || me.v < 10) return;
  nextBlock = now + 2;
  if (!lanesNear(me.x, me.z, me.y, 4).length) return;
  // At least four seconds from the warning. Skip occupied sites instead of removing traffic.
  const occupied = [...units.values(), ...cars.values()];
  const site = siteAhead(me.x, me.z, me.y, me.vx / me.v, me.vz / me.v, (s) => {
    if (Math.hypot(s.x - me.x, s.z - me.z) < Math.max(150, me.v * 4)) return false;
    const [dx, dz] = [s.x - view.x, s.z - view.z];
    if (dx * view.fx + dz * view.fz >= -16 && Math.hypot(dx, dz) < view.fogFar + 16 && clearLine(s.x, s.z, view)) return false;
    return !occupied.some((u) => Math.hypot(u.x - s.x, u.z - s.z) < 20);
  });
  if (!site) return;
  const [fx, fz] = [Math.sin(site.yaw), Math.cos(site.yaw)];
  const spikes = stars > 3 && Math.random() < SPIKES_SHARE;
  const put = (x: number, z: number, y: number, yaw: number): void => { makeUnit(`police:${unitNo++}`, 'block', policeModel(hash(unitNo, 9) < 0.25), x, z, y, yaw, now); };
  if (spikes) {
    layStrip('own', site, now, false);
    // Its car waits at the roadside behind the spikes; where there is no room for it they lie there alone
    const spot = besideLane({ ...site.lane, x: site.lane.x + fx * 9, z: site.lane.z + fz * 9 }, 2.1, 5.6, 9);
    if (spot) put(spot.x, spot.z, spot.y, site.yaw);
  } else {
    const n = Math.max(1, Math.round((site.half * 2) / 4.8));
    for (let k = 0; k < n; k++) {
      const side = ((k + 0.5) / n) * 2 * site.half - site.half;
      const turn = Math.PI / 2 + (hash(unitNo, k) - 0.5) * 0.3;
      // One a little further on than the next: their ends overlap
      const on = n > 1 ? (k % 2 ? 1.3 : -1.3) : 0;
      put(site.x - fz * side + fx * on, site.z + fx * side + fz * on, site.y, wrap(site.yaw + (k % 2 ? -turn : turn)));
    }
  }
  showCityNotice(spikes ? 'Uwaga, kolczatka na drodze!' : 'Uwaga, blokada na drodze!');
  block = { x: site.x, z: site.z, yaw: site.yaw, since: now };
}

function sendHome(u: Unit): void {
  u.role = 'home';
  u.siren = false;
  u.since = now;
  const lane = lanesNear(u.x, u.z, u.y, 14).sort((a, b) => b.ux * Math.sin(u.yaw) + b.uz * Math.cos(u.yaw) - (a.ux * Math.sin(u.yaw) + a.uz * Math.cos(u.yaw)))[0];
  u.lane = lane ? { route: lane.route, tau: tauAt(routes[lane.route], lane.i, lane.f) } : null;
}

const ahead: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
function goHome(u: Unit, dt: number): void {
  if (!u.lane || held) { steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, false); return; }
  pointAt(routes[u.lane.route], u.lane.tau + 1.1, 0, ahead);
  u.lane.tau += dt * Math.min(1, u.v / Math.max(2, ahead.v) + 0.05);
  // Behind somebody it waits
  const [s, c] = [Math.sin(u.yaw), Math.cos(u.yaw)];
  let want = Math.min(13, ahead.v + 1);
  const block = (x: number, z: number, y: number): void => {
    const [dx, dz] = [x - u.x, z - u.z];
    const far = dx * s + dz * c;
    if (far > 0 && far < 9 + u.v * 0.8 && Math.abs(dx * c - dz * s) < 1.9 && Math.abs(y - u.y) < 2) want = Math.min(want, Math.max(0, (far - 7) * 0.8));
  };
  // The player still stands there after the ticket: back off a little, then pass them on the left
  const [mx, mz] = [me.x - u.x, me.z - u.z];
  const far = mx * s + mz * c;
  const around = me.v < 1 && far > -5 && far < 16 && Math.abs(mx * c - mz * s) < 3.4 && Math.abs(me.y - u.y) < 2;
  if (around && far > 0 && far < 8.5 && u.v < 0.5 && Math.abs(mx * c - mz * s) < 2.2) {
    u.x -= s * 2 * dt;
    u.z -= c * 2 * dt;
    return;
  }
  if (!around) block(me.x, me.z, me.y);
  cars.forEach((o) => block(o.x, o.z, o.y));
  // Right after boxing somebody in they would wait for each other
  if (now - u.since > 6) units.forEach((o) => { if (o !== u) block(o.x, o.z, o.y); });
  if (around) steer(u, me.x + c * 3.4 + s * 6, me.z - s * 3.4 + c * 6, Math.min(want, 5), dt, false);
  else steer(u, ahead.x, ahead.z, want, dt, false);
}

type ArrestListener = (x: number, z: number, jail: boolean) => void;
const arrestListeners = new Set<ArrestListener>();
/** Somebody was stopped, in a car or on foot. `jail`: they are taken to the police station, else they have paid and may go */
export function onArrest(fn: ArrestListener): () => void {
  arrestListeners.add(fn);
  return () => { arrestListeners.delete(fn); };
}

/** They look the car over as well. A bought stamp is good for once, and not for oil */
function checkCar(): string {
  const car = me.driving ? me.object : undefined;
  if (!car) return '';
  const faults = faultsOf(car);
  const papers = papersOf(car.id);
  if (!faults.length || papers === PAPERS.taken) return '';
  if (papers === PAPERS.stamped && !leaksOil(car.id)) {
    setPapers(car.id, car.kind, PAPERS.ok);
    return 'Jest pieczątka? To szerokiej drogi. Następnym razem już nie przejdzie';
  }
  setPapers(car.id, car.kind, PAPERS.taken);
  return `Zatrzymany dowód: ${faults.join(', ')}`;
}

/** What they would stop us for again at once */
function leaveCarAlone(): void {
  for (const kind of ['oil', 'papers']) quiet.set(kind, now + CAR_PEACE);
  quiet.set('tuning', Math.max(quiet.get('tuning') ?? 0, now + CAR_PEACE));
}

/** Stopped: first they listen. False = there is no fine to talk about */
function startTalk(): boolean {
  // Everybody who is stopped at the wheel blows into the breathalyser
  if (me.driving && isOverLimit()) fines.set('drunk', OFFENCES.drunk);
  // Nobody can tell from outside that the licence is gone: it only comes out now, with the car's papers
  if (me.driving && isLicenceTaken()) fines.set('licence', OFFENCES.licence);
  if (me.driving && me.object && papersOf(me.object.id) === PAPERS.taken) fines.set('papers', OFFENCES.papers);
  if (hasGoods()) fines.set('drugs', OFFENCES.drugs);
  const fine = Array.from(fines.values()).reduce((s, f) => s + f.amount, 0);
  if (!fine) return false;
  const price = bribePrice(fine);
  held = true;
  stopping = 0;
  talkUntil = now + TALK_TIME;
  const bribe = isEconomyOn() && getWallet().cash >= price ? { price, chance: bribeChance(stars) } : null;
  setPoliceView({ stop: 0, card: null, talk: { ...makeTalk(new Set(fines.keys())), fine, bribe } });
  return true;
}

/** No fine, no points, the car stays */
function letGo(why: string): void {
  forgetAll();
  leaveCarAlone();
  dropChase();
  endEncounter(12);
  showCityNotice(why);
}

/** The player's choice. An excuse that fails costs nothing more; a refused bribe is one more fine and always prison */
export function answerPolice(choice: 'excuse' | 'bribe' | 'fine'): void {
  const { talk } = getPoliceView();
  if (!talkUntil || !talk) return;
  if (choice === 'excuse') {
    const worked = Math.random() < CHARM_CHANCE;
    if (worked) { letGo(talkAnswer(true)); return; }
    showCityNotice(talkAnswer(false));
  } else if (choice === 'bribe') {
    if (!talk.bribe) return;
    if (Math.random() < talk.bribe.chance && payOnTheSpot(talk.bribe.price, 'Łapówka')) { letGo('Nic nie widzieliśmy. Jedź, zanim się rozmyślimy'); return; }
    fines.set('bribe', OFFENCES.bribe);
    showCityNotice('Łapówka? Ręce na maskę!');
    caught(true);
    return;
  }
  caught();
}

/** `jail`: no paying one's way out any more */
function caught(jail = false): void {
  talkUntil = 0;
  const list = Array.from(fines.values());
  const sum = list.reduce((s, f) => s + f.amount, 0);
  addPoliceTotals({ fines: sum, caught: 1 });
  const licence = addPoints(list.reduce((s, f) => s + f.points, 0));
  // Enough cash and still a licence: they pay and drive on. Everybody else goes to prison
  const paid = !jail && !isLicenceTaken() && payOnTheSpot(sum);
  const seized = paid ? 0 : payArrest(sum);
  stars = stopping = 0;
  chased = false;
  calls.clear();
  fines.clear();
  seenLook = null;
  forgetAll();
  held = true;
  leaveCarAlone();
  payingUntil = paid ? now + PAY_TIME : 0;
  if (!paid) startArrest((me.driving && me.object) || null, me.x, me.y, me.z, me.driving ? me.rotY : localHeading());
  setPoliceView({ stars: 0, seen: false, away: 0, stop: 0, pending: 0, ticket: list, papers: checkCar(), licence, paid, talk: null, seized, card: null });
}

function stepWanted(view: TrafficView, dt: number, few: boolean): void {
  absent = me.driving || me.onFoot ? 0 : absent + dt;
  if (absent > 2) { dropChase(); return; }
  const patience = patienceNow();
  const unseen = now - lastSeen;
  if (unseen > patience) {
    addPoliceTotals({ escaped: 1 });
    if (chased) earn(stars * ESCAPE_PER_STAR, 'Ucieczka przed policją');
    const last = stars > 1 && lastKnown && seenLook;
    if (last && lastKnown) {
      remember(last, lastKnown.x, lastKnown.z, Array.from(fines));
      nextStare = Math.max(nextStare, performance.now() / 1000 + FIRST_STARE);
    }
    dropChase();
    endEncounter(3);
    showCityNotice(last ? 'Zgubiłeś policję. Zapamiętali auto: zmień kolor w lakierni' : 'Zgubiłeś policję');
    return;
  }
  // Time alone gives only the first few
  if (hasContact && now > nextStar) { nextStar = now + STAR_EVERY; if (stars < STARS_BY_TIME) { stars++; lastStar = now; } }
  let n = 0;
  let closest = Infinity;
  units.forEach((u) => {
    if (u.role !== 'block' && u.role !== 'chase') return;
    const d = Math.hypot(u.x - me.x, u.z - me.z);
    if (d < STOP_NEAR && d < closest && Math.abs(u.y - me.y) < 3 && clearLine(u.x, u.z)) closest = d;
    if (u.role !== 'chase') return;
    n++;
    if (hasContact) chased = true;
    // A lost unit cannot immediately reappear further up the trail.
    if (d > 150 && (u.idle > 4 || d > 320) && (Math.hypot(u.x - view.x, u.z - view.z) > view.fogFar + 5
      || (u.x - view.x) * view.fx + (u.z - view.z) * view.fz < -5)) {
      units.delete(u.id);
      nextUnit = Math.max(nextUnit, now + UNIT_EVERY);
    }
  });
  const more = n < carsWanted(few);
  if (more && now > nextUnit && (hasContact || dispatchPending)) { nextUnit = now + UNIT_EVERY; reinforce(view); }
  stepBlock(view, more);
  const still = me.onFoot ? closest < 7 : me.v < 2 && closest < STOP_NEAR;
  stopping = still ? stopping + dt : Math.max(0, stopping - dt * 2);
  if (stopping > STOP_TIME) { if (!startTalk()) caught(); return; }
  setPoliceView({
    stars, away: Math.round((Math.max(0, unseen - 1) / (patience - 1)) * 20), stop: Math.round((stopping / STOP_TIME) * 20),
    pending: Array.from(fines.values()).reduce((s, f) => s + f.amount, 0),
  });
}

// ---------------------------------------------------------------------------
// Every frame
// ---------------------------------------------------------------------------

function manPosts(view: TrafficView): void {
  const reach = Math.max(220, view.fogFar + 60);
  const wanted = mannedNear(view.x, view.z, reach, now);
  units.forEach((u) => {
    if (u.role === 'patrol' && u.dist > reach && !wanted.some((p) => u.id === `police:p${p.n}`)) units.delete(u.id);
  });
  for (const p of wanted) {
    const id = `police:p${p.n}`;
    if (units.has(id) || hopeless.has(p.n) || (quiet.get(id) ?? 0) > now) continue;
    const model = policeModel(hash(p.n, 3) < 0.35);
    const spot = besideLane(p, 2.1, 5.6, 9);
    if (spot === undefined) continue;
    if (!spot) { hopeless.add(p.n); continue; }
    if (Math.hypot(spot.x - me.x, spot.z - me.z) < 150) continue;
    const [dx, dz] = [spot.x - view.x, spot.z - view.z];
    if (dx * view.fx + dz * view.fz >= -5 && Math.hypot(dx, dz) < view.fogFar + 5 && clearLine(spot.x, spot.z, view)) continue;
    makeUnit(id, 'patrol', model, spot.x, spot.z, spot.y, p.yaw, now);
  }
}

function settle(u: Unit, dt: number): void {
  const near = u.dist < 160;
  if (!near) return;
  const h = u.length * 0.3;
  const [s, c] = [Math.sin(u.yaw) * h, Math.cos(u.yaw) * h];
  // Ground still on its way is as high as one asks from: asking from above, the car would climb into the sky
  const from = u.y + (isCityOpen(u.x, u.z) ? 0.4 : 0);
  const [front, rear] = [cityHeightAt(u.x + s, u.z + c, from), cityHeightAt(u.x - s, u.z - c, from)];
  const k = Math.min(1, dt * 12);
  u.y += ((front + rear) / 2 - u.y) * k;
  u.pitch += (-Math.atan2(front - rear, 2 * h) - u.pitch) * k;
}

export interface PolicePlayer { own: OwnCar; object: SceneObject | undefined; car: string; length: number; width: number; few: boolean }

export function stepPolice(view: TrafficView, player: PolicePlayer): void {
  const before = now;
  now = trafficClock();
  if (now < before || now - before > 3) { clearPolice(); return; }
  const dt = Math.min(0.1, now - before);
  const { own } = player;
  const pose = localPlayerPose;
  me.driving = own.active;
  me.onFoot = !own.active && own.id === null && pose.valid && pose.mode === 'walk';
  me.x = own.active ? own.x : pose.x;
  me.z = own.active ? own.z : pose.z;
  me.y = Number.isFinite(playerLevel.y) ? playerLevel.y : HALL_ELEVATION;
  me.vx = own.active ? own.vx : 0;
  me.vz = own.active ? own.vz : 0;
  me.v = Math.hypot(me.vx, me.vz);
  me.rotY = own.rotY;
  me.car = player.car;
  me.object = player.object;
  me.length = own.active ? player.length : 0.7;
  me.width = own.active ? player.width : 0.7;

  const moved = Math.hypot(me.x - last.x, me.z - last.z);
  // Travelled there
  if (moved > 60) { dropChase(); trail = []; trailFrom = 0; seenAt = -1; }
  else if (me.driving && moved > 0 && moved < 15) {
    passRadars(last.x, last.z);
    if (!racing && me.v > 2 && crossedRed(last.x, last.z)) {
      examFault('red');
      const w = witness();
      if (w) offence('red', w);
    }
  }
  last.x = me.x;
  last.z = me.z;
  leaveTrail();
  stepStrips(now);
  if (me.driving && strips.size) {
    const wheels = wheelsOnSpikes(me);
    if (wheels.length) { punctureTires(wheels); showCityNotice('Kolczatka!'); }
  }

  if (now >= nextPosts || nextPosts - now > 1) { nextPosts = now + 0.5; manPosts(view); }
  if (now >= nextLook || nextLook - now > 1) {
    const since = Math.min(0.5, now - nextLook + LOOK);
    nextLook = now + LOOK;
    if (!racing && !held) watch(since);
    else { stare = null; setPoliceView({ limit: 0, speeding: false, stare: 0 }); }
  }
  if (talkUntil && (now > talkUntil || (!me.driving && !me.onFoot))) caught();
  if (held && !talkUntil && ((payingUntil ? now > payingUntil : isArrestOver()) || (!me.driving && !me.onFoot))) {
    const jail = !payingUntil;
    held = false;
    payingUntil = 0;
    endArrest();
    endEncounter(12);
    ticketUntil = now + TICKET_TIME;
    if (me.driving || me.onFoot) arrestListeners.forEach((fn) => fn(me.x, me.z, jail));
    units.forEach((u) => { if (u.role === 'chase' || u.role === 'block') sendHome(u); });
    block = null;
    strips.delete('own');
  }
  if (ticketUntil && now > ticketUntil) { ticketUntil = 0; setPoliceView({ ticket: null }); }
  if (cardUntil && now > cardUntil) { cardUntil = 0; setPoliceView({ card: null }); }
  stepCalls();
  if (stars && !talkUntil) stepWanted(view, dt, player.few);
  if (stepHeli(me, stars === 5 && (heli.on || told), stars > 0 && told, now, dt)) showCityNotice('Helikopter! Schowaj się pod mostem albo w garażu');

  let order = 0;
  Array.from(units.values()).sort((a, b) => a.dist - b.dist).forEach((u) => {
    u.dist = Math.hypot(u.x - me.x, u.z - me.z);
    if (u.role === 'chase') chase(u, order++, dt);
    else if (u.role === 'guest') stepGuest(u.id, dt, now);
    else if (u.role === 'home') {
      goHome(u, dt);
      // Far away, or unable to get past the player or a queue: gone as soon as nobody looks
      const hidden = u.dist > view.fogFar || ((u.dist > 60 || (u.v < 0.5 && now - u.since > 10)) && (u.x - view.x) * view.fx + (u.z - view.z) * view.fz < 0);
      if (hidden && now - u.since > 6) units.delete(u.id);
    } else if (u.px || u.pz) steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, true);
    settle(u, dt);
  });
  // Not into each other
  units.forEach((a) => units.forEach((b) => {
    if (a.id >= b.id || a.role !== 'chase' || b.role !== 'chase') return;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const d = Math.hypot(dx, dz) || 1;
    if (d > 3.6) return;
    const k = ((3.6 - d) / d) * Math.min(0.5, dt * 3);
    a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k;
  }));
  if (import.meta.env.DEV) (window as unknown as { __police?: unknown }).__police = {
    heli, units, trail, me, posts: () => mannedNear(me.x, me.z, 3000, now),
    want: (n: number) => {
      if (!n) { dropChase(); return; }
      startChase(n);
      hasContact = told = false;
      dispatchPending = true;
      nextStar = now + 40;
      nextUnit = nextBlock = now;
      fines.set('red', OFFENCES.red);
    },
    stareNow: () => { nextStare = 0; },
  };
}
