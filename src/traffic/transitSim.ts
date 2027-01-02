import { assetUrl } from '../utils/assetUrl';
import { cityHeightAt } from '../city/cityWorld';
import { playerLevel } from '../city/level';
import { lagAt, offRailsAt, planRailway, zigzag } from '../incidents/railway';
import { FREIGHT_COLORS, trainOf, type Section, type Train } from './transitModels';
import { decodeTransit, PT, progressAt, timetableOf, trackAt, trackOf, TRANSIT_SPEC, type Progress, type Timetable, type TrackPoint, type TransitKind, type TransitLine, type TransitTrack } from './transitRoute';

/**
 * Trams and trains around the player. They run strictly to their timetable (transitRoute.ts) and give way to nobody:
 * nothing about them is ever sent, and every player in a room sees them in the same place. Now and then one jumps the
 * rails and holds up the others; that, too, follows from the clock (incidents/railway.ts).
 */
export interface Service { line: TransitLine; track: TransitTrack; times: Timetable; /** Vehicles under way at the same time */ count: number }

/** One car of a tram or train: a box that hits cars and people */
export interface TransitBody {
  id: string;
  part: number;
  back: boolean;
  /** Number in FREIGHT_COLORS, -1 = in its own paint */
  color: number;
  width: number;
  length: number;
  /** Middle, height of the rails above the yard of the hall, heading of travel, tilt */
  x: number; z: number; y: number; yaw: number; pitch: number; roll: number;
  vx: number; vz: number;
  dist: number;
  /** On the map: a train comes in and leaves car by car */
  here: boolean;
}
export interface TransitVehicle {
  key: number;
  kind: TransitKind;
  service: Service;
  lamp: Train['lamp'];
  tau: number;
  at: Progress;
  bodies: TransitBody[];
  dist: number;
  seen: number;
  /** Place on the track of every joint between the cars, for a quick look-up */
  ends: TrackPoint[];
}

export const vehicles = new Map<number, TransitVehicle>();
const services: Service[] = [];
let requested = false;
let complete = false;
let rails: Float32Array[] | null = null;
let stamp = 0;
let nextScan = 0;
const KEYS = 4096;

export function loadTransit(): void {
  if (requested) return;
  requested = true;
  // Wrocław first: a vehicle's number contains that of its line
  Promise.all(['transit-city.bin', 'transit-poznan.bin'].map((f) => fetch(assetUrl(f)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })))
    .then((files) => {
      const cities = files.map(decodeTransit);
      rails = cities.flatMap((c) => c.chains);
      const todo = cities.flatMap(({ chains, lines }) => lines.map((line) => ({ chains, line })));
      const next = () => {
        const one = todo.shift();
        if (!one) { complete = true; return; }
        const { chains, line } = one;
        const track = trackOf(chains, line);
        const times = timetableOf(track, line.kind, line.stops, line.rounds * line.headway);
        services.push({ line, track, times, count: line.rounds || Math.ceil(times.total / line.headway) });
        window.setTimeout(next, 30);
      };
      next();
    })
    .catch(() => window.setTimeout(() => { requested = false; }, 10_000));
}

/** All that runs to a timetable, near or far */
export const transitServices = (): readonly Service[] => services;
export const hasRails = (): boolean => rails !== null;

