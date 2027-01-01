import type { SceneObject } from '../types';
import { CATALOG } from '../types';
import { isInWorld, isOnSite } from '../city/bounds';
import { parkedLevel } from '../city/carLevel';
import { cityHeightAt, hitsCityWall } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { HALL_ELEVATION } from '../utils/geometry';
import type { RemoteCarLiveState } from '../utils/multiplayer';
import { localPlayerPose, POSE_STALE_MS, remotePlayerPosesRef } from '../utils/playerPresence';
import type { BarrierCar } from '../utils/segmentBarriers';
import { rig, trailerType } from '../utils/trailer';
import { forPoliceNear, units as police } from '../police/units';
import { forRacersNear, racers } from '../racers/racerState';
import { walkers } from '../pedestrians/walkers';
import { disguisedCar, lookalike } from '../chameleon/disguise';
import { COLORS, MODELS, pickModel } from './trafficModels';
import { forTransitNear, insideTransit, vehicles as transit } from './transitSim';
import { GREEN, lightAt, planAt, planLane, RED_AMBER, slotsOn } from './signalPlan';
import { FIRST_ROUTE, CHUNK, pointAt, routes, routesReady, type Route, type RoutePoint } from './routes';
import { forSceneCarsInLane, forSceneCarsNear, insideScene, passScenes } from '../incidents/incidents';

/**
 * The traffic. Every car keeps to the timetable of its route (routes.ts): its place is a function of the clock,
 * so all players see the same cars without sending them. The only thing kept per car is how late it is (`lag`):
 * braking lets it grow, driving a little faster works it off again. A car that was hit leaves the timetable, slides
 * to a stop, and later drives on or disappears.
 *
 * Waiting at traffic lights is part of the timetable (signalPlan.ts), so nobody gets late there. Only a car that is
 * late already looks at the lights itself.
 *
 * Only the cars around the player exist, up to a limit. In a room the player nearest to a car decides about its
 * braking, and whoever hit it about where it slides; the others follow (`takeReports`, `applyReport`).
 */

interface Hit extends BarrierCar { stoppedAt: number }

export interface TrafficCar {
  key: number;
  id: string;
  route: Route;
  slot: number;
  lane: number;
  model: number;
  color: number;
  width: number;
  length: number;
  /** Where the timetable has it: seconds of driving from the start of the route, and speed as a part of the usual one */
  tau: number;
  plan: number;
  /** Seconds of driving behind the timetable */
  lag: number;
  /** Speed as a part of the usual one */
  rate: number;
  want: number;
  /** Centre, height above the yard of the hall, heading, tilt */
  x: number; z: number; y: number; yaw: number; pitch: number;
  vx: number; vz: number;
  braking: boolean;
  hazard: boolean;
  hit: Hit | null;
  /** On the way back into its lane: offset from it, dying down */
  off: { x: number; z: number; yaw: number; k: number } | null;
  /** Metres to the left of its lane, past an accident */
  aside: number;
  /** 1 = there; shrinks when it has to go in sight */
  scale: number;
  leaving: boolean;
  /** A tram, a train or the car of an accident runs through it: neither drawn nor solid meanwhile */
  ghost: boolean;
  waited: number;
  /** Waits at a red light, or behind somebody who does */
  queued: boolean;
  /** Has waited for other traffic long enough: drives through it until then */
  pushyUntil: number;
  /** When somebody else last told us about it (s) */
  toldAt: number;
  dist: number;
  at: RoutePoint;
}

/** On the wire: [id, lag, rate] and, for a car that was hit, x, z, y, heading, vx, vz, spin */
export type TrafficReport = number[];

const SEED = 6707;
const KEY = 65536;
const keyOf = (ri: number, slot: number): number => (ri + FIRST_ROUTE) * KEY + slot;
/** Beyond the fog (m) */
const MARGIN = 15;
/** Behind the camera cars may come and go from here on: too far to be made out in the mirrors (m) */
const BEHIND = 150;
/** The first cars, put there in sight, still have to be able to stop in front of the player (m) */
const firstFillMin = (v: number): number => 25 + (v * v) / 8;
const MAX_LAG = 600;
const HIT_SPEED = 1.5;

export const cars = new Map<number, TrafficCar>();
let clockOffset = 0;
let clockSet = false;
let now = 0;
/** Slots whose car is off its timetable for good: not to come back right away */
const gone = new Map<number, number>();
let filled = false;
let nextScan = 0;
let nextLook = 0;

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ SEED, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Clock of the room (s) */
export const trafficClock = (): number => (performance.timeOrigin + performance.now()) / 1000 + clockOffset;
/** `clock` of the host, or null when we are our own */
export function setTrafficClock(clock: number | null): void {
  if (clock === null) { clockOffset = 0; clockSet = false; return; }
  const error = clock - trafficClock();
  // Small ones are the network's jitter
  clockOffset += !clockSet || Math.abs(error) > 1.5 ? error : error * 0.2;
  clockSet = true;
}

const slotTime = (r: Route, slot: number, key: number): number => now + ((slot + hash(key, 1) * 0.5) * r.period) / r.slots;

