/**
 * Traffic lights: which one shows what at a given time, and how the traffic's timetable waits at them. All of it
 * follows from the room's clock, so everybody sees the same and nothing is sent. No dependencies: Node runs this file
 * too (scripts/city/build-signals.mjs, check-signals.mjs).
 *
 * Every junction goes round in CYCLE seconds. Its streets are split by direction into one to three groups that are
 * green one after the other; people on foot cross a street while another one has its turn.
 */
export const CYCLE = 80;
const YELLOW = 3;
const RED_YELLOW = 1;
/** Green of each group: from, to (s) */
const WINDOWS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0, 50]],
  [[0, 37], [43, 74]],
  [[0, 24], [30, 50], [56, 74]],
];
/** On foot across a street that has its crossing to itself */
const WALK_ALONE: readonly [number, number] = [56, 72];
const BLINK = 4;

export const RED = 0;
export const RED_AMBER = 1;
export const GREEN = 2;
export const AMBER = 3;

export interface Junction { x: number; z: number; groups: number; /** The first group turns green this late (s) */ offset: number }
/** Where cars wait: a point on the axis, the height, the direction of travel, half the width it is good for */
export interface StopLine { x: number; z: number; y: number; yaw: number; half: number; junction: number; group: number }
/** A post. `arm`: metres the light reaches over the street, 0 = on the post, -1 = for people on foot. +Z of it looks at those it is for */
export interface Head { x: number; z: number; y: number; yaw: number; arm: number; junction: number; group: number }
export interface SignalData { junctions: Junction[]; lines: StopLine[]; heads: Head[] }

/** The file: rows of numbers */
export interface SignalFile { junctions: number[][]; lines: number[][]; heads: number[][] }
/** Those of several cities as one, in this order */
export const joinSignals = (files: readonly SignalFile[]): SignalFile => {
  const all: SignalFile = { junctions: [], lines: [], heads: [] };
  for (const f of files) {
    const before = all.junctions.length;
    const moved = (row: number[]): number[] => row.map((v, i) => (i === 5 ? v + before : v));
    all.lines.push(...f.lines.map(moved));
    all.heads.push(...f.heads.map(moved));
    all.junctions.push(...f.junctions);
  }
  return all;
};
export const SIGNAL_FILES = ['signals-city.json', 'signals-poznan.json'] as const;
export const decodeSignals = (f: SignalFile): SignalData => ({
  junctions: f.junctions.map(([x, z, groups, offset]) => ({ x, z, groups, offset })),
  lines: f.lines.map(([x, z, y, yaw, half, junction, group]) => ({ x, z, y, yaw, half, junction, group })),
  heads: f.heads.map(([x, z, y, yaw, arm, junction, group]) => ({ x, z, y, yaw, arm, junction, group })),
});

const mod = (a: number, b: number): number => ((a % b) + b) % b;
const windowOf = (j: Junction, group: number): readonly [number, number] => WINDOWS[j.groups - 1][group];

export function lightAt(j: Junction, group: number, clock: number): number {
  const [from, to] = windowOf(j, group);
  const p = mod(clock - j.offset - from, CYCLE);
  if (p < to - from) return GREEN;
  if (p < to - from + YELLOW) return AMBER;
  return p >= CYCLE - RED_YELLOW ? RED_AMBER : RED;
}
/** For people crossing the streets of `group`: 0 red, 1 green, 2 green that blinks */
export function walkAt(j: Junction, group: number, clock: number): number {
  const [from, to] = j.groups === 1 ? WALK_ALONE : windowOf(j, (group + 1) % j.groups);
  const p = mod(clock - j.offset - from, CYCLE);
  return p >= to - from ? 0 : p >= to - from - BLINK ? 2 : 1;
}

// ---------------------------------------------------------------------------
// The timetable
// ---------------------------------------------------------------------------

/** What is needed of a route (routes.ts) */
interface Loop { n: number; x: Float32Array; z: Float32Array; y: Float32Array; left: Float32Array; v: Float32Array; t: Float64Array; period: number }

