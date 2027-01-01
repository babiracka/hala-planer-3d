import { cityHeightAt } from '../city/cityWorld';
import { isPoliceOn } from '../police/policeSettings';
import { isPoliceModel, policeModel } from '../police/units';
import { routes, type Route } from '../traffic/routes';
import { COLORS, MODELS, pickModel } from '../traffic/trafficModels';
import { getGroundY, HALL_ELEVATION } from '../utils/geometry';
import { BODY_CENTER, bakeFlight, createFlightPose, launchSpeeds, sampleFlight, type BakedFlight } from '../utils/knockdownSim';
import { localPlayerPose } from '../utils/playerPresence';
import { railCalls } from './railway';
import { CLEAR, hash, LIFE, nearestSpot, streetCalls, type Call, type StreetKind } from './schedule';

/**
 * Accidents on the streets around the player: cars that run into each other, land on their roof or knock somebody
 * over, and the police that comes to it. Only to look at, there is nothing to do and nothing to earn.
 *
 * Every scene is a little film: where everything is follows from the seconds since its start (schedule.ts), so nothing
 * is sent and everybody sees the same. What stands at the roadside is solid; the traffic slows down and passes it.
 */
export interface SceneCar {
  id: string;
  model: number; color: number; width: number; length: number;
  x: number; z: number; y: number; yaw: number; pitch: number;
  /** Over on its side or roof (rad) */
  roll: number;
  vx: number; vz: number;
  hazard: boolean; braking: boolean;
  /** Police: lights on, and the sound with them */
  blue: boolean; siren: boolean;
  /** Slides with its wheels locked */
  locked: boolean;
  scale: number;
  dist: number;
  /** From the middle of the lane to the right (m) */
  right: number;
  /** The player was inside when it turned up: they get out first */
  ghost: boolean;
}
export interface ScenePerson { x: number; z: number; /** Middle of the body above the floor of the hall, as in a flight */ y: number; yaw: number; tumble: number; jacket: string; officer: boolean }
export interface SceneThing { x: number; z: number; /** Above the floor of the hall */ y: number; yaw: number; roll: number; size: number }

interface Place { d: number; right: number }
/** Metres along the lane from the scene, and to the right of its middle, at a time */
type Way = (t: number) => Place;
interface Actor { car: SceneCar; way: Way; /** In sight from, until (s) */ from: number; to: number; turn?: (t: number) => number; roll?: (t: number) => number; locked?: [number, number]; police?: boolean }

interface Scene {
  call: Call;
  path: Path;
  /** The moment it happens, and when the police stands there (s from the start) */
  crash: number;
  police: number;
  actors: Actor[];
  people: (t: number, out: ScenePerson[]) => void;
  flight: BakedFlight | null;
  scooter: BakedFlight | null;
  debris: SceneThing[];
  cones: Place[];
  /** Smokes until (s) */
  smoke: number;
}

export const sceneCars: SceneCar[] = [];
export const people: ScenePerson[] = [];
export const scooters: SceneThing[] = [];
export const debris: SceneThing[] = [];
export const cones: SceneThing[] = [];
export const puffs: SceneThing[] = [];
/** What goes on near the player, for the map */
let known: Call[] = [];
export const knownCalls = (): readonly Call[] => known;

const scenes = new Map<string, Scene>();
/** Would have popped up in the player's face: not for them */
const missed = new Set<string>();
const REPORTED = 2500;
const CRASH = 5;
/** From the middle of the lane to the roadside (m) */
const SIDE = 3;
const PARKED = 2.7;
const POLICE_V = 19;
const JACKETS = ['#e8b21d', '#2f6fb0', '#b93a3a', '#3b8f5a', '#7b4fa3', '#d9d9d9', '#2b2f36'];

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------------------
// The lane a scene is laid along
// ---------------------------------------------------------------------------

