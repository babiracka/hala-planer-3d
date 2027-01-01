import { cityHeightAt } from '../city/cityWorld';
import { showCityNotice } from '../city/cityNotice';
import { playerLevel } from '../city/level';
import { WALK } from '../city/walks';
import { reportRunOver } from '../police/police';
import { walkAt } from '../traffic/signalPlan';
import { cars, inTheWay, trafficClock, WALKER_ID } from '../traffic/trafficSim';
import { vehicles as transit } from '../traffic/transitSim';
import { carMeets, getCarThreat } from '../utils/carHitDetection';
import { ENV } from '../utils/envState';
import { playKnockdownSound } from '../utils/knockdownAudio';
import { bakeFlight, launchSpeeds } from '../utils/knockdownSim';
import { localPlayerPose } from '../utils/playerPresence';
import { forPathsNear, isCrossing, isOpen, lightOf, otherEnd, type Path, type PathNode } from './paths';
import { walkers, type Walker } from './walkers';

/**
 * People on the pavements. Every player has their own, like the scooter riders (kukirin/riders.ts): the room knows nothing
 * about them. They wander along the network of paths.ts, wait at the kerb until the lights or the cars let them go, and
 * the traffic stops for those on a street. Only our own car can hit them; they fly, get up and walk on.
 */
const [NEAREST, FARTHEST, GONE] = [30, 190, 230];
/** In sight people only turn up from here on (m) */
const POP = 105;
const BEHIND = 60;
const SPAWN_S = 0.25;
/** Metres of pavement for each of them by day */
const ROOM = 38;
const RADIUS = 0.3;
/** How much they like to walk there */
const LIKED: Record<number, number> = { [WALK.foot]: 1, [WALK.path]: 0.25, [WALK.lane]: 0.3, [WALK.road]: 0.35, [WALK.zebra]: 0.9, [WALK.lights]: 0.9 };

const TOPS = ['#2b2f36', '#4a5568', '#7d2e35', '#31507a', '#3f6b52', '#c9b48a', '#8a8f98', '#d9d6cf', '#b5552a', '#5b4a78', '#c7902f', '#1f3a4d'];
const LEGS = ['#2c3a55', '#1d2026', '#3d4a63', '#6b5f4e', '#4b4f57', '#8a7f6a'];
const SKINS = ['#e9bd9f', '#e3b08f', '#d9a27f', '#b9805a', '#8a5a3c'];
const HAIRS = ['#2a1d14', '#4a3424', '#7a5a35', '#b08d52', '#8d8d8d', '#151515', '#7c3a1e'];
const UMBRELLAS = ['#1d1f24', '#1d1f24', '#26406b', '#a32f38', '#3d6b4f', '#d2a63c'];
export const BODIES = 3;
const SAYINGS = [
  'Jak jeździsz, łosiu?!', 'A pierwszeństwo to co?!', 'Ja tu tylko po bułki!', 'Gdzie masz oczy?!', 'Mam twoje numery!',
  'To się nagrało!', 'I po zakupach...', 'Nic mi nie jest, idę dalej.', 'Zadzwonię do szwagra, zobaczysz!', 'Chodnik jest dla ludzi!',
];

/** Somebody or something that drives, or stands in the way */
interface Mover { x: number; z: number; y: number; vx: number; vz: number; sin: number; cos: number; hw: number; hl: number; /** Brakes for people on a zebra */ kind: boolean }
const movers: Mover[] = [];

let seq = 0;
let nextSpawn = 0;
let said = -1;
let [lastX, lastZ] = [NaN, NaN];
/** Until then people may turn up in sight: we have just got here (s) */
let arriving = 0;

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const sameLevel = (a: number, b: number): boolean => Math.abs(a - b) <= 2.5;
const turnTo = (w: Walker, yaw: number, k: number): void => { w.yaw += Math.atan2(Math.sin(yaw - w.yaw), Math.cos(yaw - w.yaw)) * k; };

// ---------------------------------------------------------------------------
// How many, and where
// ---------------------------------------------------------------------------

/** 0-1 by the time of day and the weather */
function busy(): number {
  const h = ENV.hour;
  const day = h < 5 ? 0.06 : h < 8 ? 0.06 + ((h - 5) / 3) * 0.94 : h < 19 ? 1 : 1 - ((h - 19) / 5) * 0.94;
  return day * (1 - 0.5 * ENV.precip);
}

