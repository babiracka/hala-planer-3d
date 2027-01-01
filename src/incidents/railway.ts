import { lanesNear } from '../police/lanes';
import { routesReady } from '../traffic/routes';
import type { Service } from '../traffic/transitSim';
import { progressAt, trackAt, TRANSIT_SPEC, type Progress, type Timetable, type TrackPoint } from '../traffic/transitRoute';
import { hash, spacer, type Call } from './schedule';

/**
 * Trams and trains that jump the rails. Like their timetable it is worked out from the clock alone: one of them leaves
 * the rails at a certain place and time and blocks the tracks it lies on, the others queue up in front of it, and once
 * it is back on the rails all of them make up for the time they have lost.
 */
const CYCLE = 1800;
const SHARE = 0.4;
const APART = 1100;
/** How long it lies there, and how long putting it back takes (s) */
const LASTS = 200;
const LIFTING = 6;
/** Seconds from full speed to a stop: half before and half after the time in the timetable */
const SKID = 2;
const STOPPING = 5;
/** So much faster than the timetable until they are on time again */
const HURRY = 1.25;
const EASE = 5;
/** Left in front of the blocked stretch, and between two that wait (m) */
const CLEARANCE = 16;
const GAP = 4;
/** Sideways at the joints, from the front (m) */
const ZIGZAG = [2.7, 0.3, 1.5, 0, 0.9, 0, 0.4];

interface Hold { /** When it would be at its place in the queue */ at: number; /** When it may go on */ until: number; stopping: number }
export interface Derailed { start: number; end: number; /** 1 = to the left */ side: 1 | -1 }
interface Spot { n: number; service: number; s: number }
interface Plan { start: number; end: number; keys: number[]; call: Call }

let spots: Spot[] | null = null;
const holds = new Map<number, Hold[]>();
const derailed = new Map<number, Derailed[]>();
const plans: Plan[] = [];
/** Turns worked out up to this time */
let planned = NaN;
let nextLook = 0;

const point = (): TrackPoint => ({ x: 0, z: 0, y: 0, i: -1 });
const probe: Progress = { s: 0, v: 0, i: -1 };

/** When the front gets to `s` */
function timeAt(tt: Timetable, s: number): number {
  let [lo, hi] = [0, tt.total];
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    probe.i = -1;
    if (progressAt(tt, mid, probe).s < s) lo = mid; else hi = mid;
  }
  return lo;
}

function build(services: readonly Service[]): Spot[] {
  const out: Spot[] = [];
  const free = spacer(APART);
  const [a, b, c] = [point(), point(), point()];
  services.forEach(({ line, track, times }, service) => {
    const { length } = TRANSIT_SPEC[line.kind];
    for (let s = length + 300; s < track.length - 300; s += 90) {
      if (!trackAt(track, s, a) || !trackAt(track, s - 35, b) || !trackAt(track, s + 25, c)) continue;
      const [ux, uz, wx, wz] = [a.x - b.x, a.z - b.z, c.x - a.x, c.z - a.z];
      if ((ux * wx + uz * wz) / (Math.hypot(ux, uz) * Math.hypot(wx, wz) || 1) < 0.99) continue;
      probe.i = -1;
      if (progressAt(times, timeAt(times, s), probe).v < 7 || !free(a.x, a.z)) continue;
      out.push({ n: out.length, service, s });
    }
  });
  return out;
}

/** To which side it may go without lying on a street, and the lane the police comes along; null = not here */
function siteOf(at: TrackPoint, behind: TrackPoint): { side: 1 | -1; route: number; i: number } | null {
  const [dx, dz] = [at.x - behind.x, at.z - behind.z];
  const l = Math.hypot(dx, dz) || 1;
  const [lx, lz] = [dz / l, -dx / l];
  const lane = lanesNear(at.x, at.z, at.y, 40)[0];
  if (!lane) return null;
  for (const side of [1, -1] as const) {
    if ([0, -14].every((d) => !lanesNear(at.x + (dx / l) * d + lx * side * 1.6, at.z + (dz / l) * d + lz * side * 1.6, at.y, 3.9).length)) return { side, route: lane.route, i: lane.i };
  }
  return null;
}