interface Path { d: number[]; x: number[]; z: number[]; y: number[] }
const [BACK, AHEAD] = [290, 260];
function pathOf(r: Route, i: number): Path {
  const p: Path = { d: [0], x: [r.x[i]], z: [r.z[i]], y: [r.y[i]] };
  const last = r.n - 1;
  for (let k = i, d = 0, n = 0; d > -BACK && n < last; n++) {
    const prev = (k - 1 + last) % last;
    d -= Math.hypot(r.x[k] - r.x[prev], r.z[k] - r.z[prev]);
    k = prev;
    p.d.unshift(d); p.x.unshift(r.x[k]); p.z.unshift(r.z[k]); p.y.unshift(r.y[k]);
  }
  for (let k = i, d = 0, n = 0; d < AHEAD && n < last; n++) {
    const next = (k + 1) % last;
    d += Math.hypot(r.x[next] - r.x[k], r.z[next] - r.z[k]);
    k = next;
    p.d.push(d); p.x.push(r.x[k]); p.z.push(r.z[k]); p.y.push(r.y[k]);
  }
  return p;
}
const spot = { x: 0, z: 0, y: 0, yaw: 0 };
function onPath(p: Path, d: number, right: number): typeof spot {
  let [lo, hi] = [0, p.d.length - 1];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.d[m] <= d) lo = m; else hi = m; }
  const f = (d - p.d[lo]) / (p.d[hi] - p.d[lo] || 1);
  const [dx, dz] = [p.x[hi] - p.x[lo], p.z[hi] - p.z[lo]];
  const l = Math.hypot(dx, dz) || 1;
  spot.x = p.x[lo] + dx * f - (dz / l) * right;
  spot.z = p.z[lo] + dz * f + (dx / l) * right;
  spot.y = p.y[lo] + (p.y[hi] - p.y[lo]) * f;
  spot.yaw = Math.atan2(dx, dz);
  return spot;
}

/** Drives at `v` and comes to a stop at `d`, at the time `at`, braking by `b` */
const stopsAt = (t: number, at: number, d: number, v: number, b: number): number => {
  if (t >= at) return d;
  const left = at - t;
  const braking = v / b;
  return left < braking ? d - (b * left * left) / 2 : d - (v * v) / (2 * b) - v * (left - braking);
};
/** Sets off at `at`: metres since */
const setsOff = (t: number, at: number): number => {
  const u = Math.max(0, t - at);
  return u < 6 ? u * u : 36 + 12 * (u - 6);
};

// ---------------------------------------------------------------------------
// The scenes
// ---------------------------------------------------------------------------

function carModel(seed: number): number {
  for (let k = 0; k < 12; k++) {
    const m = pickModel(hash(Math.floor(seed * 1e6), k), false);
    if (!isPoliceModel(m) && MODELS[m].length < 5) return m;
  }
  return 0;
}
function makeCar(id: string, model: number, color: number): SceneCar {
  const { width, length } = MODELS[model];
  return {
    id, model, color, width, length, x: 0, z: 0, y: NaN, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: 0, hazard: false, braking: false,
    blue: false, siren: false, locked: false, scale: 1, dist: 0, right: 0, ghost: false,
  };
}