function spawn(x: number, z: number, fx: number, fz: number, limit: number): void {
  const near: Path[] = [];
  const upTo: number[] = [];
  let sum = 0;
  forPathsNear(x, z, FARTHEST, (p) => {
    if (isCrossing(p) || p.len < 1) return;
    near.push(p);
    upTo.push((sum += p.len * LIKED[p.kind]));
  });
  const missing = Math.min(limit, (sum / ROOM) * busy()) - walkers.length;
  for (let n = 0, tries = 0; n < missing && tries < 24; tries++) {
    const r = Math.random() * sum;
    const p = near[upTo.findIndex((v) => v >= r)];
    if (!p) return;
    const s = Math.random() * p.len;
    const [px, pz] = [p.a.x + ((p.b.x - p.a.x) * s) / p.len, p.a.z + ((p.b.z - p.a.z) * s) / p.len];
    const [dx, dz] = [px - x, pz - z];
    const d = Math.hypot(dx, dz);
    const hidden = d > POP || (d > BEHIND && dx * fx + dz * fz < 0) || arriving > 0;
    if (d < NEAREST || d > FARTHEST || !hidden || !isOpen(p)) continue;
    const there = Math.random() < 0.5;
    const speed = 1.1 + Math.random() * 0.55;
    const w: Walker = {
      id: ++seq, body: Math.floor(Math.random() * BODIES), top: pick(TOPS), legs: pick(LEGS), skin: pick(SKINS), hair: pick(HAIRS), umbrella: pick(UMBRELLAS),
      size: 0.92 + Math.random() * 0.13, path: p, to: there ? p.b : p.a, s: there ? s : p.len - s, side: Math.random() * 1.1 - 0.2, speed, pace: speed, phase: Math.random() * 6,
      x: px, z: pz, y: p.ya + ((p.yb - p.ya) * s) / p.len, yaw: 0, scale: arriving > 0 ? 1 : 0, pause: 0, waited: 0, next: null, crossing: false, yields: false, fallen: null,
    };
    aim(w);
    w.x = aimX;
    w.z = aimZ;
    w.yaw = aimYaw;
    walkers.push(w);
    n++;
  }
}

// ---------------------------------------------------------------------------
// Which way
// ---------------------------------------------------------------------------

/** Straight on rather than round the corner; null = nowhere but back */
function choose(w: Walker): Path | null {
  const at = w.to;
  const from = otherEnd(w.path, at);
  const [ux, uz] = [(at.x - from.x) / w.path.len, (at.z - from.z) / w.path.len];
  const ways: Path[] = [];
  const upTo: number[] = [];
  let sum = 0;
  for (const p of at.edges) {
    if (p === w.path || !isOpen(p)) continue;
    const far = otherEnd(p, at);
    // Ends in the middle of the street
    if (isCrossing(p) && far.edges.length < 2) continue;
    const straight = ((far.x - at.x) * ux + (far.z - at.z) * uz) / p.len;
    ways.push(p);
    upTo.push((sum += LIKED[p.kind] * (1.15 + straight) ** 2));
  }
  const r = Math.random() * sum;
  return ways[upTo.findIndex((v) => v >= r)] ?? null;
}

function turnBack(w: Walker): void {
  w.to = otherEnd(w.path, w.to);
  w.s = Math.max(0, w.path.len - w.s);
  w.next = null;
  w.waited = 0;
}

let [aimX, aimZ, aimYaw] = [0, 0, 0];
/** Where the walker should be by now: beside the middle of the path */
function aim(w: Walker): void {
  const { path: p, to } = w;
  const from = otherEnd(p, to);
  const [ux, uz] = [(to.x - from.x) / p.len, (to.z - from.z) / p.len];
  // At the edge of a lane, somewhere on a pavement
  let off = p.kind === WALK.lane ? p.half : w.side * Math.max(0.1, p.half - 0.25);
  const me = localPlayerPose;
  if (me.valid && me.mode === 'walk' && sameLevel(w.y, playerLevel.y)) {
    const [dx, dz] = [me.x - w.x, me.z - w.z];
    const [ahead, right] = [dx * ux + dz * uz, dz * ux - dx * uz];
    if (ahead > -0.4 && ahead < 3 && Math.abs(right) < 0.8) off += right > 0 ? -0.9 : 0.9;
  }
  aimX = from.x + ux * w.s - uz * off;
  aimZ = from.z + uz * w.s + ux * off;
  aimYaw = Math.atan2(ux, uz);
}

// ---------------------------------------------------------------------------
// Cars
// ---------------------------------------------------------------------------

