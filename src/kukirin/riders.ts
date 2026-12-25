import { cars, type TrafficCar } from '../traffic/trafficSim';
import { indexAt, type Route } from '../traffic/routes';
import { showCityNotice } from '../city/cityNotice';
import { isCityBuilding } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { reportRunOver } from '../police/police';
import { getCarThreat, HIT_MIN_SPEED } from '../utils/carHitDetection';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { playKnockdownSound } from '../utils/knockdownAudio';
import { bakeFlight, launchSpeeds, type BakedFlight } from '../utils/knockdownSim';
import { localPlayerPose } from '../utils/playerPresence';
import { scooterWorth } from './cargo';
import { getScooter, setScooter } from './scooting';

/**
 * Scooter riders ("kukiriniarze") at the edge of the streets. Every player has their own, like the rats out of the
 * bins (city/BinRats.tsx): the room knows nothing about them. They keep to the routes of the traffic, turn up where
 * one of its cars is, and nobody but our own car can hit them.
 */
const MAX = 6;
const SPAWN_MS = 1500;
const [NEAREST, FARTHEST, GONE] = [70, 190, 280];
/** From the middle of the lane to the right (m) */
const EDGE = 1.75;
/** Faster streets are not for them (km/h) */
const LIMIT = 50;
/** Left lying for this long they go when nobody looks (ms) */
const LIE_MS = 180_000;
const OUT_OF_SIGHT = 60;
const RADIUS = 0.35;

export interface Fallen {
  /** performance.now() */
  at: number;
  /** null = taken away */
  rider: BakedFlight | null;
  scooter: BakedFlight | null;
  worth: number;
}
export interface Rider {
  id: number;
  route: Route;
  /** Point of the route passed, and metres from it */
  i: number;
  s: number;
  speed: number;
  /** How fast he goes right now: he stops for people */
  pace: number;
  phase: number;
  jacket: string;
  x: number; z: number; yaw: number;
  /** Above the floor of the hall, like getGroundY */
  y: number;
  fallen: Fallen | null;
}
export const riders: Rider[] = [];

const JACKETS = ['#e8b21d', '#2f6fb0', '#b93a3a', '#3b8f5a', '#7b4fa3', '#d9d9d9', '#2b2f36'];
const SAYINGS = [
  'Ja mam z tego magisterkę!', 'To była instalacja performatywna!', 'Baudrillard to przewidział!', 'Zniszczyłeś mój dyskurs!',
  'Hulajnoga to też tekst kultury!', 'Jutro bronię doktoratu!', 'Napiszę o tym esej!', 'Kukirin był na raty!',
];
const ROBBED = [
  'Własność to kradzież, ale nie moja!', 'Oddawaj, jadę na seminarium!', 'Zostało mi jeszcze 36 rat!', 'Opiszę to w przypisie!',
];
let seq = 0;
let nextSpawn = 0;
let said = -1;

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

function spawn(x: number, z: number): void {
  const near: TrafficCar[] = [];
  cars.forEach((c) => {
    const d = Math.hypot(c.x - x, c.z - z);
    if (d > NEAREST && d < FARTHEST && !c.hit) near.push(c);
  });
  if (!near.length) return;
  const { route, tau } = pick(near);
  const i = indexAt(route, ((tau % route.period) + route.period) % route.period);
  if (route.limit[i] > LIMIT || riders.some((r) => !r.fallen && Math.hypot(r.x - route.x[i], r.z - route.z[i]) < 25)) return;
  const r: Rider = {
    id: ++seq, route, i, s: 0, speed: 5.5 + Math.random() * 2.5, pace: 5.5, phase: Math.random() * 6, jacket: pick(JACKETS),
    x: route.x[i], z: route.z[i], y: 0, yaw: Math.atan2(route.x[i + 1] - route.x[i], route.z[i + 1] - route.z[i]), fallen: null,
  };
  ride(r, 0);
  if (!isCityBuilding(r.x, r.z)) riders.push(r);
}

