import { showCityNotice } from '../city/cityNotice';
import { playerLevel } from '../city/level';
import { starPrize, TRAM_STAR } from '../economy/rewards';
import { earn, isEconomyOn } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, hasStreets, readGuidance, setGpsGoal, type GpsGoal } from '../gps/navigation';
import { speedFine } from '../police/fines';
import { setPoliceRacing } from '../police/police';
import { getPoliceView, setPoliceView } from '../police/policeStore';
import { RADARS } from '../police/radars';
import { lightAt, RED, type StopLine } from '../traffic/signalPlan';
import { signals } from '../traffic/signals';
import { progressAt, type Progress } from '../traffic/transitRoute';
import { transitServices } from '../traffic/transitSim';
import { trafficClock } from '../traffic/trafficSim';
import { isTrafficOn } from '../traffic/trafficSettings';
import { detectMobileDevice } from '../utils/mobileControls';
import { courseTo, finishesOf, spotsOf, unfair, type Course, type Spot } from './course';
import { getTramView, saveTramRecord, setTramView, tramRecord } from './tramStore';

/**
 * A race against a tram, from the stop it stands at to one further on. The tram knows nothing of it: it keeps to its
 * timetable, so the moment it gets there is known from the start. All of it stays on this device.
 */

/** This near the front of the tram one is asked (m), and this far away one has left */
const AT_STOP = 38;
const LEFT = 65;
/** Rolling (m/s) */
const SLOW = 2.5;
/** Close enough to the finish (m) */
const THERE = 24;
/** Further in one frame is not driving (m) */
const JUMP = 60;
const LOOK = 0.25;
const RESULT_TIME = 14;
/** Seconds for a red light, about what waiting for green takes, and for a photo, by km/h over the limit */
const RED_PENALTY = 25;
const PHOTO: ReadonlyArray<readonly [over: number, seconds: number]> = [[30, 10], [50, 15], [Infinity, 20]];
/** What is still a race, by how long the rules let it take next to the tram */
const FAIR = [0.7, 1.3];
/** Share of the tram's time to be there sooner than by the rules, for the second and third star */
const STAR = [0.12, 0.25];
const RADAR_AHEAD = 260;

const LOST = [
  'Ja mam rozkład, a nie konie mechaniczne. Wystarczyło.',
  'Czterdzieści na godzinę i dzwonek. Więcej nie trzeba.',
  'Zdążyłem jeszcze zamknąć komuś drzwi przed nosem.',
  'Następnym razem zapraszam do środka. Bilet tańszy niż paliwo.',
  'Na torach nie ma korków. Są tylko samochody, które dzwonek przegania.',
  'Proszę się odsunąć od drzwi. I od podium.',
];
const LOST_BY_RULES = [
  'Pierwszy na mecie był samochód. W protokole pierwszy jest tramwaj.',
  'Zdjęcie powiesimy w zajezdni. Wyszło bardzo dynamicznie.',
  'Czerwone znaczy stój. U nas uczą tego pierwszego dnia.',
];
const WON = [
  'Opóźnienie wpiszę w rubrykę „samochód osobowy”.',
  'Gratuluję. A teraz proszę znaleźć miejsce do parkowania.',
  'Ja za to wiozę sto osiemdziesiąt osób.',
];
const pick = (list: readonly string[]): string => list[Math.floor(Math.random() * list.length)];

export interface TramCar { driving: boolean; x: number; z: number; speed: number; rotY: number }

/** One tram that leaves a stop at a known moment */
interface Match { course: Course; /** Clock at its departure */ at: number; /** Seconds given to us */ ahead: number }

let offer: Match | null = null;
let taken = false;
let run: (Match & { penalty: number; mine: number }) | null = null;
let goalBefore: GpsGoal | null = null;
let resultUntil = 0;
let now = 0;
let nextLook = 0;
let blocked = false;
const last = { x: 0, z: 0, driving: false };
const quiet = new Map<string, number>();
const probe: Progress = { s: 0, v: 0, i: -1 };
const mod = (a: number, b: number): number => ((a % b) + b) % b;
let phone: boolean | null = null;