function collectMovers(carId: string | null): void {
  movers.length = 0;
  for (const o of inTheWay()) if (o.id !== WALKER_ID) movers.push({ ...o, kind: true });
  cars.forEach((c) => { if (!c.ghost) movers.push({ x: c.x, z: c.z, y: c.y, vx: c.vx, vz: c.vz, sin: Math.sin(c.yaw), cos: Math.cos(c.yaw), hw: c.width / 2, hl: c.length / 2, kind: true }); });
  transit.forEach((v) => { for (const b of v.bodies) if (b.here) movers.push({ x: b.x, z: b.z, y: b.y, vx: b.vx, vz: b.vz, sin: Math.sin(b.yaw), cos: Math.cos(b.yaw), hw: b.width / 2, hl: b.length / 2, kind: false }); });
  // Without traffic nobody has listed our own
  const own = carId === null ? undefined : getCarThreat(carId);
  if (own) movers.push({ x: own.x1, z: own.z1, y: playerLevel.y, vx: own.vx, vz: own.vz, sin: Math.sin(own.r1), cos: Math.cos(own.r1), hw: own.hw, hl: own.hl, kind: true });
}

/** May one step off the kerb at `from`? */
function isClear(p: Path, from: PathNode, y: number, speed: number): boolean {
  const light = lightOf(p);
  if (light && walkAt(light.junction, light.group, trafficClock()) !== 1) return false;
  const to = otherEnd(p, from);
  const [ux, uz] = [(to.x - from.x) / p.len, (to.z - from.z) / p.len];
  const time = p.len / speed + 1;
  for (const m of movers) {
    const v = Math.hypot(m.vx, m.vz);
    if (v < 0.7 || !sameLevel(m.y, y)) continue;
    const [mx, mz] = [m.vx / v, m.vz / v];
    const across = mx * uz - mz * ux;
    if (Math.abs(across) < 0.2) continue;
    const [dx, dz] = [from.x - m.x, from.z - m.z];
    // Metres until it is there, and where along the crossing
    const far = (dx * uz - dz * ux) / across - m.hl;
    const where = (dx * mz - dz * mx) / across;
    if (far < -2 * m.hl - 0.5 || where < -2 || where > p.len + 2 || far / v > time) continue;
    // On a zebra whoever can still stop has to
    if (!(p.kind >= WALK.zebra && m.kind && far > (v * v) / 7 + 4)) return false;
  }
  return true;
}

/** Something stands right in front of us */
function isBlocked(w: Walker): boolean {
  const [x, z] = [w.x + Math.sin(aimYaw) * 0.7, w.z + Math.cos(aimYaw) * 0.7];
  for (const m of movers) {
    const [dx, dz] = [x - m.x, z - m.z];
    if (Math.abs(dx * m.cos - dz * m.sin) < m.hw + 0.25 && Math.abs(dx * m.sin + dz * m.cos) < m.hl + 0.25 && sameLevel(m.y, w.y)) return true;
  }
  return false;
}

/** Jumps out of the way of our car. True = busy with that */
function dodge(w: Walker, carId: string, dt: number): boolean {
  const t = getCarThreat(carId);
  if (!t || !sameLevel(w.y, playerLevel.y)) return false;
  const v = Math.hypot(t.vx, t.vz);
  if (v < 4) return false;
  const [ux, uz] = [t.vx / v, t.vz / v];
  const [dx, dz] = [w.x - t.x1, w.z - t.z1];
  const ahead = dx * ux + dz * uz;
  const right = dz * ux - dx * uz;
  if (ahead < 0 || ahead > t.hl + v * 0.9 || Math.abs(right) > t.hw + 0.7) return false;
  const s = right > 0 ? 1 : -1;
  w.x -= uz * s * 3.2 * dt;
  w.z += ux * s * 3.2 * dt;
  turnTo(w, Math.atan2(-uz * s, ux * s), 1 - Math.exp(-12 * dt));
  w.pace = 3.2;
  w.phase += 3.2 * 4.5 * dt;
  return true;
}

function meetCar(w: Walker, carId: string): void {
  if (!sameLevel(w.y, playerLevel.y)) return;
  const hit = carMeets(carId, w.x, w.z, RADIUS);
  if (!hit) return;
  const speed = Math.hypot(hit.vx, hit.vz);
  const { horizontal, up } = launchSpeeds(speed);
  const dx = hit.vx / speed + Math.cos(hit.rotY) * hit.side * 0.45;
  const dz = hit.vz / speed - Math.sin(hit.rotY) * hit.side * 0.45;
  const l = Math.hypot(dx, dz) || 1;
  const flight = bakeFlight({ seed: (Math.random() * 0xffffffff) >>> 0, x: w.x, z: w.z, yaw: w.yaw, gate: false, vx: (dx / l) * horizontal, vz: (dz / l) * horizontal, vy: up });
  playKnockdownSound(w.x, w.z, horizontal, flight.landT);
  w.fallen = { at: performance.now(), flight };
  w.x = flight.restX;
  w.z = flight.restZ;
  w.y = cityHeightAt(w.x, w.z, w.y);
  w.pace = 0;
  said = (said + 1 + Math.floor(Math.random() * (SAYINGS.length - 1))) % SAYINGS.length;
  showCityNotice(`Pieszy: „${SAYINGS[said]}”`);
  reportRunOver();
}