export interface Stop { /** Time on the route without lights where the middle of the first car waits (s) */ tau: number; junction: Junction; group: number }
interface Leg { /** First at the start of the route at this time of the cycle */ phase: number; lane: number; t: number[]; u: number[]; r: number[] }
/**
 * With lights, a route's cars come in GROUPS kinds, CYCLE / GROUPS seconds apart. All cars of one kind meet every light at the
 * same second of the cycle, so one timetable each is enough: `u` seconds of driving done after `t` seconds, at `r` times
 * the usual speed. All take the same whole number of cycles once round.
 */
export interface RoutePlan {
  start: number;
  cycles: number;
  lap: number;
  legs: Leg[];
  stops: Stop[];
  /** Time each kind passes every CHUNK-th point of the route */
  marks: Float64Array[];
}
const GROUPS = 8;
const GAP = 8.2;
/** Middle of the first car to the line (m) */
const BACK = 3.2;
const SLOW = 2.4;
const PULL = 1.7;
/** Seconds between two cars that come away from a light */
const HEADWAY = 1.9;

export type LineIndex = Map<number, StopLine[]>;
const CELL = 40;
const cellOf = (x: number, z: number): number => (Math.floor(x / CELL) + 2048) * 4096 + Math.floor(z / CELL) + 2048;
export function indexLines(lines: StopLine[]): LineIndex {
  const m: LineIndex = new Map();
  for (const l of lines) { const k = cellOf(l.x, l.z); const c = m.get(k); if (c) c.push(l); else m.set(k, [l]); }
  return m;
}

/** The stop lines a route passes, in order, by metres from its start */
function linesOn(r: Loop, len: Float64Array, index: LineIndex): Array<{ at: number; line: StopLine }> {
  const found: Array<{ at: number; line: StopLine }> = [];
  for (let i = 0; i < r.n - 1; i++) {
    const [ax, az] = [r.x[i], r.z[i]];
    const [dx, dz] = [r.x[i + 1] - ax, r.z[i + 1] - az];
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) continue;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of index.get(cellOf(ax + a * CELL, az + b * CELL)) ?? []) {
      const [ux, uz] = [Math.sin(s.yaw), Math.cos(s.yaw)];
      if (dx * ux + dz * uz < 0.75 * l) continue;
      const [p, q] = [(ax - s.x) * ux + (az - s.z) * uz, (r.x[i + 1] - s.x) * ux + (r.z[i + 1] - s.z) * uz];
      if (p > 0 || q <= 0) continue;
      const f = p / (p - q);
      if (Math.hypot(ax + dx * f - s.x, az + dz * f - s.z) > s.half + 1 || Math.abs(r.y[i] - s.y) > 3) continue;
      found.push({ at: len[i] + l * f, line: s });
    }
  }
  found.sort((a, b) => a.at - b.at);
  // Inside a junction nobody stops a second time
  return found.filter((f, i) => {
    for (let k = i - 1; k >= 0 && f.at - found[k].at < 60; k--) if (found[k].line.junction === f.line.junction || f.at - found[k].at < 14) return false;
    return true;
  });
}

interface Under { leg: Leg; late: number; end: number }
/** Slows down to `k` of the speed at `u`, stands there until `wait` seconds after it would have come by if `k` is 0, and drives on */
function roll(c: Under, u: number, brake: number, pull: number, k: number, wait = 0): void {
  const { t, u: us, r: rs } = c.leg;
  const now = c.late + u;
  const down = brake * (1 - k);
  const low = now + (down * (1 - k)) / 2;
  t.push(low - down); us.push(u - (down * (1 + k)) / 2); rs.push(1);
  t.push(low); us.push(u); rs.push(k);
  let go = low;
  if (k === 0) { go = Math.max(low, now + wait); t.push(go); us.push(u); rs.push(0); }
  const up = pull * (1 - k);
  c.end = u + (up * (1 + k)) / 2;
  t.push(go + up); us.push(c.end); rs.push(1);
  c.late = go + up - c.end;
}