/** Two long ones in a row would not fit in a queue */
const modelOf = (key: number, slot: number): number => pickModel(hash(key, 2), slot % 2 === 0);
const colorOf = (key: number): number => Math.floor(hash(key, 4) * COLORS.length);

function makeCar(ri: number, slot: number): TrafficCar {
  const key = keyOf(ri, slot);
  const route = routes[ri];
  const model = lookalike(hash(key, 7)) ?? modelOf(key, slot);
  const car: TrafficCar = {
    key, id: `traffic:${key}`, route, slot, lane: route.plan ? planLane(route.plan, slot) : hash(key, 3) < 0.4 ? 1 : 0, model, color: colorOf(key),
    width: MODELS[model].width, length: MODELS[model].length, tau: 0, plan: 1, lag: 0, rate: 1, want: 1, x: 0, z: 0, y: NaN, yaw: 0, pitch: 0, vx: 0, vz: 0,
    braking: false, hazard: false, hit: null, off: null, aside: 0, scale: 1, leaving: false, ghost: false, waited: 0, queued: false, pushyUntil: 0, toldAt: -Infinity, dist: 0,
    at: { x: 0, z: 0, y: 0, v: 0, i: 0 },
  };
  keepTime(car);
  car.rate = car.plan;
  placeInLane(car, 0);
  return car;
}

const due = { tau: 0, rate: 1 };
/** Where the timetable has it now */
function keepTime(c: TrafficCar): void {
  if (!c.route.plan) { c.tau = slotTime(c.route, c.slot, c.key); return; }
  planAt(c.route.plan, c.slot, c.route.period, now, due);
  c.tau = due.tau;
  c.plan = due.rate;
}
const tauOf = (c: TrafficCar): number => c.tau - c.lag;
/** And in a moment, as far as one can tell */
function tauIn(c: TrafficCar, ahead: number, least: number): number {
  if (!c.route.plan || c.lag !== 0) return tauOf(c) + (c.queued ? 0 : ahead * Math.max(least, c.rate));
  planAt(c.route.plan, c.slot, c.route.period, now + ahead, due);
  return due.tau;
}
const front: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
const rear: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };

const heightAt = (r: Route, p: RoutePoint, near: boolean): number => (!near ? p.y : cityHeightAt(p.x, p.z, p.y));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function placeInLane(c: TrafficCar, dt: number): void {
  const tau = tauOf(c);
  pointAt(c.route, tau, c.lane, c.at);
  const h = Math.max(1.3, c.length * 0.28) / Math.max(2, c.at.v);
  front.i = rear.i = c.at.i;
  pointAt(c.route, tau + h, c.lane, front);
  pointAt(c.route, tau - h, c.lane, rear);
  const dx = front.x - rear.x;
  const dz = front.z - rear.z;
  const l = Math.hypot(dx, dz) || 1;
  const near = c.dist < 160;
  const [yf, yr] = [heightAt(c.route, front, near), heightAt(c.route, rear, near)];
  const y = (yf + yr) / 2;
  const k = c.y === c.y && dt > 0 && Math.abs(y - c.y) < 1 ? Math.min(1, dt * 12) : 1;
  c.y = k === 1 ? y : c.y + (y - c.y) * k;
  c.pitch += (-Math.atan2(yf - yr, l) - c.pitch) * k;
  c.x = (front.x + rear.x) / 2;
  c.z = (front.z + rear.z) / 2;
  c.yaw = Math.atan2(dx, dz);
  const v = c.at.v * c.rate;
  c.vx = (dx / l) * v;
  c.vz = (dz / l) * v;
  // Round an accident at the roadside, or out of the way of the police
  const { left } = passScenes(c.x, c.z, c.yaw);
  c.aside += (left - c.aside) * (dt > 0 ? Math.min(1, dt * 2) : 1);
  if (Math.abs(c.aside) > 0.005) { c.x += (dz / l) * c.aside; c.z -= (dx / l) * c.aside; }
  const o = c.off;
  if (o) {
    c.x += o.x * o.k;
    c.z += o.z * o.k;
    c.yaw += o.yaw * o.k;
  }
}

// ---------------------------------------------------------------------------
// A car somebody looks for (economy/orders.ts)
// ---------------------------------------------------------------------------

/** This one comes before all others, so that it is there when we get to it */
let wanted: number | null = null;
export const wantTrafficCar = (key: number | null): void => { wanted = key; };
export const isWantedTrafficCar = (key: number): boolean => key === wanted;
const rankOf = (key: number): number => (key === wanted ? -1 : hash(key, 5));

/** Every car of these models on the timetable, wherever it is now */
export function trafficCarsOf(models: readonly number[]): Array<{ key: number; color: number }> {
  const out: Array<{ key: number; color: number }> = [];
  routes.forEach((r, ri) => {
    for (let slot = 0; slot < r.slots; slot++) {
      const key = keyOf(ri, slot);
      if (models.includes(modelOf(key, slot))) out.push({ key, color: colorOf(key) });
    }
  });
  return out;
}