/** The fairest finish from each stop, worked out when one first stands there */
const courses = new Map<Spot, Course | null>();
function courseFrom(spot: Spot): Course | null {
  const data = signals();
  if (!data || !hasStreets()) return null;
  let best = courses.get(spot);
  if (best === undefined) {
    best = null;
    for (const to of finishesOf(spot)) {
      const c = courseTo(spot, to, data);
      if (c && c.lawful > c.tram * FAIR[0] && c.lawful < c.tram * FAIR[1] && (!best || unfair(c) < unfair(best))) best = c;
    }
    courses.set(spot, best);
  }
  return best;
}

/** The next tram of a line to leave a stop */
function departure(spot: Spot): number {
  const { line, count } = spot.service;
  const whole = line.rounds * line.headway;
  phone ??= detectMobileDevice();
  let soonest = Infinity;
  // Phones draw every other tram only (stepTransit)
  for (let id = 0; id < count; id += phone ? 2 : 1) soonest = Math.min(soonest, mod(line.phase + id * line.headway + spot.leaves - now, whole));
  return now + soonest;
}

function nextTram(x: number, z: number): Match | null {
  let best: Match | null = null;
  let worked = false;
  for (const service of transitServices()) {
    if (service.line.kind !== 'tram') continue;
    for (const spot of spotsOf(service)) {
      if (Math.abs(spot.x - x) > AT_STOP || Math.abs(spot.z - z) > AT_STOP || Math.hypot(spot.x - x, spot.z - z) > AT_STOP) continue;
      // One new course at a time, and no offer until all of them are known: together they stop the picture for a moment
      if (!courses.has(spot)) {
        if (worked) return null;
        worked = true;
      }
      const course = courseFrom(spot);
      if (!course) continue;
      const at = departure(spot);
      if (!best || at < best.at) best = { course, at, ahead: Math.max(0, Math.ceil((course.lawful - course.tram) / 5) * 5) };
    }
  }
  return best;
}

/** Nearest stop with a fair race from it, for the phone. Working out a course takes a moment, so only a few are tried */
export function tramStartNear(x: number, z: number): { x: number; z: number; name: string } | null {
  const far = (p: Spot): number => Math.hypot(p.x - x, p.z - z);
  return transitServices().filter((s) => s.line.kind === 'tram').flatMap(spotsOf).sort((a, b) => far(a) - far(b)).slice(0, 12).find((p) => courseFrom(p)) ?? null;
}

function showOffer(m: Match): void {
  const { course } = m;
  const record = tramRecord(course.id);
  setTramView({
    offer: {
      from: course.from.name, to: course.name, road: course.road, leaves: Math.max(0, Math.ceil(m.at - now)), ahead: m.ahead,
      best: record?.margin ?? null, stars: record?.stars ?? 0,
    },
  });
}

/** Are we going to the finish by the GPS, or has somebody moved the pin? */
const isOurs = (c: Course): boolean => { const g = getGpsGoal(); return g !== null && g.x === c.x && g.z === c.z; };

function dropGoal(c: Course): void {
  if (isOurs(c)) { if (goalBefore) setGpsGoal(goalBefore); else clearGpsGoal(); }
  goalBefore = null;
}

/** Take the offer, or let the race go */
export function pressTram(): void {
  const mine = run ?? (taken ? offer : null);
  if (mine) { give('Wyścig z tramwajem odwołany'); return; }
  if (!offer || blocked) return;
  taken = true;
  goalBefore = getGpsGoal();
  const { course } = offer;
  setGpsGoal({ x: course.x, z: course.z, name: `Meta: ${course.name}`, radius: THERE });
  resultUntil = 0;
  setTramView({ waiting: true, result: null });
}

/** Of the race taken or under way */
export function finishPoint(): { x: number; z: number; radius: number } | null {
  const mine = run ?? (taken ? offer : null);
  return mine && { x: mine.course.x, z: mine.course.z, radius: THERE };
}

function give(why: string): void {
  const mine = run ?? (taken ? offer : null);
  if (mine) { dropGoal(mine.course); if (why) showCityNotice(why); }
  // Somebody else's race has begun: the police stays out of that one too
  if (run && !blocked) setPoliceRacing(false);
  run = offer = null;
  taken = false;
  setTramView({ offer: null, waiting: false, run: null });
}