const KEYS = 4096;
const keyOf = (services: readonly Service[], r: number, run: number): number => {
  const turn = services[r].line.rounds || KEYS;
  return r * KEYS + (((run % turn) + turn) % turn);
};

/** Puts one turn of a spot into the plan, unless something speaks against it */
function plan(spot: Spot, turn: number, from: number, services: readonly Service[], forced = false): boolean {
  const own = services[spot.service];
  const length = TRANSIT_SPEC[own.line.kind].length;
  const tau = timeAt(own.times, spot.s);
  const run = Math.ceil((from + (forced ? SKID + 1 : 30) - own.line.phase - tau) / own.line.headway);
  const at = own.line.phase + run * own.line.headway + tau;
  const [start, end] = [at - SKID * 0.6, at + LASTS];
  const key = keyOf(services, spot.service, run);
  const [front, behind] = [point(), point()];
  if (!trackAt(own.track, spot.s, front) || !trackAt(own.track, spot.s - 20, behind)) return false;
  const site = siteOf(front, behind);
  if (!site || lagAt(key, at).lag > 0.5) return false;

  const lying: TrackPoint[] = [];
  for (let d = 0; d <= length; d += 5) { const p = point(); if (trackAt(own.track, spot.s - d, p)) lying.push(p); }
  const mid = lying[lying.length >> 1];
  const queue: Array<{ r: number; run: number; at: number; s: number }> = [];
  for (let r = 0; r < services.length; r++) {
    const { line, track, times } = services[r];
    const long = TRANSIT_SPEC[line.kind].length;
    let first = -1;
    for (let i = 0; i <= track.n; i++) {
      const on = i < track.n && Math.hypot(track.x[i] - mid.x, track.z[i] - mid.z) < length && lying.some((p) => Math.hypot(p.x - track.x[i], p.z - track.z[i]) < 7.5 && Math.abs(p.y - track.y[i]) < 3);
      if (on && first < 0) first = i;
      if (on || first < 0) continue;
      const s = track.s[first] - CLEARANCE;
      const out = Math.min(times.s[times.s.length - 1], track.s[i - 1] + long + 5);
      first = -1;
      if (s < 250) return false;
      const [tin, tout] = [timeAt(times, s), timeAt(times, out)];
      const base = line.phase;
      for (let m = Math.ceil((start - base - tout) / line.headway) - 1; base + m * line.headway + tin <= end + 3; m++) {
        const k = keyOf(services, r, m);
        const [enter, leave] = [base + m * line.headway + tin, base + m * line.headway + tout];
        if (k === key || leave < start - 2) continue;
        // Right next to it at that moment, or itself late: some other time
        if (enter < start + 3 || lagAt(k, enter).lag > 0.5) return false;
        queue.push({ r, run: m, at: enter, s });
      }
    }
  }
  // One behind the other on every track that leads here
  queue.sort((a, b) => a.at - b.at);
  const tails: Array<{ x: number; z: number; back: number; n: number }> = [];
  const made: Array<[number, Hold]> = [];
  for (const q of queue) {
    const { line, track, times } = services[q.r];
    const p = point();
    trackAt(track, q.s, p);
    let tail = tails.find((t) => Math.hypot(t.x - p.x, t.z - p.z) < 6);
    if (!tail) { tail = { x: p.x, z: p.z, back: 0, n: 0 }; tails.push(tail); }
    const s = q.s - tail.back;
    if (s < 20) return false;
    made.push([keyOf(services, q.r, q.run), { at: line.phase + q.run * line.headway + timeAt(times, s), until: end + 3 + tail.n * 7, stopping: STOPPING }]);
    tail.back += TRANSIT_SPEC[line.kind].length + GAP;
    tail.n++;
  }
  made.push([key, { at, until: end, stopping: SKID }]);
  for (const [k, h] of made) holds.set(k, [...(holds.get(k) ?? []), h]);
  derailed.set(key, [...(derailed.get(key) ?? []), { start, end, side: site.side }]);
  plans.push({
    start, end, keys: made.map(([k]) => k),
    call: { id: `r${spot.n}:${turn}`, kind: 'rail', start, end: end + 30, seed: hash(spot.n + 31, turn), x: front.x, z: front.z, route: site.route, i: site.i },
  });
  return true;
}

