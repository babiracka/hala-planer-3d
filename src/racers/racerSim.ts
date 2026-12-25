import { isInRound } from '../chameleon/round';
import { isInWorld, isOnSite } from '../city/bounds';
import { showCityNotice } from '../city/cityNotice';
import { citySurfaceAt, hitsCityWall, isCityReady } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { STREET_WIN } from '../economy/rewards';
import { earn } from '../economy/wallet';
import { isExaminer, isInExam } from '../licence/exam';
import { isArrested } from '../police/arrest';
import { lanesNear, tauAt } from '../police/lanes';
import { isPoliceRacing } from '../police/police';
import { getPoliceView } from '../police/policeStore';
import { getZoneView } from '../speedzone/zoneStore';
import { isInTandem } from '../tandem/tandemStore';
import { pointAt, routes, routesReady, type RoutePoint } from '../traffic/routes';
import { GREEN, lightAt } from '../traffic/signalPlan';
import { cars, hitTraffic, inTheWay, trafficClock, type Obstacle } from '../traffic/trafficSim';
import { CATALOG } from '../types';
import { flashCar, flashOf } from '../utils/carLights';
import { Surface } from '../utils/surfaces';
import { rig } from '../utils/trailer';
import { RACER_CARS } from './crew';
import { racers, type Racer } from './racerState';

/**
 * Fast drivers. They follow the lanes of the traffic like rails, so they never get stuck, but at their own speed: as
 * fast as the bends allow, slowly past red lights and around whatever is slower. They brake for the player as hard as it
 * takes (`speedForPlayer`), and stay away altogether during a driving test. The drift is only an angle between the nose
 * and the way the car goes. Every player has their own; nothing of them is sent.
 */

/** What the driver of the car here does. `own` = car driven, null on foot */
export interface PlayerView { x: number; z: number; fx: number; fz: number; fogFar: number; own: { id: string; x: number; z: number; rotY: number; vx: number; vz: number } | null }

const STEP = 5;
const MAX_STEPS = 40;
/** What they dare in a bend, and how hard they brake for it (m/s^2) */
const LATERAL = 10;
const BRAKING = 9;
/** For the player it stops harder than any real car */
const EMERGENCY = 24;
/** Past a red light (m/s) */
const RED_SPEED = 8;
/** Taken for the size of the player's car, with some room round it (m) */
const PLAYER_HALF = { width: 1.25, length: 2.7 };
/** After being ignored nobody asks for this long (s), twice as long every time */
const IGNORED_S = 240;
const RACE_WIN = 130;
const RACE_S = 50;

interface Spot extends RoutePoint { ux: number; uz: number; s: number }
const path: Spot[] = Array.from({ length: MAX_STEPS }, () => ({ x: 0, z: 0, y: 0, v: 0, i: 0, ux: 0, uz: 1, s: 0 }));
const probe: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

let now = 0;
let nextThink = 0;
let nextSpawn = 0;
/** Nobody comes up to the player before that (s) */
let quietUntil = 60;
let ignored = 0;

function makeRacers(): void {
  RACER_CARS.forEach((c, i) => {
    const { width, length } = CATALOG[c.kind];
    racers.push({
      id: c.id, name: c.label, width, length, here: false, backAt: now + 20 + i * 20, route: 0, tau: 0, hint: 0, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0,
      v: 0, want: 0, allowed: 0, bend: 0, dir: 0, off: 0, offV: 0, offWant: 0, slip: 0, jump: { x: 0, z: 0 },
      shove: { x: 0, z: 0, vx: 0, vz: 0, turn: 0, spin: 0 }, stunned: 0, stuck: 0, bold: 0, braking: false, mood: 'cruise', since: 0, beside: 0, gap: 0, metAt: 0, calmUntil: 0,
    });
  });
}

function leave(r: Racer): void {
  r.here = false;
  r.mood = 'cruise';
  r.backAt = now + 6 + Math.random() * 14;
}

export function clearRacers(): void { racers.length = 0; }

const isPlayerBusy = (): boolean => isPoliceRacing() || isArrested() || isInRound() || isInTandem();
/** Nobody starts on the player then. A race goes on: it is what sets off the cameras and the police */
const isPlayerWatched = (): boolean => getPoliceView().stars > 0 || getZoneView().run !== null;