const spot: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
/** Where a car is now, also one too far away to exist. Null = it is off its timetable for good */
export function whereIsTrafficCar(key: number): { x: number; z: number } | null {
  const live = cars.get(key);
  if (live) return live.leaving ? null : { x: live.x, z: live.z };
  const clock = trafficClock();
  const slot = key % KEY;
  const r = routes[Math.floor(key / KEY) - FIRST_ROUTE];
  if (!r || slot >= r.slots || (gone.get(key) ?? 0) > clock) return null;
  let tau = clock + ((slot + hash(key, 1) * 0.5) * r.period) / r.slots;
  if (r.plan) { planAt(r.plan, slot, r.period, clock, due); tau = due.tau; }
  pointAt(r, tau, 0, spot);
  return { x: spot.x, z: spot.z };
}

// ---------------------------------------------------------------------------
// Which cars are there
// ---------------------------------------------------------------------------

export interface TrafficView { x: number; z: number; fx: number; fz: number; fogFar: number; limit: number }

const probe: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };

function scan(view: TrafficView): void {
  const reach = view.fogFar + MARGIN;
  const found: Array<{ ri: number; slot: number; rank: number }> = [];
  // Every car that could be here: which of them are follows from this alone, so that players side by side see the same
  const ranks: number[] = [];
  cars.forEach((c) => { ranks.push(rankOf(c.key)); });
  for (let ri = 0; ri < routes.length; ri++) {
    const r = routes[ri];
    const gap = r.period / r.slots;
    for (let b = 0; b < r.boxes.length; b += 4) {
      const dx = Math.max(r.boxes[b] - view.x, 0, view.x - r.boxes[b + 2]);
      const dz = Math.max(r.boxes[b + 1] - view.z, 0, view.z - r.boxes[b + 3]);
      if (dx * dx + dz * dz > reach * reach) continue;
      const first = (b / 4) * CHUNK;
      const consider = (slot: number, tau: number): void => {
        const key = keyOf(ri, slot);
        probe.i = first;
        pointAt(r, tau, 0, probe);
        const [px, pz] = [probe.x - view.x, probe.z - view.z];
        const d = Math.hypot(px, pz);
        if (d > reach) return;
        const rank = rankOf(key);
        ranks.push(rank);
        const hidden = d > view.fogFar * 0.93 || (d > BEHIND && px * view.fx + pz * view.fz < 0);
        if (hidden || (!filled && d > firstFillMin(probe.v))) found.push({ ri, slot, rank });
      };
      const free = (key: number): boolean => !cars.has(key) && !((gone.get(key) ?? 0) > now);
      if (r.plan) {
        const plan = r.plan;
        slotsOn(plan, b / 4, now, (slot) => {
          if (!free(keyOf(ri, slot))) return;
          planAt(plan, slot, r.period, now, due);
          consider(slot, due.tau);
        });
        continue;
      }
      const t0 = r.t[first];
      const t1 = r.t[Math.min(r.n - 1, first + CHUNK)];
      // Slots that pass here now: their time, modulo the period, lies between t0 and t1
      const base = now % r.period;
      for (let k = Math.floor((t0 - base) / gap) - 1; k <= Math.ceil((t1 - base) / gap); k++) {
        const slot = ((k % r.slots) + r.slots) % r.slots;
        const key = keyOf(ri, slot);
        const tau = slotTime(r, slot, key) % r.period;
        if (tau >= t0 && tau < t1 && free(key)) consider(slot, tau);
      }
    }
  }
  const cutoff = ranks.length > view.limit ? ranks.sort((a, b) => a - b)[view.limit - 1] : 1;
  cars.forEach((c) => {
    if (rankOf(c.key) <= cutoff || c.hit || c.off || Math.abs(c.lag) > 0.15) return;
    if (c.dist > view.fogFar * 0.93 || (c.dist > BEHIND && (c.x - view.x) * view.fx + (c.z - view.z) * view.fz < 0)) cars.delete(c.key);
  });
  found.sort((a, b) => a.rank - b.rank);
  for (const f of found) {
    if (f.rank > cutoff || cars.size >= view.limit * 1.5) break;
    const c = makeCar(f.ri, f.slot);
    // Not into somebody who is late
    let free = true;
    cars.forEach((o) => { if (Math.hypot(o.x - c.x, o.z - c.z) < Math.max(9, (o.length + c.length) / 2 + 3) && Math.abs(o.y - c.y) < 2) free = false; });
    if (free) cars.set(c.key, c);
  }
  if (routesReady()) filled = true;
  gone.forEach((until, key) => { if (until < now) gone.delete(key); });
}

// ---------------------------------------------------------------------------
// Braking
// ---------------------------------------------------------------------------

export interface Obstacle { id?: string; x: number; z: number; y: number; cos: number; sin: number; hw: number; hl: number; vx: number; vz: number }
const obstacles: Obstacle[] = [];
/** Everything but the traffic itself that is in the way, a tenth of a second old at most */
export const inTheWay = (): readonly Obstacle[] => obstacles;
/** The first so many of them are players, the rest trams and trains */
let players = 0;

function obstacle(x: number, z: number, y: number, yaw: number, width: number, length: number, vx: number, vz: number): void {
  if (isOnSite(x, z)) return;
  obstacles.push({ x, z, y, cos: Math.cos(yaw), sin: Math.sin(yaw), hw: width / 2, hl: length / 2, vx, vz });
}

