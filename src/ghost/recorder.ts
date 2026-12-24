import { subscribeZoneView, getZoneView } from '../speedzone/zoneStore';
import { getKartTimer, subscribeKartTimer } from '../utils/kartTimer';
import { subscribePoznanTimer } from '../utils/poznanTimer';
import { subscribeTrackTimer } from '../utils/trackTimer';
import type { GhostPath } from './path';
import { getPlace } from './places';

/**
 * Records every timed run while it lasts. The clocks that exist already say when one begins and ends; anything else
 * (a rally stage) may call `beginRun`, `finishRun` and `dropRun` itself.
 */

/** `wall`: real time, like the lap clocks. `game`: the time of the car's physics, like the average speed checks */
type Clock = 'wall' | 'game';
type Spot = { x: number; z: number; rotY: number };

export interface LiveRun {
  place: string;
  clock: Clock;
  /** Time since the start (ms) */
  elapsed: number;
  /** `performance.now()` at the start */
  since: number;
  start: Spot;
  path: GhostPath;
}
export interface FinishedRun { place: string; timeMs: number; start: Spot; path: GhostPath }

const SAMPLE_MS = 80;
/** Nobody sends a longer run than this (ms) */
const LONGEST_MS = 20 * 60_000;
/** Further in one frame is not driving but a teleport, however near: a frame moves a car by 0.05 s at most (m) */
const JUMP = 12;
/** The way before the start line: a point every so many metres, and how many of them */
const TRAIL_STEP = 4;
const TRAIL_POINTS = 80;

let live: LiveRun | null = null;
let trail: Spot[] = [];
let last: Spot | null = null;
/** The clocks tick inside the frame, before the recorder knows where the car has got to */
let events: Array<{ kind: 'begin'; place: string; clock: Clock } | { kind: 'finish'; timeMs: number } | { kind: 'drop' }> = [];

export const getLiveRun = (): LiveRun | null => live;
export function beginRun(place: string, clock: Clock): void { events.push({ kind: 'begin', place, clock }); }
export function finishRun(timeMs: number): void { events.push({ kind: 'finish', timeMs }); }
export function dropRun(): void { events.push({ kind: 'drop' }); }

function add(run: LiveRun, t: number, at: Spot): void {
  const { path } = run;
  path.t.push(t);
  path.x.push(at.x);
  path.z.push(at.z);
  path.rotY.push(at.rotY);
}

/** Where the car was `back` metres ago, pointing the way it went */
function before(back: number, here: Spot): Spot {
  const i = Math.max(0, trail.length - 1 - Math.round(back / TRAIL_STEP));
  const [a, b] = [trail[i], trail[i + 1]];
  if (!a) return here;
  return b ? { x: a.x, z: a.z, rotY: Math.atan2(b.x - a.x, b.z - a.z) } : a;
}

/** Every frame, after the clocks. `at` null: not driving. `dt` in seconds of the car's physics */
export function stepRecorder(at: Spot | null, dt: number, now: number, onFinish: (run: FinishedRun) => void): void {
  if (!at || (last && Math.hypot(at.x - last.x, at.z - last.z) > JUMP)) {
    trail = [];
    live = null;
    last = null;
    if (!at) { events = []; return; }
  }
  last = { ...at };
  const tip = trail[trail.length - 1];
  if (!tip || Math.hypot(at.x - tip.x, at.z - tip.z) >= TRAIL_STEP) {
    trail.push(last);
    if (trail.length > TRAIL_POINTS) trail.shift();
  }
  if (live) live.elapsed = live.clock === 'wall' ? now - live.since : live.elapsed + dt * 1000;

  const todo = events;
  events = [];
  for (const e of todo) {
    if (e.kind === 'begin') {
      const place = getPlace(e.place);
      live = place ? { place: e.place, clock: e.clock, elapsed: 0, since: now, start: place.start ?? before(place.runUp, last), path: { t: [], x: [], z: [], rotY: [] } } : null;
    } else if (e.kind === 'finish' && live) {
      const { path, place, start } = live;
      while (path.t.length && path.t[path.t.length - 1] >= e.timeMs) for (const list of [path.t, path.x, path.z, path.rotY]) list.pop();
      add(live, e.timeMs, last);
      if (path.t.length > 2) onFinish({ place, timeMs: e.timeMs, start, path });
      live = null;
    } else live = null;
  }
  if (!live) return;
  if (live.elapsed > LONGEST_MS) { live = null; return; }
  const { t } = live.path;
  if (!t.length || live.elapsed - t[t.length - 1] >= SAMPLE_MS) add(live, live.elapsed, last);
}

interface LapClock { phase: string; lap: number; currentLapMs: number; lastLapMs: number | null }

/** Turns what a lap clock shows into beginnings and ends of laps */
function lapWatcher(): (place: string | null, now: LapClock) => void {
  let place: string | null = null;
  let running = false;
  let lap = 0;
  let shown = 0;
  return (at, c) => {
    const runs = at !== null && c.phase === 'running';
    const began = runs && (!running || place !== at || c.lap !== lap || c.currentLapMs < shown);
    if (began) {
      if (running && place === at && c.lap > lap && c.lastLapMs !== null) finishRun(Math.round(c.lastLapMs));
      beginRun(at, 'wall');
    } else if (!runs && running) dropRun();
    // The line was crossed between two frames: set our clock by theirs
    else if (runs && live && live.place === at && c.currentLapMs !== shown) live.since = performance.now() - c.currentLapMs;
    place = at;
    running = runs;
    lap = c.lap;
    shown = c.currentLapMs;
  };
}

/** Listens to every clock of the game. Returns the way to stop */
export function watchClocks(): () => void {
  const [krzywa, poznan, kart] = [lapWatcher(), lapWatcher(), lapWatcher()];
  let zone: number | null = null;
  const stops = [
    subscribeTrackTimer((s) => krzywa('krzywa', s)),
    subscribePoznanTimer((s) => poznan('poznan', s)),
    subscribeKartTimer(() => { const s = getKartTimer(); kart(s.track, s); }),
    subscribeZoneView(() => {
      const { run, result } = getZoneView();
      const now = run ? run.zone : null;
      if (now === zone) return;
      if (now !== null) beginRun(`zone-${now}`, 'game');
      else if (result && result.zone === zone) finishRun(Math.round(result.seconds * 1000));
      else dropRun();
      zone = now;
    }),
  ];
  return () => {
    stops.forEach((stop) => stop());
    live = null;
    trail = [];
    last = null;
    events = [];
  };
}