/** How close a lane gets to a point within the next so many metres */
function passes(route: number, tau: number, x: number, z: number, reach: number): number {
  const r = routes[route];
  let best = Infinity;
  let t = tau;
  probe.i = 0;
  for (let s = 0; s <= reach; s += 12) {
    pointAt(r, t, 0, probe);
    best = Math.min(best, Math.hypot(probe.x - x, probe.z - z) + s * 0.05);
    t += 12 / Math.max(1.5, probe.v);
  }
  return best;
}

/** Out of sight, on a lane that soon comes by the player */
function spawn(r: Racer, view: PlayerView): void {
  const reach = Math.min(view.fogFar, 420);
  const found = lanesNear(view.x, view.z, playerLevel.y === playerLevel.y ? playerLevel.y : 0, reach).filter((l) => {
    const [dx, dz] = [l.x - view.x, l.z - view.z];
    return l.d > 130 && (l.d > view.fogFar * 0.93 || dx * view.fx + dz * view.fz < 0) && !isOnSite(l.x, l.z) && isCityReady(l.x, l.z, 5);
  });
  let best = Infinity;
  let at = null as (typeof found)[number] | null;
  for (let k = 0; k < 10 && found.length; k++) {
    const l = found[Math.floor(Math.random() * found.length)];
    const d = passes(l.route, tauAt(routes[l.route], l.i, l.f), view.x, view.z, 600);
    if (d < best) { best = d; at = l; }
  }
  if (!at) return;
  const taken = (o: { x: number; z: number }): boolean => Math.hypot(o.x - at!.x, o.z - at!.z) < 14;
  if ([...cars.values()].some(taken) || racers.some((o) => o.here && taken(o))) return;
  Object.assign(r, {
    here: true, route: at.route, tau: tauAt(routes[at.route], at.i, at.f), hint: at.i, x: at.x, z: at.z, y: at.y, dir: Math.atan2(at.ux, at.uz), yaw: Math.atan2(at.ux, at.uz),
    v: 12, want: 12, allowed: 12, bend: 0, off: 0, offV: 0, offWant: 0, slip: 0, jump: { x: 0, z: 0 },
    shove: { x: 0, z: 0, vx: 0, vz: 0, turn: 0, spin: 0 }, stunned: 0, stuck: 0, bold: 0, mood: 'cruise', since: now,
  });
}

// ---------------------------------------------------------------------------
// The road ahead
// ---------------------------------------------------------------------------

/** Fills `path`; returns how many points of it count */
function lookAhead(r: Racer): number {
  const route = routes[r.route];
  const n = clamp(Math.ceil((14 + (r.v * r.v) / (2 * BRAKING) + r.v) / STEP), 5, MAX_STEPS);
  let t = r.tau;
  let hint = r.hint;
  for (let k = 0; k < n; k++) {
    const p = path[k];
    p.i = hint;
    pointAt(route, t, 0, p);
    hint = p.i;
    t += STEP / Math.max(1.5, p.v);
    const q = path[k - 1];
    if (!q) { p.s = 0; continue; }
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    p.s = q.s + d;
    [p.ux, p.uz] = d > 0.1 ? [(p.x - q.x) / d, (p.z - q.z) / d] : [q.ux, q.uz];
    if (k === 1) { q.ux = p.ux; q.uz = p.uz; }
  }
  return n;
}

const bendAt = (k: number, n: number): number => {
  const [a, b] = [path[Math.max(1, k - 1)], path[Math.min(n - 1, k + 1)]];
  return wrap(Math.atan2(b.ux, b.uz) - Math.atan2(a.ux, a.uz)) / Math.max(STEP, b.s - a.s);
};

/** Speed the limit on the street turns into with them (m/s) */
const topSpeed = (limit: number): number => (limit >= 120 ? 56 : limit >= 70 ? 38 : 27);

interface Block { s: number; side: number; half: number; along: number }
const blocks: Block[] = [];