/** Stretches of track that come within `r` of a point, as x, z, x, z */
export function railsNear(x: number, z: number, r: number): number[][] {
  const out: number[][] = [];
  for (const c of rails ?? []) {
    for (let i = 0; i + PT < c.length; i += PT) {
      const s = [c[i], c[i + 1], c[i + PT], c[i + PT + 1]];
      if (railDistance(s, x, z) < r) out.push(s);
    }
  }
  return out;
}
export function railDistance([ax, az, bx, bz]: number[], x: number, z: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

const probe: Progress = { s: 0, v: 0, i: 0 };
const spot: TrackPoint = { x: 0, z: 0, y: 0, i: 0 };

function makeVehicle(service: Service, key: number): TransitVehicle {
  const { kind } = service.line;
  const { width, sections, lamp } = trainOf(kind, Math.floor(key / KEYS), key % KEYS);
  return {
    key, kind, service, lamp, tau: 0, at: { s: 0, v: 0, i: 0 }, dist: 0, seen: 0,
    ends: Array.from({ length: sections.length + 1 }, () => ({ x: 0, z: 0, y: 0, i: 0 })),
    bodies: sections.map((s: Section, i) => ({
      id: `rail:${key}:${i}`, part: s.part, back: s.back, color: kind === 'freight' && i ? (key * 7 + i * 5) % FREIGHT_COLORS.length : -1,
      width, length: s.length, x: 0, z: 0, y: NaN, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: 0, dist: Infinity, here: false,
    })),
  };
}

const before: TrackPoint = { x: 0, z: 0, y: 0, i: 0 };
const after: TrackPoint = { x: 0, z: 0, y: 0, i: 0 };
/** In a bend the joints of a tram hang out over the rails, so that its bogies, nearer the middle of each car, stay on them */
function swingOut(track: TransitTrack, s: number, half: number, p: TrackPoint): void {
  before.i = after.i = p.i;
  if (!trackAt(track, s - half, before) || !trackAt(track, s + half, after)) return;
  p.x += (p.x - (before.x + after.x) / 2) * 0.8;
  p.z += (p.z - (before.z + after.z) / 2) * 0.8;
}

/** Cars bend at their joints, and both ends of each stand on the rails */
function place(v: TransitVehicle, x: number, z: number, clock: number): void {
  const { track } = v.service;
  const off = offRailsAt(v.key, clock);
  let s = v.at.s;
  let ok = trackAt(track, s, v.ends[0]);
  const tram = v.kind === 'tram';
  if (tram) swingOut(track, s, v.bodies[0].length / 2, v.ends[0]);
  v.dist = Infinity;
  for (let i = 0; i < v.bodies.length; i++) {
    const b = v.bodies[i];
    const [p, q] = [v.ends[i], v.ends[i + 1]];
    s -= b.length;
    q.i = p.i;
    const more = trackAt(track, s, q);
    if (tram) swingOut(track, s, b.length / 2, q);
    b.here = ok && more;
    ok = more;
    if (!b.here) continue;
    b.x = (p.x + q.x) / 2;
    b.z = (p.z + q.z) / 2;
    b.dist = Math.hypot(b.x - x, b.z - z);
    v.dist = Math.min(v.dist, b.dist);
    let [dx, dz] = [p.x - q.x, p.z - q.z];
    const l = Math.hypot(dx, dz) || 1;
    b.roll = 0;
    if (off) {
      const [front, rear] = [zigzag(i) * off.k * off.side, zigzag(i + 1) * off.k * off.side];
      const [lx, lz] = [dz / l, -dx / l];
      b.x += (lx * (front + rear)) / 2;
      b.z += (lz * (front + rear)) / 2;
      dx += lx * (front - rear);
      dz += lz * (front - rear);
      b.roll = -0.03 * (front + rear);
    }
    // Close by, the ground the wheels are seen on
    const [yp, yq] = b.dist < 160 ? [groundAt(p), groundAt(q)] : [p.y, q.y];
    b.y = (yp + yq) / 2;
    b.yaw = Math.atan2(dx, dz);
    b.pitch = -Math.atan2(yp - yq, l);
    b.vx = (dx / l) * v.at.v;
    b.vz = (dz / l) * v.at.v;
  }
}
function groundAt(p: TrackPoint): number {
  const y = cityHeightAt(p.x, p.z, p.y);
  return Math.abs(y - p.y) < 0.9 ? y : p.y;
}

/** A late one on a closed route may not have finished its last round yet */
function delayed(tau: number, lag: number, line: TransitLine): number {
  return tau - lag < 0 && line.rounds ? tau - lag + line.rounds * line.headway : tau - lag;
}

/** Once per frame. `clock`: that of the traffic; `sparse`: every other vehicle only */
export function stepTransit(clock: number, x: number, z: number, reach: number, sparse: boolean): void {
  planRailway(clock, services, complete);
  const scan = clock >= nextScan || nextScan - clock > 1;
  if (scan) { nextScan = clock + 0.4; stamp++; }
  if (scan) {
    for (let r = 0; r < services.length; r++) {
      const { line, track, times, count } = services[r];
      const n = Math.floor((clock - line.phase) / line.headway);
      const base = clock - line.phase - n * line.headway;
      for (let k = 0; k < count; k++) {
        const tau = base + k * line.headway;
        const turn = line.rounds || KEYS;
        const id = (((n - k) % turn) + turn) % turn;
        if (tau > times.total || (sparse && id % 2)) continue;
        const key = r * KEYS + id;
        probe.i = -1;
        progressAt(times, delayed(tau, lagAt(key, clock).lag, line), probe);
        spot.i = -1;
        const half = TRANSIT_SPEC[line.kind].length / 2;
        trackAt(track, line.rounds ? probe.s - half : Math.max(0, Math.min(track.length, probe.s - half)), spot);
        if (Math.hypot(spot.x - x, spot.z - z) > reach + half + 30) continue;
        let v = vehicles.get(key);
        if (!v) { v = makeVehicle(services[r], key); vehicles.set(key, v); }
        v.seen = stamp;
      }
    }
    vehicles.forEach((v) => { if (v.seen !== stamp) vehicles.delete(v.key); });
  }
  vehicles.forEach((v) => {
    const { line } = v.service;
    const id = v.key % KEYS;
    const whole = (line.rounds || KEYS) * line.headway;
    v.tau = (((clock - line.phase - id * line.headway) % whole) + whole) % whole;
    const { lag, pace } = lagAt(v.key, clock);
    progressAt(v.service.times, delayed(v.tau, lag, line), v.at);
    v.at.v *= pace;
    place(v, x, z, clock);
  });
}

export function clearTransit(): void { vehicles.clear(); nextScan = 0; }

/** Calls `fn` with the cars that reach within `radius` of a point, on the player's own level */
export function forTransitNear(x: number, z: number, radius: number, fn: (b: TransitBody) => void): void {
  vehicles.forEach((v) => {
    for (const b of v.bodies) {
      const r = radius + b.length / 2;
      if (b.here && Math.abs(b.x - x) < r && Math.abs(b.z - z) < r && !(Math.abs(b.y - playerLevel.y) > 2.2)) fn(b);
    }
  });
}

/** Is a car of the street traffic inside a tram or train? */
export function insideTransit(x: number, z: number, y: number, width: number, length: number, yaw: number): boolean {
  let hit = false;
  vehicles.forEach((v) => {
    if (hit) return;
    for (const b of v.bodies) {
      if (!b.here || Math.abs(b.y - y) > 2.2) continue;
      const [dx, dz] = [x - b.x, z - b.z];
      if (Math.abs(dx) + Math.abs(dz) > b.length + 8) continue;
      const [sin, cos] = [Math.sin(b.yaw), Math.cos(b.yaw)];
      const [across, along] = [Math.abs(Math.sin(yaw - b.yaw)), Math.abs(Math.cos(yaw - b.yaw))];
      const [side, lon] = [(across * length + along * width) / 2, (along * length + across * width) / 2];
      if (Math.abs(dx * cos - dz * sin) < b.width / 2 + side - 0.15 && Math.abs(dx * sin + dz * cos) < b.length / 2 + lon) { hit = true; return; }
    }
  });
  return hit;
}

const ahead: TrackPoint = { x: 0, z: 0, y: 0, i: 0 };
/** Metres of free track in front, up to `max`, by a test for something standing at a point */
export function freeTrack(v: TransitVehicle, max: number, blocked: (x: number, z: number, y: number) => boolean): number {
  ahead.i = v.ends[0].i;
  for (let d = 2; d < max; d += 2.5) {
    if (!trackAt(v.service.track, v.at.s + d, ahead)) return max;
    if (blocked(ahead.x, ahead.z, ahead.y)) return d;
  }
  return max;
}
