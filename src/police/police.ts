import { isInWorld, isOnSite } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { cityHeightAt, hitsCityWall, isCityBuilding } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { HALL_ELEVATION } from '../utils/geometry';
import { localHeading, localPlayerPose } from '../utils/playerPresence';
import { punctureTires } from '../utils/tirePuncture';
import { pointAt, routes, type RoutePoint } from '../traffic/routes';
import { lightAt, RED, type StopLine } from '../traffic/signalPlan';
import { signals } from '../traffic/signals';
import { cars, takeTrafficCar, trafficClock, type OwnCar, type TrafficView } from '../traffic/trafficSim';
import type { SceneObject } from '../types';
import { leaksOil, PAPERS, papersOf, setPapers } from '../utils/carDamage';
import { faultsOf } from '../qte/faults';
import { endArrest, isArrestOver, startArrest } from './arrest';
import { OFFENCES, speedFine, TOLERANCE, type OffenceKind } from './fines';
import { lanesNear, tauAt, type Lane } from './lanes';
import { stepGuest, stepStrips, tellRecord } from './policeNet';
import { ESCAPE_PER_STAR } from '../economy/rewards';
import { earn, payArrest, payFine } from '../economy/wallet';
import { addPoliceTotals, getPoliceView, resetPoliceView, setPoliceView, type Fine } from './policeStore';
import { besideLane, hash, mannedNear } from './posts';
import { layStrip, siteAhead, strips, wheelsOnSpikes } from './roadblock';
import { MAX_KMH } from '../utils/speedRecords';
import { radarRecords, RADARS } from './radars';
import { isPoliceModel, makeUnit, policeModel, units, type Unit } from './units';

/**
 * The police. Whoever breaks the rules in sight of a police car is wanted: one to five stars, each with one more car
 * behind them. A chase follows the player's own trail, which is always a way a car can go, and drives straight at
 * them only close by. Out of sight for long enough they are lost; next to a police car and at a standstill the
 * player is stopped, and pays.
 *
 * Everybody runs only the chase after themselves; the others get the cars (policeNet.ts).
 */

const LOOK = 0.12;
const PATROL_SIGHT = 110;
const TRAFFIC_SIGHT = 80;
const CHASE_SIGHT = 130;
/** Metres between two points of the trail, and how many are kept */
const STEP = 3;
const TRAIL = 500;
const STOP_NEAR = 11;
const STOP_TIME = 2.5;
/** The ticket stays on the screen for a while after the arrest */
const TICKET_TIME = 5;
/** From here a patrol makes out that a car has no papers (m) */
const PAPERS_SIGHT = 40;
/** After being stopped there is time to have the car seen to (s) */
const CAR_PEACE = 120;
/** Between two roadblocks (s) */
const BLOCK_EVERY = 30;
/** The gun and the cameras measure from here on (km/h) */
const SLOWEST = 30;

interface TrailPoint { x: number; z: number; y: number }
let trail: TrailPoint[] = [];
/** Number of the first point still kept: numbers of points never change */
let trailFrom = 0;
/** Last point where the police saw us */
let seenAt = -1;

let stars = 0;
/** Somebody really was after us: only then is getting away worth anything */
let chased = false;
let lastSeen = 0;
let nextStar = 0;
let nextUnit = 0;
let unitNo = 0;
let nextBlock = 0;
/** The roadblock ahead: where, which way, and whether it is still to be passed */
let block: { x: number; z: number; yaw: number; since: number } | null = null;
let stopping = 0;
let held = false;
let immuneUntil = 0;
let ticketUntil = 0;
/** Neither driving nor on foot since (s): getting out takes a moment */
let absent = 0;
let cardUntil = 0;
const fines = new Map<OffenceKind, Fine>();
/** Nothing twice for the same thing right away */
const quiet = new Map<string, number>();

let now = 0;
let nextLook = 0;
let nextPosts = 0;
let racing = false;
let wrongFor = 0;
let limit = 0;
let lanes: Lane[] = [];
let lines: StopLine[] = [];
let linesAt = { x: Infinity, z: Infinity };
const last = { x: NaN, z: NaN };
/** Posts without room for a car: not looked at again */
const hopeless = new Set<number>();

