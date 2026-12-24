import { streetsBetween } from '../gps/navigation';
import { distance, type Position } from '../gps/roads';
import { RED, lightAt, type SignalData } from '../traffic/signalPlan';
import { indexOf, trackAt, type TrackPoint } from '../traffic/transitRoute';
import type { Service } from '../traffic/transitSim';
import { STOPS, TRAM } from '../travel/stops';

/** Where one can race a tram from, and which of the stops ahead makes a fair finish */

/** Way of the tram to the finish (m) */
const SHORTEST = 1300;
const LONGEST = 3200;
/** Going by the rules: the average between the lights (m/s), and what stopping at one costs on top of the wait (s) */
const LAWFUL = 11.2;
const PULL_AWAY = 5;
const CYCLE = 80;
/** From the finish to a street the GPS knows (m), and from the start: only main streets are known, the way to the first one is ours to find */
const TO_FINISH = 60;
const TO_START = 300;
const DETOUR = 1.3;

export interface Spot {
  service: Service;
  /** Where the front of the tram stands */
  x: number; z: number; s: number;
  name: string;
  /** Seconds after the start of its round that it leaves */
  leaves: number;
}
export interface Course {
  /** Stays the same for good: both ends, to 10 m */
  id: string;
  from: Spot;
  name: string;
  /** On the street next to the stop */
  x: number; z: number;
  /** Way of the tram, and the time its timetable takes for it */
  rails: number;
  tram: number;
  /** Way by the streets, and the time that keeping to the rules takes */
  road: number;
  lawful: number;
}

function stopName(x: number, z: number): string {
  let [best, name] = [120, 'przystanek tramwajowy'];
  for (const s of STOPS) {
    if (!(s.kind & TRAM) || s.kind > 3) continue;
    for (const p of s.posts) { const d = Math.hypot(p.x - x, p.z - z); if (d < best) { best = d; name = s.name; } }
  }
  return name;
}

const known = new Map<Service, Spot[]>();
/** Every stop of a tram's round */
export function spotsOf(service: Service): Spot[] {
  let spots = known.get(service);
  if (!spots) {
    const { track, times, line } = service;
    spots = [...line.stops].sort((a, b) => a.s - b.s).filter((p) => p.s > 1 && p.s < track.length - 1).map(({ s }) => {
      const at: TrackPoint = { x: 0, z: 0, y: 0, i: -1 };
      trackAt(track, s, at);
      // The last moment at this place: `indexOf` gives the end of the wait
      return { service, x: at.x, z: at.z, s, name: stopName(at.x, at.z), leaves: times.t[indexOf(times.s, s + 1e-6)] };
    });
    known.set(service, spots);
  }
  return spots;
}

/** When the front gets to a stop (s of its round) */
function arrival(p: Spot): number {
  const { s, t } = p.service.times;
  let i = indexOf(s, p.s + 1e-6);
  while (i > 0 && s[i - 1] >= p.s - 1e-6) i--;
  return t[i];
}

/** Share of the cycle that each kind of light is red, and so the wait to expect at it */
const waits = new Map<string, number>();
function expectedWait(data: SignalData, junction: number, group: number): number {
  const j = data.junctions[junction];
  const key = `${j.groups}:${group}`;
  let wait = waits.get(key);
  if (wait === undefined) {
    let red = 0;
    for (let t = 0; t < CYCLE; t++) if (lightAt(j, group, t) === RED) red++;
    waits.set(key, (wait = (red / CYCLE) * (red / 2 + PULL_AWAY)));
  }
  return wait;
}

/** Seconds the lights along a way cost on average, to whoever stops at them */
function lightsOn(path: readonly Position[], data: SignalData): number {
  const [xs, zs] = [path.map((p) => p.x), path.map((p) => p.z)];
  const box = [Math.min(...xs) - 20, Math.max(...xs) + 20, Math.min(...zs) - 20, Math.max(...zs) + 20];
  const seen = new Map<number, number>();
  for (const l of data.lines) {
    if (l.x < box[0] || l.x > box[1] || l.z < box[2] || l.z > box[3]) continue;
    const [ux, uz] = [Math.sin(l.yaw), Math.cos(l.yaw)];
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const len = distance(a, b);
      if (((b.x - a.x) * ux + (b.z - a.z) * uz) < 0.75 * len) continue;
      const [p, q] = [(a.x - l.x) * ux + (a.z - l.z) * uz, (b.x - l.x) * ux + (b.z - l.z) * uz];
      // The GPS knows the middle of the street, the line is in one half of it
      if (p > 0 || q <= 0 || Math.abs((a.x - l.x) * uz - (a.z - l.z) * ux) > l.half + 9) continue;
      seen.set(l.junction, expectedWait(data, l.junction, l.group));
      break;
    }
  }
  return Array.from(seen.values()).reduce((sum, w) => sum + w, 0);
}

export const lengthOf = (path: readonly Position[]): number => path.reduce((sum, p, i) => sum + (i ? distance(path[i - 1], p) : 0), 0);
const round = (v: number): number => Math.round(v / 10);

/** The stops ahead that are the right way off, nearest first */
export function finishesOf(from: Spot): Spot[] {
  const { track } = from.service;
  return spotsOf(from.service)
    .map((p) => ({ p, way: (p.s - from.s + track.length) % track.length }))
    .filter(({ way }) => way >= SHORTEST && way <= LONGEST)
    .sort((a, b) => a.way - b.way)
    .map(({ p }) => p);
}

/** null = no street leads there, or only a long way round */
export function courseTo(from: Spot, to: Spot, data: SignalData): Course | null {
  const path = streetsBetween(from, to);
  const end = path[path.length - 1];
  if (!end || distance(end, to) > TO_FINISH || distance(path[0], from) > TO_START) return null;
  const { track, times } = from.service;
  const road = lengthOf(path) + distance(from, path[0]) * DETOUR;
  const rails = (to.s - from.s + track.length) % track.length;
  return {
    id: [from.x, from.z, to.x, to.z].map(round).join('_'), from, name: to.name, x: end.x, z: end.z,
    rails, tram: (arrival(to) - from.leaves + times.total) % times.total,
    road, lawful: road / LAWFUL + lightsOn(path, data),
  };
}

/** How far from an even race: the smaller the better */
export const unfair = (c: Course): number => Math.abs(Math.log(c.lawful / c.tram));