function findBlocks(r: Racer, n: number): void {
  blocks.length = 0;
  const reach = path[n - 1].s + 10;
  const see = (o: Obstacle): void => {
    if (o.id === r.id || Math.abs(o.x - r.x) > reach || Math.abs(o.z - r.z) > reach || Math.abs(o.y - r.y) > 2.5) return;
    for (let k = 0; k < n; k++) {
      const p = path[k];
      // Where it will be when we get there, as far as one can tell
      const t = Math.min(2.5, p.s / Math.max(6, r.v));
      const [dx, dz] = [o.x + o.vx * t - p.x, o.z + o.vz * t - p.z];
      const turned = Math.abs(o.sin * p.ux + o.cos * p.uz);
      const across = Math.sqrt(Math.max(0, 1 - turned * turned));
      if (Math.abs(dx * p.ux + dz * p.uz) > STEP / 2 + 0.5 + (o.hl * turned + o.hw * across)) continue;
      const side = dx * p.uz - dz * p.ux;
      if (Math.abs(side) > 9) continue;
      // Beside us or behind already
      if (k === 0 && (o.x - r.x) * p.ux + (o.z - r.z) * p.uz < r.length * 0.4) return;
      blocks.push({ s: p.s, side, half: o.hw * turned + o.hl * across, along: o.vx * p.ux + o.vz * p.uz });
      return;
    }
  };
  for (const o of inTheWay()) see(o);
  if (now >= r.bold) cars.forEach((c) => {
    if (c.leaving || c.ghost) return;
    see({ x: c.x, z: c.z, y: c.y, cos: Math.cos(c.yaw), sin: Math.sin(c.yaw), hw: c.width / 2, hl: c.length / 2, vx: c.vx, vz: c.vz });
  });
}

/** Is there still street that far to the left (or right) of the lane? */
function hasStreet(off: number, n: number): boolean {
  for (const k of [1, 3, 5]) {
    const p = path[Math.min(k, n - 1)];
    const surface = citySurfaceAt(p.x + p.uz * off, p.z - p.ux * off);
    if (surface !== Surface.Asphalt && surface !== citySurfaceAt(p.x, p.z)) return false;
  }
  return true;
}

/** Room to go on at this distance from the middle of the lane (m), and how fast the one there goes */
function roomAt(r: Racer, off: number): { s: number; along: number } {
  let best = { s: Infinity, along: 0 };
  for (const b of blocks) if (Math.abs(b.side - off) < b.half + r.width / 2 + 0.35 && b.s < best.s) best = { s: b.s, along: b.along };
  return best;
}

/** Slowly past a red light: whoever has green pulls out right there */
function speedForLights(r: Racer): number {
  const { plan, period } = routes[r.route];
  let allowed = Infinity;
  for (const s of plan?.stops ?? []) {
    const far = (((s.tau - r.tau) % period) + period) % period;
    if (far > 15 || lightAt(s.junction, s.group, trafficClock()) === GREEN) continue;
    allowed = Math.min(allowed, Math.sqrt(RED_SPEED * RED_SPEED + 2 * BRAKING * far * path[0].v));
  }
  return allowed;
}

const ahead: RoutePoint = { x: 0, z: 0, y: 0, v: 0, i: 0 };
/** Every frame: how fast it may go without running into the player, by where both will be in the next two seconds */
function speedForPlayer(r: Racer, own: NonNullable<PlayerView['own']>): number {
  if (Math.hypot(own.x - r.x, own.z - r.z) > 130 || Math.abs(playerLevel.y - r.y) > 3) return Infinity;
  const route = routes[r.route];
  // Standing it looks ahead as well, or it would set off into them
  const v = Math.max(r.v, 3);
  const [sin, cos] = [Math.sin(own.rotY), Math.cos(own.rotY)];
  let { tau, off } = r;
  ahead.i = r.hint;
  pointAt(route, tau, 0, ahead);
  for (let t = 0.1; t <= 2; t += 0.1) {
    const [x0, z0] = [ahead.x, ahead.z];
    tau += (v * 0.1) / Math.max(1.5, ahead.v);
    pointAt(route, tau, 0, ahead);
    const l = Math.hypot(ahead.x - x0, ahead.z - z0);
    if (l < 0.01) continue;
    const [ux, uz] = [(ahead.x - x0) / l, (ahead.z - z0) / l];
    const step = sideways(v) * 0.1;
    off += clamp(r.offWant - off, -step, step);
    const keep = Math.max(0, 1 - t);
    const dx = own.x + own.vx * t - (ahead.x + uz * off + r.jump.x * keep + r.shove.x);
    const dz = own.z + own.vz * t - (ahead.z - ux * off + r.jump.z * keep + r.shove.z);
    // They run into its tail: braking would only make it worse
    if (dx * ux + dz * uz < 0) continue;
    const turned = Math.abs(sin * ux + cos * uz);
    const across = Math.sqrt(Math.max(0, 1 - turned * turned));
    if (Math.abs(dx * sin + dz * cos) > PLAYER_HALF.length + (r.length * turned + r.width * across) / 2) continue;
    if (Math.abs(dx * cos - dz * sin) > PLAYER_HALF.width + (r.width * turned + r.length * across) / 2) continue;
    return Math.max(0, own.vx * ux + own.vz * uz - 2) + Math.sqrt(2 * EMERGENCY * Math.max(0, v * (t - 0.1) - 1));
  }
  return Infinity;
}