function build(call: Call, clock: number): Scene {
  const path = pathOf(routes[call.route], call.i);
  const num = Math.floor(call.seed * 1e6);
  const rnd = (k: number): number => hash(num, k);
  const v = Math.min(15, Math.max(9, routes[call.route].v[call.i]));
  const scene: Scene = {
    call, path, crash: CRASH, police: 0, actors: [], people: () => {}, flight: null, scooter: null, debris: [], cones: [], smoke: 0,
  };
  const car = (n: number): SceneCar => makeCar(`incident:${call.id}:${n}`, carModel(rnd(n)), Math.floor(rnd(n + 10) * COLORS.length));
  /** Back into the lane and away, one after the other */
  const leaves = (way: Way, n: number): Way => (t) => {
    const p = way(Math.min(t, CLEAR));
    const gone = setsOff(t, CLEAR + n * 3);
    return { d: p.d + gone, right: p.right * (1 - smooth(gone / 22)) };
  };
  const straightens = (turn: (t: number) => number, n: number) => (t: number): number => turn(t) * (1 - smooth(setsOff(t, CLEAR + n * 3) / 9));
  /** How far a slide has got */
  const slid = (t: number): number => (t < CRASH ? 0 : 1 - Math.exp(-(t - CRASH) * 2.2));
  const standing: Array<Place & { face: number; from: number; jacket: number }> = [];
  let tail = 0;
  let calm = CLEAR;

  if (call.kind === 'bump') {
    const [a, b] = [car(0), car(1)];
    const hit = -(a.length + b.length) / 2;
    scene.actors.push(
      { car: a, from: 0, to: LIFE, locked: [CRASH - 2, CRASH + 2], turn: straightens((t) => -0.35 * slid(t), 0), way: leaves((t) => ({ d: stopsAt(t, CRASH - 0.3, 0, v, 7) + 4.5 * slid(t), right: SIDE * slid(t) }), 0) },
      { car: b, from: 0, to: LIFE, locked: [CRASH - 0.6, CRASH + 2], turn: straightens((t) => 0.28 * slid(t), 1), way: leaves((t) => ({ d: hit + v * Math.min(0, t - CRASH) + 1.5 * slid(t), right: SIDE * slid(t) }), 1) },
    );
    tail = hit + 1.5 - b.length / 2;
    scene.smoke = 70;
    standing.push({ d: 3, right: SIDE + 2.3, face: Math.PI, from: 14, jacket: 1 }, { d: 1.6, right: SIDE + 2.4, face: 0, from: 16, jacket: 2 });
  } else if (call.kind === 'roof') {
    const [a, b] = [car(0), car(1)];
    scene.actors.push(
      { car: a, from: 0, to: CLEAR, locked: [CRASH - 0.5, LIFE], turn: (t) => -0.45 * slid(t), roll: (t) => Math.PI * smooth((t - CRASH) / 1.3),
        way: (t) => ({ d: (v + 3) * Math.min(0, t - CRASH) + 15 * slid(t), right: (SIDE + 0.5) * slid(t) }) },
      // Somebody stops to help
      { car: b, from: 1, to: LIFE, way: leaves((t) => ({ d: stopsAt(t, CRASH + 7, 2, v, 4), right: PARKED * smooth((t - CRASH - 3) / 3.5) }), 0) },
    );
    tail = 2 - b.length / 2;
    scene.smoke = 110;
    standing.push({ d: 9, right: SIDE + 2.6, face: 0.3, from: 15, jacket: 3 }, { d: 10.5, right: SIDE + 3.1, face: Math.PI, from: 18, jacket: 4 });
  } else if (call.kind === 'runOver') {
    const a = car(0);
    const [hitV, edge] = [v * 0.8, 1.2];
    const stop = CRASH + hitV / 6;
    scene.actors.push({ car: a, from: 0, to: LIFE, locked: [CRASH - 0.3, stop], way: leaves((t) => ({ d: stopsAt(t, stop, (hitV * hitV) / 12, hitV, 6), right: PARKED * smooth((t - CRASH) / 2.5) }), 0) });
    tail = -1;
    standing.push({ d: (hitV * hitV) / 12 + a.length / 2 + 1, right: 3.2, face: 0, from: 12, jacket: 5 });
    // One on a scooter at the edge of the lane, or on foot across it
    const rides = rnd(20) < 0.6;
    const nose = a.length / 2 + 0.3;
    const before = (t: number): Place => (rides ? { d: nose + 5.5 * (t - CRASH), right: edge + 0.2 * Math.sin(t) } : { d: nose, right: 0.5 + 1.4 * (CRASH - t) });
    const at = onPath(path, nose, rides ? edge : 0.5);
    const [s, c] = [Math.sin(at.yaw), Math.cos(at.yaw)];
    const { horizontal, up } = launchSpeeds(hitV);
    const fly = (k: number, lift: number, n: number): BakedFlight => bakeFlight({
      seed: num + n, x: at.x, z: at.z, yaw: rides ? at.yaw : at.yaw + Math.PI / 2, gate: false,
      vx: (s * 0.9 - c * 0.42) * horizontal * k, vz: (c * 0.9 + s * 0.42) * horizontal * k, vy: up * lift,
    });
    scene.flight = fly(1, 1, 1);
    scene.scooter = rides ? fly(0.75, 0.6, 2) : null;
    const jacket = JACKETS[Math.floor(rnd(21) * JACKETS.length)];
    scene.people = (t, out) => {
      if (t > CLEAR - 1) return;
      const f = scene.flight!;
      if (t < CRASH) {
        const p = before(t);
        const o = onPath(path, p.d, p.right);
        const y = getGroundY(o.x, o.z, o.y - HALL_ELEVATION);
        out.push({ x: o.x, z: o.z, y: y + BODY_CENTER, yaw: rides ? o.yaw : o.yaw + Math.PI / 2, tumble: 0, jacket, officer: false });
        if (rides) scooters.push({ x: o.x, z: o.z, y: y + BODY_CENTER, yaw: o.yaw, roll: 0, size: 1 });
        return;
      }
      // Back on their feet once the police has had a look
      const up = scene.police + 14;
      sampleFlight(f, t < up ? Math.min(t - CRASH, f.settleT) : f.settleT + t - up, f.restX, f.restZ, 0, pose);
      out.push({ x: pose.x, z: pose.z, y: pose.y, yaw: pose.yaw + (t > CRASH + f.settleT && t < up ? Math.sin(t * 5) * 0.05 : 0), tumble: pose.tumble, jacket, officer: false });
    };
  } else {
    // The tram itself is where the timetable has it (transitSim.ts)
    scene.crash = 1;
    calm = call.end - call.start - 30;
    tail = 4;
    scene.smoke = 60;
    for (let k = 0; k < 5; k++) standing.push({ d: 3 + k * 1.3 + rnd(k + 40) * 0.5, right: SIDE + 1.6 + (k % 2) * 0.9, face: rnd(k + 50) * 6, from: 12 + k * 2, jacket: k });
  }

  if (isPoliceOn()) {
    scene.police = scene.crash + 24 + rnd(30) * 12;
    const cop = makeCar(`incident:${call.id}:p`, policeModel(rnd(31) < 0.35), 0);
    const park = tail - 6 - cop.length / 2;
    const { police } = scene;
    const way: Way = (t) => {
      const d = stopsAt(t, police, park, POLICE_V, 4);
      const p = { d, right: -1.3 + (PARKED + 1.3) * smooth(1 - (park - d) / 28) };
      const gone = setsOff(t, calm + 7);
      return { d: p.d + gone, right: p.right * (1 - smooth(gone / 22)) };
    };
    // Comes into sight where the lane begins
    let from = police;
    while (from > 0 && way(from - 0.25).d > -BACK + 15) from -= 0.25;
    scene.actors.push({ car: cop, from, to: calm + 30, police: true, way });
    for (let k = 0; k < 4; k++) scene.cones.push({ d: park - cop.length / 2 - 3 - k * 3, right: 1.3 + k * 0.45 });
    const ordinary = scene.people;
    scene.people = (t, out) => {
      ordinary(t, out);
      if (t < police + 3 || t > calm + 5) return;
      // One walks over to those involved, the other one stays at the cones and waves the traffic past
      const there = smooth((t - police - 3) / 9);
      const from = { d: park + cop.length / 2, right: PARKED + 1.6 };
      stand(path, { d: from.d + (tail + 3.5 - from.d) * there, right: from.right + (SIDE + 2.2 - from.right) * there }, there < 1 ? 0 : 0.5, '#d7f205', true, out);
      stand(path, { d: park - cop.length / 2 - 2, right: PARKED - 0.3 }, Math.PI, '#d7f205', true, out);
    };
  }
  const ordinary = scene.people;
  scene.people = (t, out) => {
    ordinary(t, out);
    for (const p of standing) if (t > p.from && t < calm - 1) stand(path, p, p.face, JACKETS[p.jacket % JACKETS.length], false, out);
  };
  if (call.kind !== 'rail') for (let k = 0; k < 14; k++) {
    const o = onPath(path, -3 + rnd(60 + k) * 9, -0.6 + rnd(80 + k) * 4);
    scene.debris.push({ x: o.x, z: o.z, y: getGroundY(o.x, o.z, o.y - HALL_ELEVATION), yaw: rnd(100 + k) * 6, roll: 0, size: 0.06 + rnd(120 + k) * 0.16 });
  }
  for (const a of scene.actors) a.car.ghost = clock - call.start > a.from + 1;
  return scene;
}
const pose = createFlightPose();