// ---------------------------------------------------------------------------
// Walking
// ---------------------------------------------------------------------------

function walk(w: Walker, dt: number): void {
  let want = w.speed;
  const left = w.path.len - w.s;
  if (left < 3 && !w.next) w.next = choose(w);
  aim(w);
  let face = aimYaw;
  w.pause = Math.max(0, w.pause - dt);
  if (w.pause > 0) want = 0;
  else if (w.next && isCrossing(w.next) && !isCrossing(w.path) && left < 0.3 + (w.id % 4) * 0.25) {
    // At the kerb, looking across
    if (isClear(w.next, w.to, w.y, w.speed)) w.waited = 0;
    else {
      want = 0;
      w.waited += dt;
      const far = otherEnd(w.next, w.to);
      face = Math.atan2(far.x - w.to.x, far.z - w.to.z);
      // Nobody lets us over: some other way then
      if (w.waited > 25 && !lightOf(w.next)) turnBack(w);
    }
  } else if (isBlocked(w)) {
    w.waited += dt;
    if (w.waited < 6) want = 0;
    if (!w.crossing && w.waited > 1) turnBack(w);
  } else w.waited = 0;
  w.yields = w.crossing && w.waited > 1.5;

  const k = 1 - Math.exp(-6 * dt);
  const [dx, dz] = [aimX - w.x, aimZ - w.z];
  const behind = Math.hypot(dx, dz);
  // After a fall or a jump aside first back to the path
  const go = behind > 1.5 ? 0 : want;
  w.s += go * dt;
  while (w.s >= w.path.len) {
    const next = w.next ?? choose(w);
    if (!next) { w.s = w.path.len; turnBack(w); break; }
    w.s -= w.path.len;
    w.path = next;
    w.to = otherEnd(next, w.to);
    w.next = null;
    if (!isCrossing(next) && Math.random() < 0.03) w.pause = 3 + Math.random() * 8;
  }
  w.crossing = isCrossing(w.path);
  const step = Math.min(behind, Math.min(behind * 4, 2.4) * dt);
  if (behind > 1e-4) {
    w.x += (dx / behind) * step;
    w.z += (dz / behind) * step;
  }
  const v = dt > 0 ? step / dt : 0;
  w.pace += (v - w.pace) * k;
  w.phase += w.pace * 4.5 * dt;
  turnTo(w, v > 0.4 ? Math.atan2(dx, dz) : face, k);
}

/** Once per frame. (x, z): the eye, (fx, fz): where it looks */
export function stepPedestrians(x: number, z: number, fx: number, fz: number, limit: number, carId: string | null, dt: number): void {
  if (!(Math.hypot(x - lastX, z - lastZ) < 60)) arriving = 6;
  else if (walkers.length) arriving -= dt;
  lastX = x;
  lastZ = z;
  nextSpawn -= dt;
  if (nextSpawn <= 0) { nextSpawn = SPAWN_S; spawn(x, z, fx, fz, limit); }
  collectMovers(carId);
  const now = performance.now();
  for (let i = walkers.length - 1; i >= 0; i--) {
    const w = walkers[i];
    const d = Math.hypot(w.x - x, w.z - z);
    if (d > GONE) { walkers.splice(i, 1); continue; }
    w.scale = Math.min(1, w.scale + dt * 2);
    if (w.fallen) {
      if (now - w.fallen.at > w.fallen.flight.duration * 1000) w.fallen = null;
      continue;
    }
    if (carId === null || !dodge(w, carId, dt)) walk(w, dt);
    const along = w.to === w.path.b ? w.s : w.path.len - w.s;
    const level = w.path.ya + ((w.path.yb - w.path.ya) * along) / w.path.len;
    const y = cityHeightAt(w.x, w.z, level);
    w.y = Math.abs(y - w.y) > 1 ? y : w.y + (y - w.y) * Math.min(1, dt * 12);
    if (carId !== null) meetCar(w, carId);
  }
}

export function clearPedestrians(): void {
  walkers.length = 0;
  movers.length = 0;
  lastX = NaN;
}
