import { assetUrl } from '../utils/assetUrl';
import { planRoute, planSlots, type RoutePlan } from './signalPlan';
import { ON_RING, isOnRing, rankOfSpeed } from './rightOfWay';
import { loadSignals, stopLines } from './signals';

/**
 * Routes of the traffic: closed loops of lane centrelines with a timetable. Where a car is follows from the time
 * alone, the same for every player. They come from public/traffic-city.bin (scripts/city/build-traffic.mjs) and, after
 * those of the city, public/traffic-a4.bin (build-traffic-a4.mjs) and public/traffic-poznan.bin.
 */
export interface Route {
  /** Closed: the last point is the first one again */
  n: number;
  x: Float32Array;
  z: Float32Array;
  /** Metres above the yard of the hall: tells the bridge from the street below */
  y: Float32Array;
  /** How much further left the second lane lies (m), 0 = there is none */
  left: Float32Array;
  v: Float32Array;
  /** Speed limit from every point on (km/h) */
  limit: Uint8Array;
  /** What street it is at every point, for who goes first (rightOfWay.ts) */
  rank: Uint8Array;
  /** Time of arrival at every point (s) */
  t: Float64Array;
  /** Once round (s) */
  period: number;
  /** Cars on the route, evenly spaced in time */
  slots: number;
  /** Boxes round every CHUNK points: x0, z0, x1, z1 */
  boxes: Float32Array;
  /** Where and how long it waits at traffic lights; null = there are none */
  plan: RoutePlan | null;
}
export const CHUNK = 64;
const MAX_STEP = 12;
const LATERAL = 2.6;
const ACCEL = 1.7;
const BRAKING = 2.2;

type Pt = [x: number, z: number, y: number, left: number, v: number];

/** Speed limit by how fast the traffic goes on a street (build-traffic.mjs, build-traffic-a4.mjs); a speed bump has none of its own */
const limitOf = (v: number): number => (v > 26.5 ? 110 : v > 20 ? 120 : v > 16 ? 70 : v > 10 ? 50 : 0);

export function makeRoute(src: Pt[], headway: number): Route {
  const count = src.length;
  let n = 1;
  const parts = src.map((p, i) => {
    const q = src[(i + 1) % count];
    const k = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / MAX_STEP));
    n += k;
    return k;
  });
  const [x, z, y, left, v] = Array.from({ length: 5 }, () => new Float32Array(n));
  const limit = new Uint8Array(n);
  const rank = new Uint8Array(n);
  let street = rankOfSpeed(src.find((p) => rankOfSpeed(p[4]))?.[4] ?? 12);
  let sign = limitOf(src.find((p) => limitOf(p[4]))?.[4] ?? 12);
  let o = 0;
  for (let i = 0; i <= count; i++) {
    const p = src[i % count];
    const q = src[(i + 1) % count];
    const k = i === count ? 1 : parts[i];
    sign = limitOf(p[4]) || sign;
    street = rankOfSpeed(p[4]) || street;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    for (let j = 0; j < k; j++, o++) {
      const f = j / k;
      x[o] = p[0] + (q[0] - p[0]) * f;
      z[o] = p[1] + (q[1] - p[1]) * f;
      y[o] = p[2] + (q[2] - p[2]) * f;
      left[o] = Math.min(p[3], q[3]);
      v[o] = p[4];
      limit[o] = sign;
      rank[o] = isOnRing(x[o], z[o], (q[0] - p[0]) / l, (q[1] - p[1]) / l) ? ON_RING : street;
    }
  }
  const len = new Float32Array(n);
  for (let i = 0; i < n - 1; i++) len[i] = Math.max(0.05, Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]));
  // Slower round corners
  for (let i = 0; i < n - 1; i++) {
    const a = i ? i - 1 : n - 2;
    const turn = Math.abs(Math.atan2((x[i] - x[a]) * (z[i + 1] - z[i]) - (z[i] - z[a]) * (x[i + 1] - x[i]), (x[i] - x[a]) * (x[i + 1] - x[i]) + (z[i] - z[a]) * (z[i + 1] - z[i])));
    if (turn > 0.02) v[i] = Math.min(v[i], Math.max(3.5, Math.sqrt((LATERAL * (len[a] + len[i])) / 2 / turn)));
  }
  // Twice round, for the seam
  for (let i = 1; i < n * 2; i++) {
    const a = (i - 1) % (n - 1);
    const b = a + 1;
    v[b] = Math.min(v[b], Math.sqrt(v[a] * v[a] + 2 * ACCEL * len[a]));
    left[b] = Math.min(left[b], left[a] + len[a] / 12);
    if (b === n - 1) { v[0] = v[b] = Math.min(v[0], v[b]); left[0] = left[b] = Math.min(left[0], left[b]); }
  }
  for (let i = n * 2; i > 0; i--) {
    const a = i % (n - 1);
    v[a] = Math.min(v[a], Math.sqrt(v[a + 1] * v[a + 1] + 2 * BRAKING * len[a]));
    left[a] = Math.min(left[a], left[a + 1] + len[a] / 12);
    if (a === 0) { v[n - 1] = v[0]; left[n - 1] = left[0]; }
  }
  const t = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) t[i + 1] = t[i] + (2 * len[i]) / (v[i] + v[i + 1]);
  const boxes = new Float32Array(Math.ceil((n - 1) / CHUNK) * 4);
  for (let c = 0; c < boxes.length; c += 4) {
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = (c / 4) * CHUNK; i <= Math.min(n - 1, (c / 4 + 1) * CHUNK); i++) {
      x0 = Math.min(x0, x[i]); x1 = Math.max(x1, x[i]);
      z0 = Math.min(z0, z[i]); z1 = Math.max(z1, z[i]);
    }
    boxes.set([x0, z0, x1, z1], c);
  }
  return { n, x, z, y, left, v, limit, rank, t, period: t[n - 1], slots: Math.max(1, Math.round(t[n - 1] / headway)), boxes, plan: null };
}