function stand(path: Path, p: Place, face: number, jacket: string, officer: boolean, out: ScenePerson[]): void {
  const o = onPath(path, p.d, p.right);
  out.push({ x: o.x, z: o.z, y: getGroundY(o.x, o.z, o.y - HALL_ELEVATION) + BODY_CENTER, yaw: o.yaw + face, tumble: 0, jacket, officer });
}

// ---------------------------------------------------------------------------
// Every frame
// ---------------------------------------------------------------------------

function move(a: Actor, path: Path, t: number, x: number, z: number): void {
  const c = a.car;
  const p = a.way(t);
  const q = a.way(t - 0.1);
  const o = onPath(path, p.d, p.right);
  const v = (p.d - q.d) / 0.1;
  const across = (p.right - q.right) / 0.1;
  const [s, k] = [Math.sin(o.yaw), Math.cos(o.yaw)];
  c.x = o.x;
  c.z = o.z;
  c.vx = s * v - k * across;
  c.vz = k * v + s * across;
  c.right = p.right;
  c.dist = Math.hypot(c.x - x, c.z - z);
  // It turns its nose where it goes, unless it slides
  c.yaw = wrap(o.yaw + (a.turn ? a.turn(t) : 0) - (v > 1 && !(a.turn && t < CRASH + 4) ? Math.atan2(across, Math.max(3, v)) : 0));
  const half = c.length * 0.3;
  const [fx, fz] = [Math.sin(c.yaw) * half, Math.cos(c.yaw) * half];
  const [yf, yr] = c.dist < 160 ? [cityHeightAt(c.x + fx, c.z + fz, o.y + 0.5), cityHeightAt(c.x - fx, c.z - fz, o.y + 0.5)] : [o.y, o.y];
  c.y = (yf + yr) / 2;
  c.pitch = -Math.atan2(yf - yr, half * 2);
  c.roll = a.roll ? a.roll(t) : 0;
  const stands = Math.abs(v) < 0.05;
  c.locked = a.locked !== undefined && t > a.locked[0] && t < a.locked[1];
  c.braking = c.locked || (!stands && v < (a.way(t - 0.2).d - a.way(t - 0.3).d) / 0.1 - 0.05);
  c.blue = a.police === true;
  c.siren = c.blue && !stands && t < CLEAR / 2;
  c.hazard = !a.police && t > CRASH && stands;
  c.scale = Math.max(0.001, Math.min(1, (t - a.from) * 3, (a.to - t) * 2));
}

