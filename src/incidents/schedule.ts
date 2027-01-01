import { lanesNear } from '../police/lanes';
import { routes, routesReady } from '../traffic/routes';

/**
 * When and where something happens on the streets. It follows from the clock of the traffic alone, so that everybody
 * in a room sees the same accident without a word being sent. Derailments come from railway.ts.
 */
export type StreetKind = 'bump' | 'roof' | 'runOver';
export interface Call {
  id: string;
  kind: StreetKind | 'rail';
  /** Clock of the traffic (s) */
  start: number;
  end: number;
  seed: number;
  x: number; z: number;
  /** Lane it happens on, or the police comes along, and the point of it */
  route: number;
  i: number;
}

interface Spot { n: number; x: number; z: number; y: number; route: number; i: number; /** Undefined = not looked at yet */ clear?: boolean }

const EVERY = 120;
const APART = 600;
/** Every spot has its turn this often (s), and this share of the turns something happens */
const CYCLE = 600;
const SHARE = 0.45;
/** From the first car in sight to the last one gone (s); CLEAR is when they leave (incidents.ts) */
export const CLEAR = 210;
export const LIFE = CLEAR + 30;
const STRAIGHT = 0.985;

export function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 7919, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Keeps places at least `apart` metres from each other */
export function spacer(apart: number): (x: number, z: number) => boolean {
  const cells = new Map<string, Array<[number, number]>>();
  return (x, z) => {
    const [cx, cz] = [Math.floor(x / apart), Math.floor(z / apart)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (cells.get(`${cx + a},${cz + b}`)?.some(([px, pz]) => Math.hypot(px - x, pz - z) < apart)) return false;
    }
    const key = `${cx},${cz}`;
    cells.set(key, [...(cells.get(key) ?? []), [x, z]]);
    return true;
  };
}

let spots: Spot[] | null = null;
function build(): Spot[] {
  const out: Spot[] = [];
  const free = spacer(APART);
  routes.forEach((r, route) => {
    const yaw = (i: number): number => Math.atan2(r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]);
    let way = 0;
    for (let i = 8; i < r.n - 9; i++) {
      way += Math.hypot(r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]);
      if (way < EVERY || r.v[i] < 11) continue;
      const here = yaw(i);
      let straight = true;
      for (let k = i, d = 0; k > 0 && d < 50 && straight; k--) { d += Math.hypot(r.x[k] - r.x[k - 1], r.z[k] - r.z[k - 1]); straight = Math.cos(yaw(k - 1) - here) > STRAIGHT; }
      for (let k = i, d = 0; k < r.n - 2 && d < 35 && straight; k++) { d += Math.hypot(r.x[k + 1] - r.x[k], r.z[k + 1] - r.z[k]); straight = Math.cos(yaw(k) - here) > STRAIGHT; }
      if (!straight || !free(r.x[i], r.z[i])) continue;
      way = 0;
      out.push({ n: out.length, x: r.x[i], z: r.z[i], y: r.y[i], route, i });
    }
  });
  return out;
}

/** Not in the middle of a junction: no lane there goes another way */
function isClear(s: Spot): boolean {
  if (s.clear !== undefined) return s.clear;
  const r = routes[s.route];
  const [dx, dz] = [r.x[s.i + 1] - r.x[s.i], r.z[s.i + 1] - r.z[s.i]];
  const l = Math.hypot(dx, dz) || 1;
  const [ux, uz] = [dx / l, dz / l];
  return (s.clear = [-25, -10, 5, 18].every((d) => lanesNear(s.x + ux * d, s.z + uz * d, s.y, 9).every((o) => Math.abs(o.ux * ux + o.uz * uz) > 0.94)));
}

const KINDS: readonly StreetKind[] = ['bump', 'bump', 'runOver', 'runOver', 'roof'];

/** What is going on within `reach` */
export function streetCalls(x: number, z: number, reach: number, clock: number): Call[] {
  if (!spots) { if (!routesReady()) return []; spots = build(); }
  const out: Call[] = [];
  for (const s of spots) {
    if (Math.abs(s.x - x) > reach || Math.abs(s.z - z) > reach) continue;
    const phase = hash(s.n, -7) * CYCLE;
    const turn = Math.floor((clock - phase) / CYCLE);
    const start = turn * CYCLE + phase;
    if (clock - start > LIFE || hash(s.n, turn) > SHARE || !isClear(s)) continue;
    const seed = hash(s.n + 31, turn);
    out.push({ id: `s${s.n}:${turn}`, kind: KINDS[Math.floor(hash(s.n + 77, turn) * KINDS.length)], start, end: start + LIFE, seed, x: s.x, z: s.z, route: s.route, i: s.i });
  }
  return out;
}

/** For trying things out: the nearest spot ahead of (x, z), now */
export function nearestSpot(x: number, z: number, least: number): { x: number; z: number; route: number; i: number } | null {
  let best: Spot | null = null;
  let d = Infinity;
  for (const s of spots ?? []) {
    const off = Math.hypot(s.x - x, s.z - z);
    if (off > least && off < d && isClear(s)) { d = off; best = s; }
  }
  return best;
}