/** Ten times a second: which side to pass on, and how fast the bends and the cars let it go */
function think(r: Racer, view: PlayerView): void {
  if (r.mood !== 'cruise') changeLane(r, view);
  const n = lookAhead(r);
  findBlocks(r, n);
  const route = routes[r.route];
  const top = topSpeed(route.limit[r.hint]) * (r.mood === 'race' ? 1.35 : 1);
  let allowed = top;
  for (let k = 1; k < n; k++) {
    const slow = Math.sqrt(LATERAL / Math.max(0.0005, Math.abs(bendAt(k, n))));
    allowed = Math.min(allowed, Math.sqrt(slow * slow + 2 * BRAKING * Math.max(0, path[k].s - 4)));
  }
  if (r.mood !== 'race') allowed = Math.min(allowed, speedForLights(r));
  // The bend it will be in a moment from now
  r.bend = bendAt(clamp(Math.round((r.v * 0.3) / STEP), 1, n - 1), n);

  let line = 0;
  const own = view.own;
  const beside = r.mood !== 'cruise' && own !== null && Math.abs(r.gap) < 14;
  if (beside) {
    const p = path[0];
    const side = (own.x - p.x) * p.uz - (own.z - p.z) * p.ux;
    line = side > 1.4 ? side - 3.2 : side + 3.2;
  }
  // Passing the player it does not cut in before it is well past them
  const near = own !== null && Math.abs(playerLevel.y - r.y) < 3 && Math.abs((own.x - r.x) * path[0].ux + (own.z - r.z) * path[0].uz) < 8;
  const theirs = near ? (own.x - path[0].x) * path[0].uz - (own.z - path[0].z) * path[0].ux : Infinity;
  const second = route.left[r.hint];
  const options = [0, 1.6, 3.2, clamp(line, -0.6, 3.6)];
  if (second > 1) options.push(second);
  let best = Infinity;
  let room = roomAt(r, r.offWant);
  for (const off of options) {
    if (off !== 0 && !hasStreet(off, n)) continue;
    const at = roomAt(r, off);
    const time = (at.s - r.length) / Math.max(0.1, r.v - at.along);
    const cost = Math.abs(off - clamp(line, -0.6, 3.6)) * 0.6 + Math.abs(off - r.off) * 0.4 + (time < 2.6 ? 30 - Math.min(at.s, 200) * 0.1 : 0)
      + (Math.abs(off - theirs) < 2.6 ? 40 : 0);
    if (cost < best) { best = cost; r.offWant = off; room = at; }
  }
  if (room.s < Infinity) {
    const free = room.s - r.length / 2 - 3.5;
    allowed = Math.min(allowed, Math.max(0, room.along) + Math.sqrt(2 * 8 * Math.max(0, free)));
  }
  // Everybody waits for everybody: it shoves its way through
  if (now < r.bold) allowed = Math.min(allowed, 6);
  if (r.v > 1 || allowed > 2) r.stuck = 0;
  else if (!r.stuck) r.stuck = now;
  else if (now - r.stuck > 3 && now - r.bold > 3) r.bold = now + 2.5;
  r.allowed = allowed;
}