/** A race of the room has the same HUD, police and GPS */
export function setTramBlocked(on: boolean): void {
  if (blocked === on) return;
  blocked = on;
  if (on) give('Wyścig z tramwajem przerwany');
}

function finish(arrived: boolean): void {
  const { course, at, ahead, penalty } = run!;
  const margin = Math.round((course.tram - (now - at) - penalty + ahead) * 10) / 10;
  const won = arrived && margin > 0;
  const spare = Math.max(0, course.tram - course.lawful);
  const stars = won ? 1 + STAR.filter((s) => margin >= spare + s * course.tram).length : 0;
  const record = tramRecord(course.id);
  const prize = isEconomyOn() ? starPrize(TRAM_STAR, record?.stars ?? 0, stars) : 0;
  if (won) saveTramRecord(course.id, margin, stars);
  dropGoal(course);
  setPoliceRacing(false);
  run = null;
  resultUntil = now + RESULT_TIME;
  setTramView({
    run: null,
    result: {
      to: course.name, won, margin: arrived ? margin : null, penalty, stars, before: record?.margin ?? null, prize,
      quote: pick(won ? WON : arrived && penalty > 0 && margin + penalty > 0 ? LOST_BY_RULES : LOST),
    },
  });
  earn(prize, `Wyścig z tramwajem: ${course.name}`);
}

function punish(seconds: number, why: string): void {
  run!.penalty += seconds;
  showCityNotice(`${why}: +${seconds} s`);
}

/** Did the middle of the car cross a line since the last frame? 1 = the way it points, -1 = against it */
function crossed(l: { x: number; z: number; yaw: number }, half: number, me: TramCar, x0: number, z0: number): number {
  const [ux, uz] = [Math.sin(l.yaw), Math.cos(l.yaw)];
  const a = (x0 - l.x) * ux + (z0 - l.z) * uz;
  const b = (me.x - l.x) * ux + (me.z - l.z) * uz;
  if ((a < 0) === (b < 0) || Math.abs((me.x - l.x) * uz - (me.z - l.z) * ux) > half) return 0;
  return b > a ? 1 : -1;
}

let lines: StopLine[] = [];
let linesAt = { x: Infinity, z: 0 };
function passLights(me: TramCar, x0: number, z0: number): void {
  const data = signals();
  if (!data || me.speed < 2) return;
  if (Math.hypot(me.x - linesAt.x, me.z - linesAt.z) > 40) {
    linesAt = { x: me.x, z: me.z };
    lines = data.lines.filter((l) => Math.hypot(l.x - me.x, l.z - me.z) < 90);
  }
  for (const l of lines) {
    if (Math.abs(playerLevel.y - l.y) > 3 || crossed(l, l.half, me, x0, z0) !== 1) continue;
    const key = `light${l.junction}`;
    if (lightAt(data.junctions[l.junction], l.group, now) !== RED || (quiet.get(key) ?? 0) > now) continue;
    quiet.set(key, now + 10);
    punish(RED_PENALTY, 'Czerwone światło');
    return;
  }
}

function passRadars(me: TramCar, x0: number, z0: number): void {
  for (const r of RADARS) {
    if (Math.abs(r.x - me.x) > 40 || Math.abs(r.z - me.z) > 40 || Math.abs(playerLevel.y - r.y) > 5 || !crossed(r, 14, me, x0, z0)) continue;
    const over = Math.round(me.speed * 3.6) - r.limit;
    const key = `radar${r.id}`;
    // What it lets pass costs nothing here either
    if (!speedFine(over) || (quiet.get(key) ?? 0) > now) continue;
    quiet.set(key, now + 8);
    punish(PHOTO.find(([to]) => over <= to)![1], `Fotoradar, ${over} km/h za dużo`);
    setPoliceView({ flash: getPoliceView().flash + 1 });
  }
}