/** Is the player on this stretch of the street, so that the cars would turn up around them? */
function playerOn(path: Path, d0: number, d1: number, x: number, z: number): boolean {
  for (let d = d0; d <= d1; d += 6) {
    const o = onPath(path, d, 0);
    if (Math.hypot(o.x - x, o.z - z) < 9) return true;
  }
  return false;
}

/** Once per frame, before the traffic moves. `quiet`: the streets have to be as everybody expects them now */
export function stepIncidents(clock: number, x: number, z: number, fogFar: number, quiet: boolean): void {
  for (const list of [sceneCars, people, scooters, debris, cones, puffs]) list.length = 0;
  if (quiet) { clearIncidents(); return; }
  if (clock >= nextLook || nextLook - clock > 2) {
    nextLook = clock + 0.5;
    known = [...streetCalls(x, z, REPORTED, clock), ...railCalls(x, z, REPORTED, clock), ...staged.filter((c) => clock < c.end)];
    for (const call of known) {
      if (scenes.has(call.id) || missed.has(call.id)) continue;
      const d = Math.hypot(call.x - x, call.z - z);
      if (d > fogFar + 120) continue;
      // From the beginning, or else out of sight
      const early = clock - call.start < 1 && !playerOn(pathOf(routes[call.route], call.i), -95, 25, x, z);
      if (early || d > Math.min(130, fogFar * 0.9) || call.kind === 'rail') scenes.set(call.id, build(call, clock));
      else if (clock - call.start < 2) missed.add(call.id);
    }
    scenes.forEach((s, id) => { if (clock > s.call.end || Math.hypot(s.call.x - x, s.call.z - z) > fogFar + 400) scenes.delete(id); });
    // Nothing to see there, so nothing on the map either
    known = known.filter((c) => !missed.has(c.id));
    if (missed.size > 100) missed.clear();
  }
  const me = localPlayerPose;
  scenes.forEach((s) => {
    const t = clock - s.call.start;
    for (const a of s.actors) {
      if (t < a.from || t > a.to) continue;
      move(a, s.path, t, x, z);
      if (a.car.ghost && Math.hypot(me.x - a.car.x, me.z - a.car.z) > a.car.length / 2 + 4) a.car.ghost = false;
      sceneCars.push(a.car);
    }
    s.people(t, people);
    if (s.scooter && t >= s.crash && t < CLEAR - 1) {
      const f = s.scooter;
      sampleFlight(f, Math.min(t - s.crash, f.settleT), f.restX, f.restZ, 0, pose);
      scooters.push({ x: pose.x, z: pose.z, y: pose.y, yaw: pose.yaw, roll: pose.tumble, size: 1 });
    }
    if (t > s.crash) debris.push(...s.debris);
    if (s.police && t > s.police + 8 && t < s.call.end - s.call.start - 28) for (const c of s.cones) {
      const o = onPath(s.path, c.d, c.right);
      cones.push({ x: o.x, z: o.z, y: getGroundY(o.x, o.z, o.y - HALL_ELEVATION), yaw: o.yaw, roll: 0, size: 1 });
    }
    if (t > s.crash && t < s.smoke) smoke(s, t);
  });
}
let nextLook = 0;