/** Somebody on foot stands in the way: that is how one gets hold of a scooter */
function blocked(r: Rider): boolean {
  const p = localPlayerPose;
  if (p.mode !== 'walk' || getScooter()) return false;
  const [dx, dz, s, c] = [p.x - r.x, p.z - r.z, Math.sin(r.yaw), Math.cos(r.yaw)];
  const ahead = dx * s + dz * c;
  return ahead > 0 && ahead < 8 && Math.abs(dx * c - dz * s) < 2.2 && sameLevel(r);
}
/** Not on a street above or below ours */
const sameLevel = (r: Rider): boolean => Math.abs(r.y + HALL_ELEVATION - playerLevel.y) <= 2.5;

function ride(r: Rider, dt: number): void {
  const { route: t } = r;
  r.pace += ((blocked(r) ? 0 : r.speed) - r.pace) * (1 - Math.exp(-4 * dt));
  r.s += r.pace * dt;
  let len = Math.hypot(t.x[r.i + 1] - t.x[r.i], t.z[r.i + 1] - t.z[r.i]);
  while (r.s > len) {
    r.s -= len;
    // Closed: the last point is the first one again
    r.i = r.i + 2 < t.n ? r.i + 1 : 0;
    len = Math.max(0.05, Math.hypot(t.x[r.i + 1] - t.x[r.i], t.z[r.i + 1] - t.z[r.i]));
  }
  const [dx, dz] = [t.x[r.i + 1] - t.x[r.i], t.z[r.i + 1] - t.z[r.i]];
  const f = r.s / Math.max(0.05, len);
  const turn = Math.atan2(dx, dz) - r.yaw;
  r.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt));
  r.phase += dt;
  const off = EDGE + Math.sin(r.phase * 0.9) * 0.2;
  r.x = t.x[r.i] + dx * f - Math.cos(r.yaw) * off;
  r.z = t.z[r.i] + dz * f + Math.sin(r.yaw) * off;
  // The routes count from the yard of the hall, which is what getGroundY takes away again
  r.y = getGroundY(r.x, r.z, t.y[r.i] + (t.y[r.i + 1] - t.y[r.i]) * f - HALL_ELEVATION);
}

function hit(r: Rider, vx: number, vz: number, side: number, rotY: number): void {
  const speed = Math.hypot(vx, vz);
  const { horizontal, up } = launchSpeeds(speed);
  const dx = vx / speed + Math.cos(rotY) * side * 0.45;
  const dz = vz / speed - Math.sin(rotY) * side * 0.45;
  const l = Math.hypot(dx, dz) || 1;
  const fly = (k: number, lift: number): BakedFlight => bakeFlight({
    seed: (Math.random() * 0xffffffff) >>> 0, x: r.x, z: r.z, yaw: r.yaw, gate: false,
    vx: (dx / l) * horizontal * k, vz: (dz / l) * horizontal * k, vy: up * lift,
  });
  const rider = fly(1, 1);
  r.fallen = { at: performance.now(), rider, scooter: fly(0.7, 0.6), worth: scooterWorth(speed) };
  playKnockdownSound(r.x, r.z, horizontal, rider.landT);
  said = (said + 1 + Math.floor(Math.random() * (SAYINGS.length - 1))) % SAYINGS.length;
  showCityNotice(`Kukiriniarz: „${SAYINGS[said]}”`);
  reportRunOver();
}

function meetCar(r: Rider, carId: string): void {
  const t = getCarThreat(carId);
  if (!t || Math.hypot(t.vx, t.vz) < HIT_MIN_SPEED || Math.abs(r.x - t.x1) + Math.abs(r.z - t.z1) > 20) return;
  if (!sameLevel(r)) return;
  const steps = Math.ceil(Math.hypot(t.x1 - t.x0, t.z1 - t.z0) / 0.5) || 1;
  const [c, s] = [Math.cos(t.r1), Math.sin(t.r1)];
  for (let n = 1; n <= steps; n++) {
    const dx = r.x - (t.x0 + ((t.x1 - t.x0) * n) / steps);
    const dz = r.z - (t.z0 + ((t.z1 - t.z0) * n) / steps);
    const lx = dx * c - dz * s;
    if (Math.abs(lx) < t.hw + RADIUS && Math.abs(dx * s + dz * c) < t.hl + RADIUS) {
      hit(r, t.vx, t.vz, Math.max(-1, Math.min(1, lx / t.hw)), t.r1);
      return;
    }
  }
}