export interface OwnCar { id: string | null; active: boolean; x: number; z: number; rotY: number; vx: number; vz: number }

/** Players' cars, driven or parked, the trailer, and people on foot */
function collectObstacles(objects: SceneObject[], own: OwnCar, remote: Map<string, RemoteCarLiveState> | undefined): void {
  obstacles.length = 0;
  for (const o of objects) {
    const spec = CATALOG[o.kind];
    if (spec.category !== 'car') continue;
    const rc = remote?.get(o.id);
    if (o.id === own.id && own.active) obstacle(own.x, own.z, playerLevel.y, own.rotY, spec.width, spec.length, own.vx, own.vz);
    else if (o.id === own.id) {
      // At the wheel with the engine off: the layout may still have it where it was parked last
      const moved = Math.hypot(playerLevel.x - o.x, playerLevel.z - o.z) > 2;
      obstacle(playerLevel.x, playerLevel.z, playerLevel.y, moved ? own.rotY : o.rotationY, spec.width, spec.length, 0, 0);
    } else if (rc) obstacle(rc.interpX, rc.interpZ, (parkedLevel(o.id, rc.interpX, rc.interpZ) ?? NaN) + HALL_ELEVATION, rc.interpRotY, spec.width, spec.length, rc.vx, rc.vz);
    else obstacle(o.x, o.z, o.y === undefined ? NaN : o.y + HALL_ELEVATION, o.rotationY, spec.width, spec.length, 0, 0);
  }
  if (rig.exists) obstacle(rig.x, rig.z, rig.y + HALL_ELEVATION, rig.yaw, trailerType().w, trailerType().l, rig.vx, rig.vz);
  const hidden = disguisedCar();
  if (hidden) obstacle(hidden.x, hidden.z, hidden.y, hidden.yaw, hidden.width, hidden.length, hidden.vx, hidden.vz);
  const me = localPlayerPose;
  if (me.valid && me.mode === 'walk') obstacle(me.x, me.z, playerLevel.y, 0, 0.7, 0.7, 0, 0);
  for (const p of remotePlayerPosesRef.current.values()) {
    if (p.mode === 'walk' && performance.now() - p.lastUpdateMs < POSE_STALE_MS) obstacle(p.x, p.z, p.y + HALL_ELEVATION - 1.7, 0, 0.7, 0.7, 0, 0);
  }
}

/** Trams and trains, for the cars behind them and at crossings */
function collectTransit(): void {
  transit.forEach((v) => { for (const b of v.bodies) if (b.here) obstacle(b.x, b.z, b.y, b.yaw, b.width, b.length, b.vx, b.vz); });
}

/** Police cars on the street: the others keep their distance and stop behind them */
function collectPolice(): void {
  police.forEach((u) => { if (u.role !== 'patrol') obstacle(u.x, u.z, u.y, u.yaw, u.width, u.length, u.vx, u.vz); });
}

/** Fast drivers (racers/racerSim.ts) */
/** Accidents, as far as they are in the lane; those at the roadside are driven past */
function collectScenes(): void {
  forSceneCarsInLane((c) => obstacle(c.x, c.z, c.y, c.yaw, c.width, c.length, c.vx, c.vz));
}
function collectRacers(): void {
  for (const r of racers) {
    if (!r.here) continue;
    const before = obstacles.length;
    obstacle(r.x, r.z, r.y, r.yaw, r.width, r.length, r.vx, r.vz);
    if (obstacles.length > before) obstacles[before].id = r.id;
  }
}

/** What people on a crossing are called among `inTheWay` */
export const WALKER_ID = 'walker';
/** People on a crossing, and the way in front of them, so that a car stops before they are in its lane */
function collectWalkers(): void {
  for (const w of walkers) {
    if (w.fallen ? performance.now() - w.fallen.at < w.fallen.flight.landT * 1000 : !w.crossing || w.yields) continue;
    const before = obstacles.length;
    const ahead = w.fallen ? 0 : 1;
    obstacle(w.x + Math.sin(w.yaw) * ahead, w.z + Math.cos(w.yaw) * ahead, w.y, w.yaw, 0.8, w.fallen ? 1.6 : 2.6, 0, 0);
    if (obstacles.length > before) obstacles[before].id = WALKER_ID;
  }
}

/** Does a player's car or somebody on foot stand on the track at this point? */
export function blocksTrack(x: number, z: number, y: number): boolean {
  for (let i = 0; i < players; i++) {
    const o = obstacles[i];
    const [dx, dz] = [x - o.x, z - o.z];
    if (Math.abs(dx * o.cos - dz * o.sin) < o.hw + 1.4 && Math.abs(dx * o.sin + dz * o.cos) < o.hl + 1.4 && sameLevel(o.y, y)) return true;
  }
  return false;
}

const COMFORT = 4.5;
const HARD = 7;
const path: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
const sameLevel = (a: number, b: number): boolean => !(Math.abs(a - b) > 2.2);