/** Out of the bonnet of the first car, thinner and thinner */
function smoke(s: Scene, t: number): void {
  const a = s.actors[0];
  const [x, z, y] = s.call.kind === 'rail' ? [s.call.x, s.call.z, getGroundY(s.call.x, s.call.z, s.path.y[s.path.d.indexOf(0)] - HALL_ELEVATION)]
    : [a.car.x + Math.sin(a.car.yaw) * a.car.length * 0.36, a.car.z + Math.cos(a.car.yaw) * a.car.length * 0.36, a.car.y - HALL_ELEVATION + 0.8];
  const left = clamp01((s.smoke - t) / 25);
  for (let k = 0; k < 9; k++) {
    const age = (t * 0.45 + k / 9) % 1;
    if (t - s.crash < age * 2.2) continue;
    puffs.push({ x: x + Math.sin(k * 2.4) * 0.25 + age * 0.9, z: z + Math.cos(k * 2.4) * 0.25, y: y + age * 2.8, yaw: k, roll: 0, size: (0.2 + age * 0.75) * left * Math.min(1, (1 - age) * 3) });
  }
}

export function clearIncidents(): void {
  for (const list of [sceneCars, people, scooters, debris, cones, puffs]) list.length = 0;
  scenes.clear();
  known = [];
  nextLook = 0;
}

// ---------------------------------------------------------------------------
// For the traffic and for whoever runs into it
// ---------------------------------------------------------------------------

/** Cars at the roadside are driven past; only those in the lane are in the way */
const inLane = (c: SceneCar): boolean => Math.abs(c.right) < 1.7;
export function forSceneCarsInLane(fn: (c: SceneCar) => void): void { for (const c of sceneCars) if (inLane(c)) fn(c); }
export function forSceneCarsNear(x: number, z: number, y: number, radius: number, fn: (c: SceneCar) => void): void {
  for (const c of sceneCars) if (c.scale === 1 && !c.ghost && Math.abs(c.x - x) < radius && Math.abs(c.z - z) < radius && !(Math.abs(c.y - y) > 2.2)) fn(c);
}
/** Is a car of the traffic inside one of a scene that drives in the lane? */
export function insideScene(x: number, z: number, y: number, width: number, length: number): boolean {
  return sceneCars.some((c) => {
    if (!inLane(c) || Math.abs(c.y - y) > 2.2) return false;
    const [dx, dz, s, k] = [x - c.x, z - c.z, Math.sin(c.yaw), Math.cos(c.yaw)];
    return Math.abs(dx * k - dz * s) < (width + c.width) / 2 - 0.3 && Math.abs(dx * s + dz * k) < (length + c.length) / 2 - 0.3;
  });
}

const PAST = 6.5;
/** What a car in the lane at (x, z), heading `yaw`, does because of a scene: metres to the left, and its highest speed */
export const aside = { left: 0, top: Infinity };
export function passScenes(x: number, z: number, yaw: number): typeof aside {
  aside.left = 0;
  aside.top = Infinity;
  const [s, k] = [Math.sin(yaw), Math.cos(yaw)];
  for (const c of sceneCars) {
    const [dx, dz] = [c.x - x, c.z - z];
    const ahead = dx * s + dz * k;
    if (ahead > 90 || ahead < -45) continue;
    const right = dz * s - dx * k;
    if (Math.abs(right) > 6) continue;
    if (c.siren) {
      // Lets the police through
      if (ahead < 8 && right > -4 && right < 2) aside.left -= smooth((ahead + 45) / 15) * (1 - smooth(ahead / 8));
      continue;
    }
    if (inLane(c) || right < 1.5 || right > 4.5) continue;
    const settled = smooth((c.right - 1.7) / 0.8);
    aside.left = Math.max(aside.left, 0.9 * settled * (1 - smooth((ahead - 10) / 22)) * smooth((ahead + 28) / 18));
    if (ahead > -4) aside.top = Math.min(aside.top, Math.sqrt(PAST * PAST + 5 * Math.max(0, ahead - 14)));
  }
  return aside;
}

// ---------------------------------------------------------------------------
// For trying things out
// ---------------------------------------------------------------------------

const staged: Call[] = [];
export function stage(kind: StreetKind, clock: number, x: number, z: number, least = 60): Call | null {
  const at = nearestSpot(x, z, least);
  if (!at) return null;
  const call: Call = { id: `t${Math.round(clock)}`, kind, start: clock + 0.3, end: clock + 0.3 + LIFE, seed: Math.random(), ...at };
  staged.push(call);
  nextLook = 0;
  return call;
}