/** The raw points of every route; making the routes out of them is spread over a few frames */
export function decodeCity(buf: ArrayBuffer): Pt[][] {
  const d = new DataView(buf);
  let o = 4;
  return Array.from({ length: d.getUint32(0, true) }, () => {
    const n = d.getUint32(o, true);
    let x = d.getInt32(o + 4, true);
    let z = d.getInt32(o + 8, true);
    o += 12;
    return Array.from({ length: n }, (): Pt => {
      x += d.getInt16(o, true);
      z += d.getInt16(o + 2, true);
      o += 8;
      return [x / 100, z / 100, d.getInt16(o - 4, true) / 100, d.getUint8(o - 2) / 10, d.getUint8(o - 1) / 5];
    });
  });
}

/** A route's number, its place in here + FIRST_ROUTE, is part of the timetable and of the cars' ids, which players exchange */
export const routes: Route[] = [];
export const FIRST_ROUTE = 1;
/** Seconds between two cars (without traffic lights on the way): the A4 is busier than the streets */
const HEADWAY = 10;
const HEADWAY_A4 = 6;
const load = (file: string): Promise<ArrayBuffer> => fetch(assetUrl(file)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); });
let requested = false;
let ready = false;
export const routesReady = (): boolean => ready;

export function loadRoutes(): void {
  if (requested) return;
  requested = true;
  // Not without the lights: the timetable has to be the same for everybody
  Promise.all([
    load('traffic-city.bin'),
    load('traffic-a4.bin'),
    load('traffic-poznan.bin'),
    loadSignals(),
  ])
    .then(([city, a4, poznan, { junctions }]) => {
      // New ones only at the end: see FIRST_ROUTE
      const todo = [...decodeCity(city).map((pts) => ({ pts, headway: HEADWAY })), ...decodeCity(a4).map((pts) => ({ pts, headway: HEADWAY_A4 })), ...decodeCity(poznan).map((pts) => ({ pts, headway: HEADWAY }))];
      const next = () => {
        const src = todo.shift();
        if (!src) { ready = true; return; }
        const route = makeRoute(src.pts, src.headway);
        route.plan = planRoute(route, stopLines(), junctions, routes.length + FIRST_ROUTE, CHUNK);
        if (route.plan) route.slots = planSlots(route.plan);
        routes.push(route);
        window.setTimeout(next, 30);
      };
      next();
    })
    .catch(() => window.setTimeout(() => { requested = false; }, 10_000));
}

/** Last point passed at a time within the period */
export function indexAt(r: Route, tau: number, hint = 0): number {
  if (r.t[hint] <= tau) for (let i = hint; i < hint + 4 && i < r.n - 1; i++) if (r.t[i + 1] > tau) return i;
  let lo = 0;
  let hi = r.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.t[m] <= tau) lo = m; else hi = m; }
  return lo;
}

export interface RoutePoint { x: number; z: number; y: number; v: number; i: number }

/** Where a car is that has been under way for `tau` seconds; `lane` 1 = the left one, where there is one */
export function pointAt(r: Route, tau: number, lane: number, out: RoutePoint): RoutePoint {
  const time = ((tau % r.period) + r.period) % r.period;
  const i = indexAt(r, time, out.i < r.n ? out.i : 0);
  const dt = r.t[i + 1] - r.t[i];
  const s = time - r.t[i];
  const [v0, v1] = [r.v[i], r.v[i + 1]];
  const f = (s * (v0 + ((v1 - v0) * s) / dt / 2)) / ((dt * (v0 + v1)) / 2);
  out.i = i;
  out.v = v0 + ((v1 - v0) * s) / dt;
  out.x = r.x[i] + (r.x[i + 1] - r.x[i]) * f;
  out.z = r.z[i] + (r.z[i + 1] - r.z[i]) * f;
  out.y = r.y[i] + (r.y[i + 1] - r.y[i]) * f;
  const left = lane ? r.left[i] + (r.left[i + 1] - r.left[i]) * f : 0;
  if (left > 0) {
    const a = i ? i - 1 : r.n - 2;
    const b = i + 2 < r.n ? i + 2 : 1;
    const dx = (r.x[i + 1] - r.x[a]) * (1 - f) + (r.x[b] - r.x[i]) * f;
    const dz = (r.z[i + 1] - r.z[a]) * (1 - f) + (r.z[b] - r.z[i]) * f;
    const l = Math.hypot(dx, dz) || 1;
    out.x += (dz / l) * left;
    out.z -= (dx / l) * left;
  }
  return out;
}