/** From the side of a car: near enough to open its door (m) */
export const DOOR_REACH = 1.9;
/** The player on foot stands right at this car: having stopped, it does not drive off next to them */
function walkerBeside(c: TrafficCar): boolean {
  const me = localPlayerPose;
  if (!me.valid || me.mode !== 'walk' || !sameLevel(playerLevel.y, c.y)) return false;
  const [dx, dz, cos, sin] = [me.x - c.x, me.z - c.z, Math.cos(c.yaw), Math.sin(c.yaw)];
  return Math.abs(dx * cos - dz * sin) < c.width / 2 + DOOR_REACH && Math.abs(dx * sin + dz * cos) < c.length / 2 + DOOR_REACH;
}

/** How fast the car may go for what is ahead, as a part of the timetable's speed */
function look(c: TrafficCar): number {
  const v = c.at.v * c.rate;
  const reach = Math.min(110, 9 + c.at.v * 0.6 + (Math.max(v, c.at.v * 0.5) ** 2) / (2 * COMFORT));
  const near: Array<{ o: Obstacle; traffic: TrafficCar | null }> = [];
  for (const o of obstacles) if (Math.hypot(o.x - c.x, o.z - c.z) < reach + 4 && sameLevel(o.y, c.y)) near.push({ o, traffic: null });
  if (v < 2 && walkerBeside(c)) { c.queued = false; c.waited = 0; return 0; }
  const pushy = c.pushyUntil > now;
  let allowed = Infinity;
  let atRed = false;
  const crossing: TrafficCar[] = [];
  cars.forEach((t) => {
    if (t === c || t.leaving || Math.hypot(t.x - c.x, t.z - c.z) > reach + 4 || !sameLevel(t.y, c.y)) return;
    if (pushy && !t.hit) return;
    near.push({ o: { x: t.x, z: t.z, y: t.y, cos: Math.cos(t.yaw), sin: Math.sin(t.yaw), hw: t.width / 2, hl: t.length / 2, vx: t.vx, vz: t.vz }, traffic: t });
    if (!t.hit && Math.cos(t.yaw - c.yaw) < 0.85 && t.key < c.key) crossing.push(t);
  });
  const tau = tauOf(c);
  // On time it goes by its timetable. Late, it has to look: the next light that says stop, as driving time from here
  let red = Infinity;
  if (c.route.plan && c.lag !== 0) for (const s of c.route.plan.stops) {
    let far = (((s.tau - tau) % c.route.period) + c.route.period) % c.route.period;
    if (far > c.route.period - 0.25) far = 0;
    if (far > 14 || far > red) continue;
    const light = lightAt(s.junction, s.group, now);
    if (light !== GREEN && (light < GREEN || v * v < 2 * COMFORT * far * c.at.v) && v * v < 2 * HARD * (far * c.at.v + 1.5)) red = far;
  }
  if (!near.length && red === Infinity) { c.queued = false; c.waited = 0; return Infinity; }
  path.i = c.at.i;
  let [px, pz] = [c.x, c.z];
  let way = 0;
  let forTraffic: TrafficCar | null = null;
  const limit = (gap: number, along: number, traffic: TrafficCar | null): void => {
    const g = gap - (traffic?.queued ? 0.5 : 2.2);
    const a = g <= 0 ? Math.max(0, along - 1) : Math.sqrt(Math.max(0, along) ** 2 + 2 * COMFORT * g);
    if (a < allowed) { allowed = a; forTraffic = traffic; }
  };
  // Along the lane, up to what stands or drives in it
  let time = tau;
  path.v = c.at.v;
  for (let s = 0; way < reach && s < 70; s++) {
    time += 1.6 / Math.max(1.5, path.v);
    pointAt(c.route, time, c.lane, path);
    const step = Math.hypot(path.x - px, path.z - pz);
    if (step < 0.05) continue;
    const [ux, uz] = [(path.x - px) / step, (path.z - pz) / step];
    way += step;
    px = path.x;
    pz = path.z;
    for (const { o, traffic } of near) {
      const [dx, dz] = [px - o.x, pz - o.z];
      const lx = Math.abs(dx * o.cos - dz * o.sin);
      const lz = Math.abs(dx * o.sin + dz * o.cos);
      const side = c.width / 2 + 0.3;
      if (lx > o.hw + side || lz > o.hl + side) continue;
      // Beside us or behind already
      if (way < c.length / 2 && (o.x - c.x) * ux + (o.z - c.z) * uz < 0.5) continue;
      limit(way - c.length / 2 - side, o.vx * ux + o.vz * uz, traffic);
    }
    // The light also counts for those behind somebody who still gets past it
    if (allowed < Infinity && red === Infinity) break;
    if (time - tau >= red) {
      const g = way - (time - tau - red) * path.v - 0.3;
      const a = g <= 0 ? 0 : Math.sqrt(2 * COMFORT * g);
      if (a < allowed) { allowed = a; atRed = true; forTraffic = null; }
      break;
    }
  }
  // Cars from other streets, by where both will be in a moment: the lower number goes first
  for (const t of crossing) {
    for (let k = 1; k <= 7; k++) {
      const ahead = k * 0.45;
      path.i = c.at.i;
      pointAt(c.route, c.route.plan && c.lag === 0 ? tauIn(c, ahead, 1) : tau + ahead, c.lane, path);
      const [ax, az] = [path.x, path.z];
      path.i = t.at.i;
      pointAt(t.route, tauIn(t, ahead, 0.3), t.lane, path);
      const [dx, dz] = [path.x - ax, path.z - az];
      const [sin, cos] = [Math.sin(c.yaw), Math.cos(c.yaw)];
      const across = Math.abs(Math.sin(t.yaw - c.yaw));
      if (Math.abs(dx * cos - dz * sin) > 1.2 + across * 2.3 + (1 - across) * 0.9 || Math.abs(dx * sin + dz * cos) > 2.6 + (1 - across) * 2.3) continue;
      limit(Math.hypot(ax - c.x, az - c.z) - 5.5, 0, t);
      break;
    }
  }
  // Read through a function: it was set in one
  const behind = ((): TrafficCar | null => forTraffic)();
  c.queued = v < 1.5 && ((atRed && allowed < 1.5) || (c.route.plan !== null && c.lag === 0 && c.plan < 0.05) || (allowed < 1 && behind !== null && behind.queued));
  c.waited = behind && !c.queued && allowed < 0.6 && v < 1 ? c.waited + 0.1 : 0;
  // Everybody waits for everybody: somebody has to go
  if (c.waited > 5 + hash(c.key, 6) * 3) { c.waited = 0; c.pushyUntil = now + 3; }
  return allowed;
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

function drive(c: TrafficCar, dt: number, following: boolean): void {
  const v = Math.max(2, c.at.v);
  // Late ones hurry a little, early ones take it easy
  const due = c.plan;
  if (!following && c.lag === 0 && c.route.plan && c.want >= due - 0.02) {
    c.braking = due < c.rate - 1e-4 || due < 0.05;
    c.rate = due;
    placeInLane(c, dt);
    return;
  }
  const usual = c.lag > 0.05 ? Math.min(c.lag > 5 ? 1.18 : 1.12, due + Math.sqrt((5 * c.lag) / v)) : c.lag < -0.05 ? due * 0.9 : due;
  const want = Math.min(usual, c.want);
  c.braking = c.rate > want + 0.04 || (c.rate < 0.05 && want < 0.05);
  if (!following) {
    if (want < c.rate) c.rate = Math.max(want, c.rate - (dt * (c.want < 0.3 ? 9 : 6)) / v);
    else c.rate = Math.min(want, c.rate + (dt * 2) / v);
  }
  const lag = c.lag + (due - c.rate) * dt;
  // Back on time; standing, a jump would show
  c.lag = Math.abs(c.lag) < (due > 0.5 ? 0.06 : 0.006) && Math.abs(c.rate - due) < 0.13 && want >= due - 0.1 ? 0 : lag;
  if (c.lag === 0) c.rate = due;
  if (c.off) {
    c.off.k = Math.max(0, c.off.k - (dt * (0.1 + c.rate)) / 3);
    if (c.off.k === 0) c.off = null;
  }
  placeInLane(c, dt);
}

/** Knocked out of its lane: slides on with its wheels locked, off walls and rails */
function slide(c: TrafficCar, h: Hit, dt: number): void {
  const speed = Math.hypot(h.vx, h.vz);
  const k = speed > 0 ? Math.max(0, speed - 7 * dt) / speed : 0;
  h.vx *= k;
  h.vz *= k;
  h.yawRate *= Math.max(0, 1 - 2.4 * dt);
  if (k > 0) {
    const [x, z] = [h.x, h.z];
    h.x += h.vx * dt;
    h.z += h.vz * dt;
    h.rotY += h.yawRate * dt;
    if (!isInWorld(h.x, h.z) || isOnSite(h.x, h.z) || (c.dist < 35 && hitsCityWall(h.x, h.z, h.rotY, c.width, c.length))) {
      h.x = x;
      h.z = z;
      h.vx *= -0.25;
      h.vz *= -0.25;
    }
    h.stoppedAt = now;
  }
  c.x = h.x;
  c.z = h.z;
  c.yaw = h.rotY;
  c.vx = h.vx;
  c.vz = h.vz;
  const y = cityHeightAt(h.x, h.z, c.y);
  c.y += (y - c.y) * Math.min(1, dt * 10);
  c.pitch *= Math.max(0, 1 - dt * 5);
  c.hazard = true;
  c.braking = speed > 0.5;
  if (now - h.stoppedAt > 3.5) carryOn(c);
}

/** Back into the lane if it is right there, else the car stays put until nobody looks */
function carryOn(c: TrafficCar): void {
  const tau = tauOf(c);
  let best = Infinity;
  let at = 0;
  for (let s = -3; s <= 6; s += 0.1) {
    pointAt(c.route, tau + s, c.lane, probe);
    const d = Math.hypot(probe.x - c.x, probe.z - c.z);
    if (d < best) { best = d; at = s; }
  }
  const late = c.lag - at;
  const { x, z, yaw } = c;
  if (best < 4.5) {
    const [lag, rate] = [c.lag, c.rate];
    c.lag = late;
    c.rate = 0;
    c.off = null;
    placeInLane(c, 0);
    const turn = wrap(yaw - c.yaw);
    if (Math.abs(turn) < 1.1) {
      c.off = { x: x - c.x, z: z - c.z, yaw: turn, k: 1 };
      c.hit = null;
      c.hazard = false;
      c.want = 0;
      placeInLane(c, 0);
      return;
    }
    c.lag = lag;
    c.rate = rate;
    c.x = x;
    c.z = z;
    c.yaw = yaw;
  }
  if (now - c.hit!.stoppedAt > 9) c.leaving = true;
}

/** Once per frame */
export function stepTraffic(view: TrafficView, objects: SceneObject[], own: OwnCar, remote: Map<string, RemoteCarLiveState> | undefined): void {
  const before = now;
  now = trafficClock();
  // From the same clock as the timetable, or a car standing still would creep
  const dt = Math.max(0, now - before);
  // The tab slept or the clock was set: start again around the player
  if (Math.abs(now - before) > 3) { clearTraffic(); return; }
  if (now >= nextScan || nextScan - now > 1) { nextScan = now + 0.25; scan(view); }
  const looking = now >= nextLook || nextLook - now > 1;
  if (looking) { nextLook = now + 0.1; collectObstacles(objects, own, remote); players = obstacles.length; collectTransit(); collectPolice(); collectScenes(); collectRacers(); collectWalkers(); }
  cars.forEach((c) => {
    keepTime(c);
    c.dist = Math.hypot(c.x - view.x, c.z - view.z);
    if (c.leaving) {
      // Out of sight at once, else it shrinks away
      const seen = c.dist < view.fogFar && (c.x - view.x) * view.fx + (c.z - view.z) * view.fz > 0;
      c.scale -= seen ? dt * 2.5 : 1;
    }
    if (looking) c.ghost = (transit.size > 0 && insideTransit(c.x, c.z, c.y, c.width, c.length, c.yaw)) || insideScene(c.x, c.z, c.y, c.width, c.length);
    if (c.scale <= 0 || c.dist > view.fogFar + MARGIN + 30) {
      if (c.scale <= 0 || Math.abs(c.lag) > 3 || c.hit) gone.set(c.key, now + 40);
      cars.delete(c.key);
      return;
    }
    const told = now - c.toldAt < 1.2;
    // Its place in the lane waits meanwhile where it was hit
    if (c.hit) { c.lag += dt * c.plan; slide(c, c.hit, dt); return; }
    if (looking && !told) c.want = Math.min(1.18, Math.min(look(c), passScenes(c.x, c.z, c.yaw).top) / Math.max(2, c.at.v));
    drive(c, dt, told);
    if (c.lag > MAX_LAG) c.leaving = true;
  });
}

/** Takes a car out of the traffic: from now on somebody else drives it */
export function takeTrafficCar(key: number): TrafficCar | null {
  const c = cars.get(key) ?? null;
  cars.delete(key);
  gone.set(key, now + 120);
  return c;
}

/** No traffic, for now */
export function clearTraffic(): void {
  cars.clear();
  gone.clear();
  obstacles.length = 0;
  players = 0;
  filled = false;
}

// ---------------------------------------------------------------------------
// Players' cars and people against the traffic
// ---------------------------------------------------------------------------

/** What cars and people run into: a road vehicle, tram, or train */
export type TrafficBody = Pick<TrafficCar, 'id' | 'x' | 'z' | 'yaw' | 'width' | 'length' | 'vx' | 'vz'>;

/** The local customer's car is solid like parked traffic but never gets a route or a network report. */
let customer: TrafficBody | null = null;
export function setCustomerCar(body: TrafficBody | null): void { customer = body; }

/** The gate swings towards the yard. Keep its leaves clear of the customer's car. */
export function customerInHallGate(): boolean {
  return customer !== null && customer.x + customer.length / 2 > -1.5 && customer.x - customer.length / 2 < 0;
}

/** Calls `fn` with the cars, trams and trains within `radius` on the player's own level */
export function forTrafficNear(x: number, z: number, radius: number, fn: (c: TrafficBody) => void): void {
  if (customer && Math.abs(customer.x - x) < radius && Math.abs(customer.z - z) < radius) fn(customer);
  if (transit.size) forTransitNear(x, z, radius, fn);
  if (police.size) forPoliceNear(x, z, playerLevel.y, radius, fn);
  forSceneCarsNear(x, z, playerLevel.y, radius, fn);
  forRacersNear(x, z, playerLevel.y, radius, fn);
  const hidden = disguisedCar();
  if (hidden && !hidden.ghost && Math.abs(hidden.x - x) < radius && Math.abs(hidden.z - z) < radius && sameLevel(hidden.y, playerLevel.y)) fn(hidden);
  if (!cars.size) return;
  cars.forEach((c) => {
    if (c.scale === 1 && !c.ghost && Math.abs(c.x - x) < radius && Math.abs(c.z - z) < radius && sameLevel(c.y, playerLevel.y)) fn(c);
  });
}

/** A player's car ran into it: (dirX, dirZ) points from them to it, `speed` is how fast they closed in */
export function hitTraffic(id: string, speed: number, dirX: number, dirZ: number, fromX: number, fromZ: number): void {
  const c = cars.get(Number(id.slice(8)));
  if (!c || speed < HIT_SPEED) return;
  const push = Math.min(30, speed * 0.7);
  const vx = c.vx + dirX * push;
  const vz = c.vz + dirZ * push;
  // Off the middle: it spins
  const spin = Math.max(-3.5, Math.min(3.5, ((c.z - fromZ) * dirX - (c.x - fromX) * dirZ) * push * -0.12));
  c.hit = makeHit(c.x, c.z, c.yaw, vx, vz, (c.hit?.yawRate ?? 0) + spin);
  c.off = null;
  c.rate = 0;
  c.toldAt = -Infinity;
}

function makeHit(x: number, z: number, rotY: number, vx: number, vz: number, yawRate: number): Hit {
  return { x, z, rotY, vx, vz, yawRate, vFwd: 0, vLat: 0, colliding: false, impactSpeed: 0, impactDirX: 0, impactDirZ: 0, impactOtherId: null, stoppedAt: now } as Hit;
}

// ---------------------------------------------------------------------------
// Other players
// ---------------------------------------------------------------------------

const r2 = (v: number): number => Math.round(v * 100) / 100;
const MAX_REPORTS = 40;

/** What the others should know of the cars we decide about: those off their timetable */
export function takeReports(localPeerId: string): TrafficReport[] {
  const out: TrafficReport[] = [];
  const me = localPlayerPose;
  const others = Array.from(remotePlayerPosesRef.current.values()).filter((p) => p.mode !== 'plan' && performance.now() - p.lastUpdateMs < POSE_STALE_MS);
  cars.forEach((c) => {
    if (out.length >= MAX_REPORTS || now - c.toldAt < 1.2) return;
    if (!c.hit && Math.abs(c.lag) < 0.15) return;
    const mine = Math.hypot(me.x - c.x, me.z - c.z);
    if (!c.hit && others.some((p) => { const d = Math.hypot(p.x - c.x, p.z - c.z); return d < mine - 0.5 || (d < mine + 0.5 && p.peerId < localPeerId); })) return;
    const row = [c.key, r2(c.lag), r2(c.rate)];
    if (c.hit) row.push(r2(c.x), r2(c.z), r2(c.y), r2(c.yaw), r2(c.vx), r2(c.vz), r2(c.hit.yawRate));
    out.push(row);
  });
  return out;
}

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

/** Untrusted list from the network: whatever does not fit is dropped */
export function sanitizeReports(raw: unknown): TrafficReport[] {
  if (!Array.isArray(raw)) return [];
  const out: TrafficReport[] = [];
  for (const row of raw.slice(0, MAX_REPORTS)) {
    if (!Array.isArray(row) || (row.length !== 3 && row.length !== 10)) continue;
    const key = row[0];
    if (!Number.isInteger(key) || key < 0 || key >= KEY * 64) continue;
    const rest = [num(row[1], -10, MAX_LAG), num(row[2], 0, 1.2)];
    if (row.length === 10) {
      if (!Number.isFinite(row[3]) || !Number.isFinite(row[4]) || !isInWorld(row[3], row[4]) || isOnSite(row[3], row[4])) continue;
      rest.push(row[3], row[4], num(row[5], -100, 200), num(row[6], -1000, 1000), num(row[7], -60, 60), num(row[8], -60, 60), num(row[9], -6, 6));
    }
    if (rest.some((v) => v === null)) continue;
    out.push([key, ...(rest as number[])]);
  }
  return out;
}

/** Sanitized rows from the player who decides about these cars */
export function applyReports(rows: TrafficReport[]): void {
  for (const [key, lag, rate, x, z, y, yaw, vx, vz, spin] of rows) {
    let c = cars.get(key);
    if (!c) {
      const ri = Math.floor(key / KEY) - FIRST_ROUTE;
      const slot = key % KEY;
      // Not among ours: only what stands in somebody's way close by is worth another car
      if (!filled || ri < 0 || ri >= routes.length || slot >= routes[ri].slots || cars.size >= 40 || (gone.get(key) ?? 0) > now) continue;
      c = makeCar(ri, slot);
      c.lag = lag;
      placeInLane(c, 0);
      if (Math.hypot((x ?? c.x) - localPlayerPose.x, (z ?? c.z) - localPlayerPose.z) > 250) continue;
      cars.set(key, c);
    }
    c.toldAt = now;
    if (x !== undefined) {
      const stoppedAt = c.hit && Math.hypot(vx, vz) < 0.05 ? c.hit.stoppedAt : now;
      c.hit = { ...makeHit(x, z, yaw, vx, vz, spin), stoppedAt };
      if (Math.abs(y - c.y) > 2) c.y = y;
      c.off = null;
      c.rate = 0;
      continue;
    }
    if (c.hit) {
      // It drives again
      const from = { x: c.x, z: c.z, yaw: c.yaw };
      c.hit = null;
      c.hazard = false;
      c.lag = lag;
      c.rate = rate;
      placeInLane(c, 0);
      const [dx, dz] = [from.x - c.x, from.z - c.z];
      if (Math.hypot(dx, dz) < 8) c.off = { x: dx, z: dz, yaw: wrap(from.yaw - c.yaw), k: 1 };
    }
    c.want = rate;
    c.rate = rate;
    c.lag = Math.abs(lag - c.lag) > 1.5 ? lag : c.lag + (lag - c.lag) * 0.4;
  }
}