/** Once per frame. (x, z): the eye */
export function stepRiders(x: number, z: number, carId: string | null, dt: number): void {
  const now = performance.now();
  if (now > nextSpawn) {
    nextSpawn = now + SPAWN_MS;
    if (riders.reduce((n, r) => n + (r.fallen ? 0 : 1), 0) < MAX) spawn(x, z);
  }
  for (let n = riders.length - 1; n >= 0; n--) {
    const r = riders[n];
    const f = r.fallen;
    if (!f) {
      ride(r, dt);
      if (carId !== null) meetCar(r, carId);
    }
    const away = Math.hypot(r.x - x, r.z - z);
    if (away > GONE || (f && ((!f.rider && !f.scooter) || (now - f.at > LIE_MS && away > OUT_OF_SIGHT)))) riders.splice(n, 1);
  }
}
export const clearRiders = (): void => { riders.length = 0; };

export interface Find { rider: Rider; what: 'rider' | 'scooter' }
/** The nearest thing lying within reach of somebody on foot */
export function findNear(x: number, z: number, reach: number): Find | null {
  const now = performance.now();
  let best = reach;
  let found: Find | null = null;
  for (const r of riders) {
    if (!r.fallen) continue;
    for (const what of ['rider', 'scooter'] as const) {
      const body = r.fallen[what];
      if (!body || now - r.fallen.at < body.settleT * 1000) continue;
      const d = Math.hypot(body.restX - x, body.restZ - z);
      if (d < best) { best = d; found = { rider: r, what }; }
    }
  }
  return found;
}

/** The nearest scooter to take: from under its rider, or one that lies there */
export function findScooter(x: number, z: number, reach: number): Rider | null {
  const now = performance.now();
  let best = reach;
  let found: Rider | null = null;
  for (const r of riders) {
    const lying = r.fallen?.scooter;
    if (r.fallen && (!lying || now - r.fallen.at < lying.settleT * 1000)) continue;
    if (!sameLevel(r)) continue;
    const d = lying ? Math.hypot(lying.restX - x, lying.restZ - z) : Math.hypot(r.x - x, r.z - z);
    if (d < best) { best = d; found = r; }
  }
  return found;
}

/** Gets us onto it, standing at (x, z) */
export function takeScooter(r: Rider, x: number, z: number): void {
  if (r.fallen) r.fallen.scooter = null;
  else {
    // Pushed off, away from us
    const d = Math.hypot(r.x - x, r.z - z) || 1;
    const rider = bakeFlight({
      seed: (Math.random() * 0xffffffff) >>> 0, x: r.x, z: r.z, yaw: r.yaw, gate: false, vx: ((r.x - x) / d) * 2.5, vz: ((r.z - z) / d) * 2.5, vy: 2,
    });
    r.fallen = { at: performance.now(), rider, scooter: null, worth: scooterWorth(0) };
    playKnockdownSound(r.x, r.z, 2.5, rider.landT);
    showCityNotice(`Kukiriniarz: „${pick(ROBBED)}”`);
  }
  setScooter({ from: r, speed: 0, x, z, yaw: 0 });
}

/** Leaves it lying where we are */
export function getOffScooter(): void {
  const s = getScooter();
  if (!s) return;
  setScooter(null);
  const scooter = bakeFlight({ seed: ++seq, x: s.x, z: s.z, yaw: s.yaw + Math.PI, gate: false, vx: 0, vz: 0, vy: 0 });
  riders.push({
    ...s.from, id: ++seq, x: s.x, z: s.z, y: getGroundY(s.x, s.z),
    fallen: { at: performance.now(), rider: null, scooter, worth: s.from.fallen?.worth ?? scooterWorth(0) },
  });
}