function radarAhead(me: TramCar): number {
  const [fx, fz] = [Math.sin(me.rotY), Math.cos(me.rotY)];
  let [near, limit] = [RADAR_AHEAD, 0];
  for (const r of RADARS) {
    const [dx, dz] = [r.x - me.x, r.z - me.z];
    const d = Math.hypot(dx, dz);
    if (d < near && dx * fx + dz * fz > d * 0.8 && Math.abs(Math.sin(r.yaw) * fx + Math.cos(r.yaw) * fz) > 0.7) { near = d; limit = r.limit; }
  }
  return limit;
}

function showRun(me: TramCar): void {
  const r = run!;
  const { course } = r;
  const direct = Math.hypot(course.x - me.x, course.z - me.z);
  const way = isOurs(course) ? readGuidance(me, false) : null;
  r.mine = way && way.path.length ? way.distance : direct;
  const { times, track } = course.from.service;
  probe.i = -1;
  progressAt(times, mod(course.from.leaves + now - r.at, times.total), probe);
  const left = Math.max(0, course.rails - mod(probe.s - course.from.s, track.length));
  const timeLeft = (r.at + course.tram - now) / course.tram;
  const mineLeft = r.mine / course.road;
  setTramView({
    run: {
      to: course.name, mine: Math.round(r.mine / 10) * 10, tram: Math.round(left / 10) * 10,
      mineDone: Math.round(Math.max(0, Math.min(1, 1 - mineLeft)) * 100), tramDone: Math.round((1 - left / course.rails) * 100),
      leading: mineLeft + (r.penalty - r.ahead) / course.tram < timeLeft,
      penalty: r.penalty, ahead: r.ahead, radar: radarAhead(me),
    },
  });
}

/** Every frame */
export function stepTram(me: TramCar): void {
  const before = now;
  now = trafficClock();
  const [x0, z0, drove] = [last.x, last.z, last.driving];
  last.x = me.x;
  last.z = me.z;
  last.driving = me.driving;
  if (resultUntil && now > resultUntil) { resultUntil = 0; setTramView({ result: null }); }
  // The tab slept, or the room has another clock
  const slept = now < before - 0.5 || now - before > 3;
  const moved = Math.hypot(me.x - x0, me.z - z0);
  if (!me.driving || !drove || moved > JUMP || slept || !isTrafficOn()) {
    if (run || taken) give('Wyścig z tramwajem przerwany');
    else if (offer) give('');
    return;
  }

  if (run) {
    if (moved > 0) { passLights(me, x0, z0); passRadars(me, x0, z0); }
    const { course, at, ahead } = run;
    if (Math.hypot(course.x - me.x, course.z - me.z) < THERE) { finish(true); return; }
    if (now >= at + course.tram + ahead) { finish(false); return; }
    if (now >= nextLook) { nextLook = now + LOOK; showRun(me); }
    return;
  }
  if (taken && offer && now >= offer.at) {
    run = { ...offer, penalty: 0, mine: offer.course.road };
    offer = null;
    taken = false;
    quiet.clear();
    // Seconds instead of money: no tickets and no chase until the finish
    setPoliceRacing(true);
    showCityNotice('Tramwaj ruszył!');
    showRun(me);
    setTramView({ offer: null, waiting: false });
    return;
  }
  if (now < nextLook && nextLook - now < 1) return;
  nextLook = now + LOOK;
  if (taken && offer) {
    const { from } = offer.course;
    if (getPoliceView().stars > 0) give('Najpierw policja, potem tramwaj');
    else if (Math.hypot(from.x - me.x, from.z - me.z) > LEFT) give('Wyścig odwołany: przystanek został z tyłu');
    else showOffer(offer);
    return;
  }
  // Not a way out of a chase, and not over the result: the finish is a stop as well
  offer = !blocked && !resultUntil && me.speed < SLOW && getPoliceView().stars === 0 ? nextTram(me.x, me.z) : null;
  if (offer) showOffer(offer);
  else setTramView({ offer: null });
}

/** Left the car's world: the planner, another map */
export function stopTram(): void {
  last.driving = false;
  resultUntil = 0;
  give('');
  setTramView({ result: null });
}

if (import.meta.env.DEV) {
  (window as unknown as { __tram?: unknown }).__tram = { view: getTramView, race: () => run, offer: () => offer, spots: () => transitServices().filter((s) => s.line.kind === 'tram').flatMap(spotsOf), courseFrom, clock: trafficClock };
}