/** To the lane that brings it to the player, where another one starts right here */
function changeLane(r: Racer, view: PlayerView): void {
  const own = view.own;
  if (!own) return;
  const [ux, uz] = [Math.sin(r.dir), Math.cos(r.dir)];
  // Ahead of them already: it only goes on
  if (r.gap < -5 && now - r.metAt < 1) return;
  // Not over into them
  if (Math.hypot(own.x - r.x, own.z - r.z) < 9) return;
  const [tx, tz] = [own.x + own.vx, own.z + own.vz];
  let best = passes(r.route, r.tau, tx, tz, 220) - 5;
  let to = null as ReturnType<typeof lanesNear>[number] | null;
  for (const l of lanesNear(r.x, r.z, r.y, 3.8)) {
    if (l.route === r.route || l.ux * ux + l.uz * uz < 0.9) continue;
    const d = passes(l.route, tauAt(routes[l.route], l.i, l.f), tx, tz, 220);
    if (d < best) { best = d; to = l; }
  }
  if (!to) return;
  r.route = to.route;
  r.tau = tauAt(routes[to.route], to.i, to.f);
  r.hint = to.i;
  // Stays where it is and drifts over to the middle of the new lane
  r.jump = { x: r.x - r.shove.x - to.x, z: r.z - r.shove.z - to.z };
  r.off = r.offV = 0;
}

// ---------------------------------------------------------------------------
// The player
// ---------------------------------------------------------------------------

function calm(r: Racer, seconds: number): void {
  r.mood = 'cruise';
  r.since = now;
  r.calmUntil = now + seconds;
  quietUntil = now + 40;
}

function deal(r: Racer, view: PlayerView): void {
  const own = view.own;
  // Nor on one with a trailer: that is work, not a race
  if (!own || isOnSite(own.x, own.z) || isPlayerBusy() || rig.hitch === own.id) { if (r.mood !== 'cruise') calm(r, 20); return; }
  const [ux, uz] = [Math.sin(r.dir), Math.cos(r.dir)];
  const [dx, dz] = [own.x - r.x, own.z - r.z];
  const d = Math.hypot(dx, dz);
  const same = Math.sin(own.rotY) * ux + Math.cos(own.rotY) * uz > 0.7 && Math.abs(dx * uz - dz * ux) < 9 && Math.abs(playerLevel.y - r.y) < 3;
  if (same) { r.gap = dx * ux + dz * uz; r.metAt = now; }

  if (r.mood === 'cruise') {
    if (isPlayerWatched() || now < quietUntil || now < r.calmUntil || d > 260 || racers.some((o) => o.mood !== 'cruise')) return;
    // Only one that still comes by the player, not one that is past them
    if (same ? r.gap < -12 : passes(r.route, r.tau, own.x, own.z, 320) > 30) return;
    r.mood = 'tease';
    r.since = r.metAt = now;
    r.beside = 0;
    r.gap = d;
    return;
  }
  if (r.mood === 'tease') {
    if (!r.beside) {
      if (same && Math.abs(r.gap) < 9) {
        r.beside = now;
        flashCar(r.id);
        showCityNotice(`${r.name} chce się ścigać. Mrugnij światłami (R, na padzie lewa gałka)`);
      } else if (now - r.since > 40 || r.gap < -50 || d > 300) { r.mood = 'cruise'; r.calmUntil = now + 10; }
      return;
    }
    // Only a flash of the lights: speeding up happens after every roundabout
    if (flashOf(own.id) > 0) {
      r.mood = 'race';
      ignored = 0;
      r.since = r.metAt = now;
      showCityNotice(`Wyścig: ${r.name}. Ucieknij na ${RACE_WIN} m`);
    } else if (now - r.beside > 14 || d > 70) {
      calm(r, 90);
      quietUntil = now + IGNORED_S * 2 ** Math.min(3, ignored++);
    }
    return;
  }
  // The race: whoever was ahead when they last shared a road is ahead
  const over = d > RACE_WIN || now - r.since > RACE_S;
  if (!over) return;
  showCityNotice(r.gap > 0 ? `Wygrana! ${r.name} zostaje z tyłu` : `${r.name} wygrywa. Może następnym razem`);
  if (r.gap > 0) earn(STREET_WIN, `Wyścig uliczny: ${r.name}`);
  calm(r, 90);
}