export function planRoute(r: Loop, index: LineIndex, junctions: Junction[], seed: number, chunk: number): RoutePlan | null {
  const len = new Float64Array(r.n);
  for (let i = 1; i < r.n; i++) len[i] = len[i - 1] + Math.hypot(r.x[i] - r.x[i - 1], r.z[i] - r.z[i - 1]);
  const total = len[r.n - 1];
  /** Time and speed at a place */
  const at = (m: number): { tau: number; v: number; left: number } => {
    const s = mod(m, total);
    let [lo, hi] = [0, r.n - 1];
    while (hi - lo > 1) { const c = (lo + hi) >> 1; if (len[c] <= s) lo = c; else hi = c; }
    const [v0, v1, d] = [r.v[lo], r.v[lo + 1], s - len[lo]];
    const v = Math.sqrt(Math.max(1, v0 * v0 + ((v1 * v1 - v0 * v0) * d) / Math.max(1e-6, len[lo + 1] - len[lo])));
    return { tau: r.t[lo] + Math.min(r.t[lo + 1] - r.t[lo], (2 * d) / (v0 + v)), v, left: r.left[lo] };
  };
  const passed = linesOn(r, len, index);
  if (!passed.length) return null;
  const stops: Stop[] = passed.map(({ at: m, line }) => ({ tau: at(m - BACK).tau, junction: junctions[line.junction], group: line.group }));
  // The lap begins before the light that comes after the longest way without any: there is room to make up the full cycles
  let [first, room] = [0, 0];
  stops.forEach((s, i) => { const gap = mod(s.tau - stops[(i + stops.length - 1) % stops.length].tau, r.period) || r.period; if (gap > room) { room = gap; first = i; } });
  const start = mod(stops[first].tau - Math.min(25, room / 3), r.period);
  const uOf = (tau: number): number => mod(tau - start, r.period);
  const state = Array.from({ length: GROUPS }, (_, k) => {
    const h = Math.abs(Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453) % 1;
    const phase = ((k + h * 0.4) * CYCLE) / GROUPS;
    return { leg: { phase, lane: Math.floor(h * 977) % 5 < 2 ? 1 : 0, t: [0], u: [0], r: [1] } as Leg, late: 0, end: 0 };
  });
  for (let n = 0; n < stops.length; n++) {
    const p = passed[(first + n) % stops.length];
    const s = stops[(first + n) % stops.length];
    const [from, to] = windowOf(s.junction, s.group);
    const uLine = uOf(s.tau);
    // Seconds after green that everybody would get here; below 0 it is red. Those who find it red come first
    const coming = state
      .map((c) => { const a = mod(c.leg.phase + c.late + uLine - s.junction.offset - from, CYCLE); return { c, a: a > to - from + 1.5 ? a - CYCLE : a }; })
      .sort((a, b) => a.a - b.a);
    const queue = [0, 0];
    let last = -Infinity; // when the one before gets past, had it not slowed down since
    for (const { c, a } of coming) {
      const lane = at(p.at).left > 2 ? c.leg.lane : 0;
      const q = queue[lane];
      const spot = at(p.at - BACK - q * GAP);
      const u = Math.max(uOf(spot.tau) > uLine + 1 ? 0 : uOf(spot.tau), c.end + 0.3);
      const brake = Math.min(spot.v / SLOW, (u - c.end) * 1.9);
      const pull = spot.v / PULL;
      // Its turn to go; on green it only has to keep behind the one before
      const wait = Math.max(a < 0 || q ? 0.3 + q * 1.2 - a + (uLine - u) : 0, last + HEADWAY - a - pull / 2);
      if (a >= 0 && a >= last + HEADWAY) { last = a; continue; }
      if (wait <= 0) {
        // Off the gas for a moment is enough
        const late = last + HEADWAY - a;
        const k = Math.max(0.05, 1 - Math.sqrt((2 * late) / (brake + pull)));
        last = a + late;
        roll(c, u, brake, pull, k);
        continue;
      }
      queue[lane]++;
      // Down to this part of the speed; if the wait is short, rolling up to the light is enough
      const k = Math.max(0, 1 - Math.sqrt((2 * wait) / brake));
      const before = c.late;
      roll(c, u, brake, pull, k, wait);
      last = a + c.late - before;
    }
  }
  // The last light is behind everybody before they are held up
  const lastLine = uOf(stops[(first + stops.length - 1) % stops.length].tau) + 2;
  for (const c of state) c.end = Math.max(c.end, Math.min(lastLine, r.period - 1));
  const cycles = Math.ceil((Math.max(...state.map((c) => c.late)) + r.period) / CYCLE);
  const lap = cycles * CYCLE;
  for (const { leg, late, end } of state) {
    // What is missing to full cycles: a little slower on the last stretch
    const way = r.period - end;
    const time = lap - late - end;
    if (time - way > 0.01) {
      const e = Math.min(4, way / 4);
      const k = (way - e) / (time - e);
      const from = late + end;
      leg.t.push(from + 0.001, from + e, lap - e);
      leg.u.push(end + 0.001, end + (e * (1 + k)) / 2, r.period - (e * (1 + k)) / 2);
      leg.r.push(1, k, k);
    }
    leg.t.push(lap); leg.u.push(r.period); leg.r.push(1);
  }
  const legs = state.map((c) => c.leg);
  const marks = legs.map((leg) => {
    const m = new Float64Array(Math.ceil((r.n - 1) / chunk) + 1);
    for (let i = 0; i < m.length; i++) m[i] = timeOf(leg, uOf(r.t[Math.min(r.n - 1, i * chunk)]));
    return m;
  });
  return { start, cycles, lap, legs, stops: stops.sort((a, b) => a.tau - b.tau), marks };
}