/** Once per frame, before the trams move */
export function planRailway(clock: number, services: readonly Service[], ready: boolean): void {
  if (clock < nextLook && nextLook - clock < 2) return;
  nextLook = clock + 1;
  if (!ready || !routesReady()) return;
  spots ??= build(services);
  // Just arrived or the clock was set: also what still makes trams late now
  if (!(Math.abs(clock + 12 - planned) < 60)) { clearRailway(); planned = clock - CYCLE * 1.2; }
  const due: Array<{ spot: Spot; turn: number; from: number }> = [];
  const to = clock + 12;
  for (const spot of spots) {
    const phase = hash(spot.n + 500, -7) * CYCLE;
    for (let turn = Math.ceil((planned - phase) / CYCLE); turn * CYCLE + phase < to; turn++) {
      if (hash(spot.n + 500, turn) < SHARE) due.push({ spot, turn, from: turn * CYCLE + phase });
    }
  }
  planned = to;
  due.sort((a, b) => a.from - b.from).forEach((d) => plan(d.spot, d.turn, d.from, services));
  for (let i = plans.length - 1; i >= 0; i--) {
    // By now everybody is on time again
    if (clock < plans[i].end + LASTS * 5) continue;
    const old = clock - LASTS * 4;
    for (const k of plans[i].keys) {
      const [h, d] = [holds.get(k)?.filter((o) => o.until > old), derailed.get(k)?.filter((o) => o.end > old)];
      if (h?.length) holds.set(k, h); else holds.delete(k);
      if (d?.length) derailed.set(k, d); else derailed.delete(k);
    }
    plans.splice(i, 1);
  }
}

function clearRailway(): void { holds.clear(); derailed.clear(); plans.length = 0; planned = NaN; }

export const railCalls = (x: number, z: number, reach: number, clock: number): Call[] =>
  plans.filter(({ call: c }) => clock >= c.start && clock < c.end && Math.abs(c.x - x) < reach && Math.abs(c.z - z) < reach).map((p) => p.call);

const delay = { lag: 0, pace: 1 };
/** Seconds a vehicle is behind its timetable, and its speed as a part of the usual one */
export function lagAt(key: number, clock: number): { lag: number; pace: number } {
  delay.lag = 0;
  delay.pace = 1;
  for (const h of holds.get(key) ?? []) {
    const t = clock - h.at;
    const b = h.stopping;
    if (t <= -b) continue;
    const u = clock - h.until;
    // The last ones are let through before they have come to a stop
    const braked = Math.min(t, Math.max(-b, h.until - h.at));
    let [way, pace] = braked < b ? [-((b - braked) ** 2) / (4 * b), (b - braked) / (2 * b)] : [0, 0];
    if (u > 0) { way += u < EASE ? (HURRY * u * u) / (2 * EASE) : HURRY * (u - EASE / 2); pace = Math.max(pace, HURRY * Math.min(1, u / EASE)); }
    if (way >= t) continue;
    delay.lag += t - way;
    delay.pace = pace;
  }
  return delay;
}

const smooth = (v: number): number => { const k = Math.max(0, Math.min(1, v)); return k * k * (3 - 2 * k); };
/** How far off the rails (0 to 1), and to which side */
export function offRailsAt(key: number, clock: number): { k: number; side: number } | null {
  for (const d of derailed.get(key) ?? []) {
    if (clock <= d.start || clock >= d.end) continue;
    return { k: Math.min(smooth((clock - d.start) / (SKID * 1.5)), smooth((d.end - clock) / LIFTING)), side: d.side };
  }
  return null;
}
export const zigzag = (joint: number): number => ZIGZAG[joint] ?? 0;

/** For trying things out: the nearest place where one can derail soon */
export function derailNear(x: number, z: number, clock: number, services: readonly Service[]): Call | null {
  const p = point();
  const near = (spots ?? []).map((spot) => { trackAt(services[spot.service].track, spot.s, p); return { spot, d: Math.hypot(p.x - x, p.z - z) }; }).sort((a, b) => a.d - b.d);
  for (const { spot } of near.slice(0, 25)) if (plan(spot, Math.floor(clock), clock + 3, services, true)) return plans[plans.length - 1].call;
  return null;
}
/** Everything planned, for a look from the console */
export const railwayState = () => ({ spots, plans, holds });