function wantedSpeed(r: Racer, view: PlayerView): number {
  const own = view.own;
  if (r.mood === 'cruise' || !own) return r.allowed;
  const seen = now - r.metAt < 1.5;
  if (r.mood === 'race') return r.allowed * (!seen ? 1 : r.gap > 25 ? 1.15 : r.gap < -35 ? 0.82 : 1);
  if (!seen) return r.allowed;
  const speed = Math.max(0, own.vx * Math.sin(r.dir) + own.vz * Math.cos(r.dir));
  // Waits only right beside the player; further ahead it dawdles
  return Math.min(r.allowed, Math.max(r.gap < -8 ? 6 : 0, speed + clamp(r.gap * 0.5, -8, 16)));
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

/** How fast it gets across the lane (m/s) */
const sideways = (v: number): number => Math.min(4.5, v * 0.6);

function move(r: Racer, view: PlayerView, dt: number): void {
  const route = routes[r.route];
  r.want = performance.now() < r.stunned ? 0 : wantedSpeed(r, view);
  const safe = view.own ? speedForPlayer(r, view.own) : Infinity;
  r.want = Math.min(r.want, safe);
  r.braking = r.v > r.want + 1.2 || (r.v < 0.3 && r.want < 0.3);
  r.v = r.want > r.v ? Math.min(r.want, r.v + Math.max(2.5, 8 - r.v * 0.11) * dt) : Math.max(r.want, r.v - (r.v > safe ? EMERGENCY : 12) * dt);

  probe.i = r.hint;
  pointAt(route, r.tau, 0, probe);
  r.tau = (r.tau + (r.v * dt) / Math.max(1.5, probe.v)) % route.period;
  // The mean of three places on the lane rounds its corners off
  const span = 3.5 / Math.max(1.5, probe.v);
  probe.i = r.hint;
  pointAt(route, r.tau, 0, probe);
  r.hint = probe.i;
  let [x, z, y] = [probe.x, probe.z, probe.y];
  pointAt(route, r.tau + span, 0, probe);
  const [ax, az, ay] = [probe.x, probe.z, probe.y];
  pointAt(route, r.tau - span, 0, probe);
  const [bx, bz] = [probe.x, probe.z];
  x = (x + ax + bx) / 3;
  z = (z + az + bz) / 3;
  y = (y + ay + probe.y) / 3;
  const l = Math.hypot(ax - bx, az - bz) || 1;
  const [ux, uz] = [(ax - bx) / l, (az - bz) / l];
  r.dir = wrap(r.dir + clamp(wrap(Math.atan2(ux, uz) - r.dir) * (1 - Math.exp(-14 * dt)), -4 * dt, 4 * dt));

  // Across the lane
  const pull = clamp((r.offWant - r.off) * 2.2, -1, 1) * sideways(r.v);
  r.offV += clamp(pull - r.offV, -14 * dt, 14 * dt);
  // Never into the player next to it
  if (view.own) {
    const [dx, dz] = [view.own.x - r.x, view.own.z - r.z];
    const side = dx * uz - dz * ux;
    if (Math.abs(dx * ux + dz * uz) < 5.2 && Math.abs(side) < 2.7 && side * r.offV > 0) r.offV = 0;
  }
  r.off += r.offV * dt;
  const left = Math.hypot(r.jump.x, r.jump.z);
  const keep = left > 0 ? Math.max(0, left - Math.min(left * 2 + 0.2, 4) * Math.min(1, r.v / 6) * dt) / left : 0;
  r.jump.x *= keep;
  r.jump.z *= keep;

  // Knocked aside, and back again
  const s = r.shove;
  if (s.vx || s.vz || s.x || s.z || s.turn) {
    const [nx, nz] = [s.x + s.vx * dt, s.z + s.vz * dt];
    if (hitsCityWall(x + uz * r.off + nx, z - ux * r.off + nz, r.yaw, r.width, r.length)) s.vx = s.vz = 0;
    else { s.x = nx; s.z = nz; }
    const fade = Math.exp(-3.2 * dt);
    s.vx *= fade; s.vz *= fade; s.spin *= fade;
    s.turn = wrap(s.turn + s.spin * dt);
    const back = Math.exp(-1.1 * dt * Math.min(1, r.v / 5));
    s.x *= back; s.z *= back; s.turn *= back;
    if (Math.abs(s.x) + Math.abs(s.z) + Math.abs(s.turn) + Math.abs(s.vx) + Math.abs(s.vz) < 0.02) s.x = s.z = s.turn = s.vx = s.vz = s.spin = 0;
  }

  // The harder the bend, the further the tail hangs out; it comes back slower than it goes
  const push = r.v * r.v * r.bend;
  const slide = r.v > 5 ? Math.sign(push) * clamp((Math.abs(push) - 3) * 0.12, 0, 0.72) : 0;
  r.slip += (slide - r.slip) * (1 - Math.exp(-(Math.abs(slide) > Math.abs(r.slip) ? 5 : 2.4) * dt));

  const [px, pz] = [r.x, r.z];
  r.x = x + uz * r.off + r.jump.x + s.x;
  r.z = z - ux * r.off + r.jump.z + s.z;
  r.y = y;
  if (dt > 0) { r.vx = (r.x - px) / dt; r.vz = (r.z - pz) / dt; }
  r.yaw = wrap(r.dir + Math.atan2(r.offV, Math.max(6, r.v)) + r.slip + s.turn);
}

/** Into a car of the traffic: that one flies off, ours loses speed */
function crash(r: Racer): void {
  cars.forEach((c) => {
    const [dx, dz] = [c.x - r.x, c.z - r.z];
    const d = Math.hypot(dx, dz);
    if (d > 8 || c.ghost || c.hit || c.scale < 1 || Math.abs(c.y - r.y) > 2) return;
    const [sin, cos] = [Math.sin(c.yaw), Math.cos(c.yaw)];
    const turned = Math.abs(Math.cos(c.yaw - r.yaw));
    const half = (r.length * turned + r.width * (1 - turned)) / 2;
    const wide = (r.width * turned + r.length * (1 - turned)) / 2;
    if (Math.abs(dx * sin + dz * cos) > (c.length / 2 + half) * 0.95 || Math.abs(dx * cos - dz * sin) > (c.width / 2 + wide) * 0.92) return;
    const closing = ((r.vx - c.vx) * dx + (r.vz - c.vz) * dz) / (d || 1);
    if (closing < 2) return;
    hitTraffic(c.id, closing, dx / d, dz / d, r.x, r.z);
    r.v *= 1 - Math.min(0.6, closing / 30);
    r.shove.vx -= (dx / d) * closing * 0.15;
    r.shove.vz -= (dz / d) * closing * 0.15;
  });
}

/** Once per frame, after the traffic */
export function stepRacers(view: PlayerView, delta: number): void {
  const dt = Math.min(delta, 0.05);
  now += dt;
  // A test is hard enough without them
  if (isInExam() || isExaminer()) { clearRacers(); quietUntil = Math.max(quietUntil, now + 60); return; }
  if (!racers.length) makeRacers();
  if (!routesReady()) return;
  const thinking = now >= nextThink;
  if (thinking) nextThink = now + 0.1;
  for (const r of racers) {
    if (!r.here) {
      if (now < r.backAt || now < nextSpawn || isOnSite(view.x, view.z)) continue;
      nextSpawn = now + 1.5;
      spawn(r, view);
      continue;
    }
    if (Math.hypot(r.x - view.x, r.z - view.z) > Math.max(view.fogFar, 220) + 60 || !isInWorld(r.x, r.z) || isOnSite(r.x, r.z)) { leave(r); continue; }
    // Nobody sees it there: it starts again somewhere else
    if (r.stuck && now - r.stuck > 15 && (r.x - view.x) * view.fx + (r.z - view.z) * view.fz < 0) { leave(r); continue; }
    if (thinking) { deal(r, view); think(r, view); }
    move(r, view, dt);
    crash(r);
  }
}