/** Last index with a[i] <= v, at most n - 2 */
function before(a: number[], v: number): number {
  let [lo, hi] = [0, a.length - 1];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m; else hi = m; }
  return lo;
}
const doneAt = (leg: Leg, i: number, s: number): number => {
  const dt = leg.t[i + 1] - leg.t[i];
  return leg.u[i] + (dt > 0 ? s * (leg.r[i] + ((leg.r[i + 1] - leg.r[i]) * s) / dt / 2) : 0);
};
/** When `u` seconds of driving are done */
function timeOf(leg: Leg, u: number): number {
  const i = before(leg.u, u);
  let [lo, hi] = [0, leg.t[i + 1] - leg.t[i]];
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (doneAt(leg, i, m) < u) lo = m; else hi = m; }
  return leg.t[i] + lo;
}

export const planSlots = (p: RoutePlan): number => GROUPS * p.cycles;
export const planLane = (p: RoutePlan, slot: number): number => p.legs[slot % GROUPS].lane;

/** Where on the route (as time without lights) a car is meant to be, and how fast as a part of the usual speed */
export function planAt(p: RoutePlan, slot: number, period: number, clock: number, out: { tau: number; rate: number }): void {
  const leg = p.legs[slot % GROUPS];
  const time = mod(clock - leg.phase - Math.floor(slot / GROUPS) * CYCLE, p.lap);
  const i = before(leg.t, time);
  const dt = leg.t[i + 1] - leg.t[i];
  const s = time - leg.t[i];
  out.rate = dt > 0 ? leg.r[i] + ((leg.r[i + 1] - leg.r[i]) * s) / dt : leg.r[i + 1];
  out.tau = (p.start + doneAt(leg, i, s)) % period;
}

/** Calls `fn` with the slots that are now on the stretch between two marks */
export function slotsOn(p: RoutePlan, mark: number, clock: number, fn: (slot: number) => void): void {
  p.legs.forEach((leg, k) => {
    const from = p.marks[k][mark];
    const long = mod(p.marks[k][mark + 1] - from, p.lap) || p.lap;
    const base = clock - leg.phase;
    for (let time = from + mod(base - from, CYCLE); time < from + long; time += CYCLE) fn(k + GROUPS * mod(Math.round((base - time) / CYCLE), p.cycles));
  });
}