/** Player as the police sees them */
const me = { x: 0, z: 0, y: 0, vx: 0, vz: 0, v: 0, rotY: 0, length: 4.4, driving: false, onFoot: false, car: '', object: undefined as SceneObject | undefined };

/** Being written a ticket: the car stays where it is */
export const policeHolds = (): boolean => held;
/** In a race nobody minds how one drives */
export function setPoliceRacing(on: boolean): void { racing = on; if (on) dropChase(); }

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function dropChase(): void {
  units.forEach((u) => { if (u.role === 'chase' || u.role === 'block') sendHome(u); });
  block = null;
  strips.delete('own');
  chased = false;
  stars = 0;
  stopping = 0;
  fines.clear();
  setPoliceView({ stars: 0, seen: false, away: 0, stop: 0, pending: 0 });
}

export function clearPolice(): void {
  units.clear();
  strips.clear();
  block = null;
  stars = stopping = absent = 0;
  chased = false;
  // The clock jumps on entering a room: no time from before may stay
  if (held) endArrest();
  held = false;
  ticketUntil = cardUntil = immuneUntil = lastSeen = nextStar = nextUnit = nextBlock = nextLook = nextPosts = 0;
  fines.clear();
  quiet.clear();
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

function clearLine(x: number, z: number): boolean {
  const d = Math.hypot(me.x - x, me.z - z);
  const n = Math.ceil(d / 4);
  for (let i = 1; i < n; i++) if (isCityBuilding(x + ((me.x - x) * i) / n, z + ((me.z - z) * i) / n)) return false;
  return true;
}
const sees = (x: number, z: number, y: number, reach: number): boolean =>
  Math.hypot(me.x - x, me.z - z) < reach && Math.abs(me.y - y) < 7 && clearLine(x, z);

type Witness = ({ unit: Unit } | { key: number }) & { d?: number };
/** The closest police car that sees us, chasing or not */
function witness(): Witness | null {
  let best = Infinity;
  let found: Witness | null = null;
  units.forEach((u) => {
    if (u.role === 'home' || u.role === 'guest') return;
    const d = Math.hypot(me.x - u.x, me.z - u.z);
    if (d < best && sees(u.x, u.z, u.y, u.role === 'chase' ? CHASE_SIGHT : PATROL_SIGHT)) { best = d; found = { unit: u, d }; }
  });
  cars.forEach((c) => {
    if (!isPoliceModel(c.model) || c.hit || c.leaving) return;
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

function offend(kind: OffenceKind, w: Witness, fine: Fine, worth: number): void {
  if (racing || now < immuneUntil || (quiet.get(kind) ?? 0) > now) return;
  quiet.set(kind, now + (kind === 'ram' ? 5 : 25));
  const old = fines.get(kind);
  // Once per kind, the worst of it; ramming adds up
  if (kind === 'ram' && old) fines.set(kind, { text: fine.text, amount: old.amount + fine.amount });
  else if (!old || old.amount < fine.amount) fines.set(kind, fine);
  if (!stars) {
    stars = worth;
    lastSeen = now;
    nextStar = now + 40;
    nextUnit = now + 6;
    nextBlock = now + 12;
    stopping = 0;
  } else stars = Math.min(5, stars + (kind === 'ram' || !old ? 1 : 0));
  pursue(w);
}
const offence = (kind: Exclude<OffenceKind, 'speed'>, w: Witness): void => offend(kind, w, OFFENCES[kind], OFFENCES[kind].stars);

const ALARM = 0.4;
/** A car of the traffic was stolen. Seen by the police they come at once; else its alarm may still call them */
export function reportTheft(): void {
  const w = witness();
  if (w) { offence('theft', w); return; }
  if (stars || racing || now < immuneUntil || Math.random() > ALARM) return;
  fines.set('theft', OFFENCES.theft);
  stars = OFFENCES.theft.stars;
  // Until somebody gets here they know where we are
  lastSeen = now + 10;
  nextStar = now + 40;
  nextUnit = now + 3;
  nextBlock = now + 12;
  stopping = 0;
  showCityNotice('Alarm! Policja już jedzie');
}

/** The player ran into something. `closing`: how fast; (dx, dz) points from them to it */
export function reportPlayerHit(id: string, closing: number, dx: number, dz: number): void {
  const own = me.vx * dx + me.vz * dz;
  const u = units.get(id);
  if (u) {
    const push = Math.min(12, closing * 0.6);
    u.px += dx * push;
    u.pz += dz * push;
    u.v *= 0.5;
    // Being rammed by them is not our fault
    if (own > 4 && own > u.vx * -dx + u.vz * -dz && u.role !== 'guest') offence('ram', { unit: u });
    return;
  }
  if (closing < 3 || own < 2 || !me.driving || racing) return;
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
    if (radarRecords.add(r.id, { name: 'Ty', kmh, car: me.car, me: true })) tellRecord(r.id, kmh, me.car);
    const fine = racing ? 0 : speedFine(kmh - r.limit);
    if (fine) { addPoliceTotals({ fines: fine }); payFine(fine, 'Mandat z fotoradaru'); }
    cardUntil = now + 7;
    setPoliceView({ card: { radar: r.id, kmh, limit: r.limit, fine, before }, flash: getPoliceView().flash + (fine ? 1 : 0) });
  }
}

/** A few times a second: the limit here, and what the police sees of it */
function watch(dt: number): void {
  lanes = me.driving && !isOnSite(me.x, me.z) ? lanesNear(me.x, me.z, me.y, 10) : [];
  const [fx, fz] = [Math.sin(me.rotY), Math.cos(me.rotY)];
  const ours = lanes.find((l) => l.ux * fx + l.uz * fz > 0.5) ?? lanes[0];
  limit = ours?.limit ?? 0;
  const kmh = me.v * 3.6;
  setPoliceView({ limit: racing ? 0 : limit, speeding: limit > 0 && kmh > limit + TOLERANCE });

  // In the middle of a lane, against it, and no lane of our own anywhere near
  const [vx, vz] = [me.vx / Math.max(me.v, 0.1), me.vz / Math.max(me.v, 0.1)];
  const against = me.v > 6 && lanes.length > 0 && lanes[0].d < 1.5 && lanes[0].ux * vx + lanes[0].uz * vz < -0.85
    && !lanes.some((l) => l.d < 2.5 && l.ux * vx + l.uz * vz > 0.5);
  wrongFor = against ? wrongFor + dt : 0;

  const w = witness();
  if (stars) {
    if (w) { lastSeen = now; seenAt = trailFrom + trail.length - 1; if (!('unit' in w)) pursue(w); }
    setPoliceView({ seen: w !== null });
  }
  if (!w || !me.driving) return;
  const over = kmh - limit;
  if (limit && speedFine(over)) offend('speed', w, { text: `Prędkość ${Math.round(kmh)} km/h przy ${limit} km/h`, amount: speedFine(over) }, over > 50 ? 2 : 1);
  if (wrongFor > 3.5) offence('wrongWay', w);
  if (!me.object) return;
  if (leaksOil(me.object.id)) offence('oil', w);
  if (papersOf(me.object.id) === PAPERS.taken && (w.d ?? Infinity) < PAPERS_SIGHT) offence('papers', w);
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
  trail.forEach((p, i) => { const d = Math.hypot(p.x - u.x, p.z - u.z); if (d <= best) { best = d; at = trailFrom + i; } });
  return at;
}

/** Turns towards a point and drives; true = something is in the way */
function steer(u: Unit, tx: number, tz: number, want: number, dt: number, walls: boolean): boolean {
  const turn = wrap(Math.atan2(tx - u.x, tz - u.z) - u.yaw);
  const speed = Math.min(want, Math.abs(turn) > 0.35 ? Math.max(6, 11 / Math.abs(turn)) : want);
  u.braking = speed < u.v - 0.5 || (u.v < 0.3 && speed < 0.3);
  u.v = speed > u.v ? Math.min(speed, u.v + 8.5 * dt) : Math.max(speed, u.v - 13 * dt);
  const rate = Math.min(2.4, u.v * 0.4, 15 / Math.max(u.v, 1));
  u.yaw = wrap(u.yaw + Math.max(-rate * dt, Math.min(rate * dt, turn)));
  u.vx = Math.sin(u.yaw) * u.v + u.px;
  u.vz = Math.cos(u.yaw) * u.v + u.pz;
  const fade = Math.exp(-3.5 * dt);
  u.px *= fade;
  u.pz *= fade;
  const [x, z] = [u.x + u.vx * dt, u.z + u.vz * dt];
  if (!isInWorld(x, z) || isOnSite(x, z) || (walls && u.v > 0.5 && hitsCityWall(x, z, u.yaw, u.width, u.length))) {
    u.v *= 0.3;
    u.vx = u.vz = u.px = u.pz = 0;
    return true;
  }
  u.x = x;
  u.z = z;
  return false;
}

/** How fast the trail can be driven from a point on */
function trailSpeed(i: number, v: number): number {
  const ahead = Math.min(trail.length - 1, i + 2 + Math.ceil((v * 0.9) / STEP));
  if (ahead - i < 3) return Infinity;
  const mid = trail[(i + ahead) >> 1];
  const turn = Math.abs(wrap(Math.atan2(trail[ahead].x - mid.x, trail[ahead].z - mid.z) - Math.atan2(mid.x - trail[i].x, mid.z - trail[i].z)));
  return Math.sqrt((13 * (ahead - i) * STEP) / 2 / Math.max(turn, 0.02));
}

function chase(u: Unit, order: number, dt: number): void {
  const d = Math.hypot(me.x - u.x, me.z - u.z);
  const top = 46 + stars * 5;
  // The player is still on their way to it: it does not pull out right in front of them, it lets them pass
  if (me.v > 6 && ((u.x - me.x) * me.vx + (u.z - me.z) * me.vz) / (d * me.v) > 0.3) {
    steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, false);
    u.at = -1;
    u.idle = 0;
    return;
  }
  const straight = d < 40 && now > u.onTrail && Math.abs(me.y - u.y) < 3 && clearLine(u.x, u.z);
  if (straight) {
    // Behind the player, the next one behind it; from three stars on they come right up to the bumper
    const gap = d - (u.length + me.length) / 2 - (stars > 2 && me.v > 5 ? 0.5 : 3) - order * 5;
    const side = me.v > 5 && order ? (order % 2 ? 1.6 : -1.6) : 0;
    const [c, s] = [Math.cos(u.yaw), Math.sin(u.yaw)];
    const along = Math.max(0, me.vx * s + me.vz * c);
    const want = held ? 0 : Math.max(0, Math.min(top, along + gap * 0.9));
    if (steer(u, me.x + c * side, me.z - s * side, want, dt, d > 8)) u.onTrail = now + 3;
    u.at = -1;
    u.idle = 0;
    return;
  }
  if (!trail.length) { steer(u, u.x + Math.sin(u.yaw), u.z + Math.cos(u.yaw), 0, dt, false); return; }
  if (u.at < trailFrom) u.at = nearestOnTrail(u);
  const end = Math.max(trailFrom, Math.min(trailFrom + trail.length - 1, now - lastSeen < 1 ? Infinity : seenAt + 6));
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
  const want = Math.min(top, trailSpeed(u.at - trailFrom, u.v), left < 6 ? 0 : Math.sqrt(2 * 8 * left) + (now - lastSeen < 1 ? me.v : 0));
  steer(u, p.x, p.z, want, dt, false);
  u.idle = u.at > from || left < 8 ? 0 : u.idle + dt;
}

/** Another car on the trail, far enough behind not to be seen coming out of nowhere */
function reinforce(view: TrafficView): void {
  for (let i = trail.length - 1; i > 2; i--) {
    const p = trail[i];
    const d = Math.hypot(p.x - me.x, p.z - me.z);
    if (d < 90) continue;
    if (d > 260) return;
    const ahead = (p.x - view.x) * view.fx + (p.z - view.z) * view.fz > 0;
    if (ahead && d < view.fogFar && clearLine(p.x, p.z)) continue;
    if (Array.from(units.values()).some((u) => Math.hypot(u.x - p.x, u.z - p.z) < 14)) continue;
    const q = trail[Math.min(trail.length - 1, i + 1)];
    const u = makeUnit(`police:${unitNo++}`, 'chase', policeModel(hash(unitNo, 9) < 0.25), p.x, p.z, p.y, Math.atan2(q.x - p.x, q.z - p.z), now);
    u.at = trailFrom + i;
    u.v = 22;
    return;
  }
}

/** From two stars on the road ahead is closed now and then: by cars across it, or by spikes with a car next to them */
function stepBlock(view: TrafficView, more: boolean, unseen: number): void {
  if (block) {
    const [dx, dz] = [me.x - block.x, me.z - block.z];
    const passed = dx * Math.sin(block.yaw) + dz * Math.cos(block.yaw) > 12;
    const d = Math.hypot(dx, dz);
    // Went round it, or some other way
    if (!(passed && d < 150) && d < 420 && now - block.since < 60) return;
    let join = passed && more;
    units.forEach((u) => {
      if (u.role !== 'block') return;
      if (join) { u.role = 'chase'; u.at = -1; join = false; } else sendHome(u);
    });
    strips.delete('own');
    block = null;
    nextBlock = now + BLOCK_EVERY;
    return;
  }
  if (stars < 2 || now < nextBlock || unseen > 2 || !me.driving || me.v < 10) return;
  nextBlock = now + 2;
  const site = siteAhead(me.x, me.z, me.y, me.vx / me.v, me.vz / me.v);
  if (!site || lanesNear(me.x, me.z, me.y, 4).length === 0) return;
  const [fx, fz] = [Math.sin(site.yaw), Math.cos(site.yaw)];
  const spikes = stars > 2 && hash(unitNo, 5) < 0.5;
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
  // No traffic in the middle of it
  cars.forEach((c, key) => { if (Math.hypot(c.x - site.x, c.z - site.z) < 9 && ((c.x - view.x) * view.fx + (c.z - view.z) * view.fz < 0 || c.dist > 150)) takeTrafficCar(key); });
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
  units.forEach((o) => { if (o !== u) block(o.x, o.z, o.y); });
  if (around) steer(u, me.x + c * 3.4 + s * 6, me.z - s * 3.4 + c * 6, Math.min(want, 5), dt, false);
  else steer(u, ahead.x, ahead.z, want, dt, false);
}

const arrestListeners = new Set<() => void>();
/** The driver of a car was stopped, and is about to be let go */
export function onArrest(fn: () => void): () => void {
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

function caught(): void {
  const list = Array.from(fines.values());
  const sum = list.reduce((s, f) => s + f.amount, 0);
  addPoliceTotals({ fines: sum, caught: 1 });
  const seized = payArrest(sum);
  stars = stopping = 0;
  chased = false;
  fines.clear();
  held = true;
  quiet.set('oil', now + CAR_PEACE);
  quiet.set('papers', now + CAR_PEACE);
  startArrest((me.driving && me.object) || null, me.x, me.y, me.z, me.driving ? me.rotY : localHeading());
  setPoliceView({ stars: 0, seen: false, away: 0, stop: 0, pending: 0, ticket: list, papers: checkCar(), seized, card: null });
}

function stepWanted(view: TrafficView, dt: number, few: boolean): void {
  absent = me.driving || me.onFoot ? 0 : absent + dt;
  if (absent > 2) { dropChase(); return; }
  const patience = 8 + stars * 4;
  const unseen = now - lastSeen;
  if (unseen > patience) {
    addPoliceTotals({ escaped: 1 });
    if (chased) earn(stars * ESCAPE_PER_STAR, 'Ucieczka przed policją');
    dropChase();
    immuneUntil = now + 3;
    showCityNotice('Zgubiłeś policję');
    return;
  }
  if (unseen < 1 && now > nextStar) { nextStar = now + 40; stars = Math.min(4, stars + 1); }
  let n = 0;
  let closest = Infinity;
  units.forEach((u) => {
    if (u.role === 'block' && Math.abs(u.y - me.y) < 3) closest = Math.min(closest, Math.hypot(u.x - me.x, u.z - me.z));
    if (u.role !== 'chase') return;
    n++;
    chased = true;
    if (Math.abs(u.y - me.y) < 3) closest = Math.min(closest, Math.hypot(u.x - me.x, u.z - me.z));
    // Fell behind, or got stuck: a fresh one comes instead
    if ((u.idle > 4 || u.dist > 320) && !(u.dist < view.fogFar && (u.x - view.x) * view.fx + (u.z - view.z) * view.fz > 0)) units.delete(u.id);
  });
  if (n < Math.min(few ? 3 : 5, stars) && now > nextUnit && unseen < 3) { nextUnit = now + 5; reinforce(view); }
  stepBlock(view, n < Math.min(few ? 3 : 5, stars), unseen);
  const still = me.onFoot ? closest < 7 : me.v < 2 && closest < STOP_NEAR;
  stopping = still ? stopping + dt : Math.max(0, stopping - dt * 2);
  if (stopping > STOP_TIME) { caught(); return; }
  setPoliceView({
    stars, away: Math.round((Math.max(0, unseen - 1) / (patience - 1)) * 20), stop: Math.round((stopping / STOP_TIME) * 20),
    pending: Array.from(fines.values()).reduce((s, f) => s + f.amount, 0),
  });
}

// ---------------------------------------------------------------------------
// Every frame
// ---------------------------------------------------------------------------

function manPosts(view: TrafficView): void {
  const reach = Math.min(420, view.fogFar);
  const wanted = mannedNear(view.x, view.z, reach, now);
  units.forEach((u) => {
    if (u.role === 'patrol' && u.dist > reach && !wanted.some((p) => u.id === `police:p${p.n}`)) units.delete(u.id);
  });
  for (const p of wanted) {
    const id = `police:p${p.n}`;
    if (units.has(id) || hopeless.has(p.n) || (quiet.get(id) ?? 0) > now) continue;
    const [dx, dz] = [p.x - view.x, p.z - view.z];
    const d = Math.hypot(dx, dz);
    // Not right before our eyes
    if (d < 140 && dx * view.fx + dz * view.fz > 0) continue;
    const model = policeModel(hash(p.n, 3) < 0.35);
    const spot = besideLane(p, 2.1, 5.6, 9);
    if (spot === undefined) continue;
    if (!spot) { hopeless.add(p.n); continue; }
    makeUnit(id, 'patrol', model, spot.x, spot.z, spot.y, p.yaw, now);
  }
}

function settle(u: Unit, dt: number): void {
  const near = u.dist < 160;
  if (!near) return;
  const h = u.length * 0.3;
  const [s, c] = [Math.sin(u.yaw) * h, Math.cos(u.yaw) * h];
  const [front, rear] = [cityHeightAt(u.x + s, u.z + c, u.y + 0.4), cityHeightAt(u.x - s, u.z - c, u.y + 0.4)];
  const k = Math.min(1, dt * 12);
  u.y += ((front + rear) / 2 - u.y) * k;
  u.pitch += (-Math.atan2(front - rear, 2 * h) - u.pitch) * k;
}

export interface PolicePlayer { own: OwnCar; object: SceneObject | undefined; car: string; length: number; few: boolean }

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

  const moved = Math.hypot(me.x - last.x, me.z - last.z);
  // Travelled there
  if (moved > 60) { dropChase(); trail = []; trailFrom = 0; seenAt = -1; }
  else if (me.driving && moved > 0 && moved < 15) {
    passRadars(last.x, last.z);
    if (!racing && me.v > 2 && crossedRed(last.x, last.z)) { const w = witness(); if (w) offence('red', w); }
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
    else setPoliceView({ limit: 0, speeding: false });
  }
  if (held && (isArrestOver() || (!me.driving && !me.onFoot))) {
    held = false;
    endArrest();
    immuneUntil = now + 12;
    ticketUntil = now + TICKET_TIME;
    if (me.driving) arrestListeners.forEach((fn) => fn());
    units.forEach((u) => { if (u.role === 'chase' || u.role === 'block') sendHome(u); });
    block = null;
    strips.delete('own');
  }
  if (ticketUntil && now > ticketUntil) { ticketUntil = 0; setPoliceView({ ticket: null }); }
  if (cardUntil && now > cardUntil) { cardUntil = 0; setPoliceView({ card: null }); }
  if (stars) stepWanted(view, dt, player.few);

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
  if (import.meta.env.DEV) (window as unknown as { __police?: unknown }).__police = { units, trail, me, posts: () => mannedNear(me.x, me.z, 3000, now), want: (n: number) => { stars = n; lastSeen = now; nextStar = now + 40; nextUnit = nextBlock = now; fines.set('red', OFFENCES.red); } };
}
