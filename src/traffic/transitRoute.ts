/**
 * Routes and timetables of trams and trains: public/transit-city.bin, written by scripts/city/build-transit.mjs.
 * Where a vehicle is follows from the clock alone, so everybody sees the same. No dependencies and only erasable
 * TypeScript: Node runs this file as is, and so works out the very same times as the game.
 *
 * On every route vehicles follow one another `headway` seconds apart. A tram's route is closed and takes a whole
 * number of headways; a train comes in at one edge of the map and leaves at another.
 */
export type TransitKind = 'tram' | 'emu' | 'freight';

export interface TransitStop { /** Where the front stands, m from the start */ s: number; /** Standing time (s) */ wait: number }
export interface TransitLine {
  kind: TransitKind;
  /** Chains of track, number + 1, negative = from its end to its start */
  track: number[];
  headway: number;
  /** Seconds the first one is late */
  phase: number;
  /** Headways once round, 0 = from edge to edge */
  rounds: number;
  stops: TransitStop[];
}
export interface TransitFile { chains: Float32Array[]; lines: TransitLine[] }

/** Numbers per point of a chain: x, z, height above the yard of the hall (m), speed limit from here on (m/s) */
export const PT = 4;

/** Length from bumper to bumper, highest speed, sideways and forward acceleration, braking (m, s), window for the curvature */
export const TRANSIT_SPEC: Record<TransitKind, { length: number; top: number; lateral: number; accel: number; brake: number; window: number }> = {
  tram: { length: 31.2, top: 11.6, lateral: 1, accel: 1, brake: 1.1, window: 7 },
  emu: { length: 77.2, top: 27, lateral: 0.9, accel: 0.6, brake: 0.7, window: 35 },
  freight: { length: 150, top: 17, lateral: 0.7, accel: 0.25, brake: 0.35, window: 35 },
};

export function encodeTransit(chains: number[][], lines: TransitLine[]): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify({ chains: chains.map((c) => c.length / PT), lines }));
  const points = chains.reduce((s, c) => s + c.length / PT, 0);
  const buf = new DataView(new ArrayBuffer(4 + head.length + chains.length * 8 + points * 7));
  buf.setUint32(0, head.length, true);
  new Uint8Array(buf.buffer).set(head, 4);
  let o = 4 + head.length;
  for (const c of chains) {
    let [x, z] = [Math.round(c[0] * 100), Math.round(c[1] * 100)];
    buf.setInt32(o, x, true); buf.setInt32(o + 4, z, true); o += 8;
    for (let i = 0; i < c.length; i += PT) {
      const [nx, nz] = [Math.round(c[i] * 100), Math.round(c[i + 1] * 100)];
      buf.setInt16(o, nx - x, true); buf.setInt16(o + 2, nz - z, true); buf.setInt16(o + 4, Math.round(c[i + 2] * 100), true); buf.setUint8(o + 6, Math.min(255, Math.round(c[i + 3] * 5))); o += 7;
      x = nx; z = nz;
    }
  }
  return new Uint8Array(buf.buffer);
}

export function decodeTransit(data: ArrayBuffer): TransitFile {
  const buf = new DataView(data);
  const n = buf.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as { chains: number[]; lines: TransitLine[] };
  let o = 4 + n;
  const chains = head.chains.map((count) => {
    let [x, z] = [buf.getInt32(o, true), buf.getInt32(o + 4, true)];
    o += 8;
    const c = new Float32Array(count * PT);
    for (let i = 0; i < c.length; i += PT, o += 7) {
      x += buf.getInt16(o, true); z += buf.getInt16(o + 2, true);
      c[i] = x / 100; c[i + 1] = z / 100; c[i + 2] = buf.getInt16(o + 4, true) / 100; c[i + 3] = buf.getUint8(o + 6) / 5;
    }
    return c;
  });
  return { chains, lines: head.lines };
}

export interface TransitTrack {
  closed: boolean;
  length: number;
  n: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  /** Metres from the start */
  s: Float64Array;
  /** Speed limit from here on (m/s) */
  limit: Float32Array;
}

const STEP = 10;

/** The chains of a line, put together, with a point every 10 m at least */
export function trackOf(chains: Float32Array[], line: Pick<TransitLine, 'track' | 'rounds'>): TransitTrack {
  const p: number[] = [];
  for (const ref of line.track) {
    const c = chains[Math.abs(ref) - 1];
    const n = c.length / PT;
    for (let k = 0; k < n; k++) {
      const i = (ref > 0 ? k : n - 1 - k) * PT;
      // The limit belongs to the stretch between two points
      const v = ref > 0 ? c[i + 3] : c[Math.max(0, i - PT) + 3];
      const last = p.length - 4;
      if (last >= 0 && Math.hypot(c[i] - p[last], c[i + 1] - p[last + 1]) < 0.03) { p[last + 3] = v; continue; }
      p.push(c[i], c[i + 1], c[i + 2], v);
    }
  }
  const [x, z, y, s, limit]: number[][] = [[], [], [], [], []];
  let at = 0;
  for (let i = 0; i < p.length; i += 4) {
    const more = i + 4 < p.length;
    const len = more ? Math.hypot(p[i + 4] - p[i], p[i + 5] - p[i + 1]) : 0;
    const k = more ? Math.max(1, Math.ceil(len / STEP)) : 1;
    for (let j = 0; j < k; j++) {
      const f = j / k;
      x.push(more ? p[i] + (p[i + 4] - p[i]) * f : p[i]);
      z.push(more ? p[i + 1] + (p[i + 5] - p[i + 1]) * f : p[i + 1]);
      y.push(more ? p[i + 2] + (p[i + 6] - p[i + 2]) * f : p[i + 2]);
      s.push(at + len * f);
      limit.push(p[i + 3]);
    }
    at += len;
  }
  return { closed: line.rounds > 0, length: at, n: x.length, x: Float32Array.from(x), z: Float32Array.from(z), y: Float32Array.from(y), s: Float64Array.from(s), limit: Float32Array.from(limit) };
}

/** Last index with a[i] <= v, at most n - 2 */
export function indexOf(a: Float64Array, v: number, hint = 0): number {
  if (hint >= 0 && hint < a.length - 1 && a[hint] <= v) for (let i = hint; i < hint + 3 && i < a.length - 1; i++) if (a[i + 1] > v) return i;
  let lo = 0;
  let hi = a.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m; else hi = m; }
  return lo;
}

export interface TrackPoint { x: number; z: number; y: number; i: number }

/** Point of the track `s` metres from its start; false = beyond the end of an open one */
export function trackAt(t: TransitTrack, s: number, out: TrackPoint): boolean {
  if (t.closed) s = ((s % t.length) + t.length) % t.length;
  else if (s < 0 || s > t.length) return false;
  const i = indexOf(t.s, s, out.i);
  const f = Math.min(1, (s - t.s[i]) / Math.max(1e-6, t.s[i + 1] - t.s[i]));
  out.i = i;
  out.x = t.x[i] + (t.x[i + 1] - t.x[i]) * f;
  out.z = t.z[i] + (t.z[i + 1] - t.z[i]) * f;
  out.y = t.y[i] + (t.y[i + 1] - t.y[i]) * f;
  return true;
}

export interface Timetable {
  /** Under way (s): once round, or until the last car has left the map */
  total: number;
  /** Place of the front, time and speed at every point; standing = the same place twice */
  s: Float64Array;
  t: Float64Array;
  v: Float32Array;
}

/** When the front of a vehicle passes where. `total`: stretched or squeezed by a hair to exactly this */
export function timetableOf(track: TransitTrack, kind: TransitKind, stops: TransitStop[], total = 0): Timetable {
  const spec = TRANSIT_SPEC[kind];
  const end = track.closed ? track.length : track.length + spec.length;
  const marks = stops.filter((p) => p.s > 1 && p.s < track.length - 1).sort((a, b) => a.s - b.s);
  const s: number[] = [];
  const v: number[] = [];
  const wait: number[] = [];
  const [a, b, c]: TrackPoint[] = [0, 1, 2].map(() => ({ x: 0, z: 0, y: 0, i: 0 }));
  const allowed = (at: number): number => {
    const m = Math.min(at, track.length);
    trackAt(track, m, b);
    const top = Math.min(spec.top, track.limit[b.i]);
    if (!trackAt(track, m - spec.window, a) || !trackAt(track, m + spec.window, c)) return top;
    const [ux, uz, wx, wz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
    const turn = Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz));
    return Math.min(top, Math.max(2.5, Math.sqrt((spec.lateral * spec.window) / Math.max(1e-4, turn))));
  };
  const put = (at: number, stop: number): void => { s.push(at); v.push(stop ? 0 : allowed(at)); wait.push(stop); };
  let m = 0;
  for (let i = 0; i < track.n; i++) {
    while (m < marks.length && marks[m].s <= track.s[i]) { if (marks[m].s > (s[s.length - 1] ?? -1) + 0.5) put(marks[m].s, marks[m].wait); m++; }
    if (track.s[i] > (s[s.length - 1] ?? -1) + 0.5 || i === track.n - 1) put(track.s[i], 0);
  }
  for (let at = track.length + STEP; at < end; at += STEP) put(at, 0);
  if (end > track.length) put(end, 0);
  const n = s.length;
  // Twice round, for the seam
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * spec.accel * (s[i] - s[i - 1])));
    if (track.closed) v[0] = v[n - 1] = Math.min(v[0], v[n - 1]);
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * spec.brake * (s[i + 1] - s[i])));
    if (track.closed) v[0] = v[n - 1] = Math.min(v[0], v[n - 1]);
  }
  const [S, V, X]: number[][] = [[], [], []];
  let now = 0;
  for (let i = 0; i < n; i++) {
    if (i) now += (2 * (s[i] - s[i - 1])) / Math.max(0.2, v[i] + v[i - 1]);
    S.push(s[i]); V.push(v[i]); X.push(now);
    if (wait[i]) { now += wait[i]; S.push(s[i]); V.push(0); X.push(now); }
  }
  const k = total ? total / now : 1;
  return { total: now * k, s: Float64Array.from(S), t: Float64Array.from(X, (q) => q * k), v: Float32Array.from(V, (q) => q / k) };
}

export interface Progress { s: number; v: number; i: number }

/** Where the front is after `tau` seconds, and how fast */
export function progressAt(tt: Timetable, tau: number, out: Progress): Progress {
  const i = indexOf(tt.t, Math.max(0, Math.min(tt.total, tau)), out.i);
  const dt = tt.t[i + 1] - tt.t[i];
  const q = Math.max(0, Math.min(dt, tau - tt.t[i]));
  const [v0, v1] = [tt.v[i], tt.v[i + 1]];
  const len = tt.s[i + 1] - tt.s[i];
  out.i = i;
  out.v = dt > 0 ? v0 + ((v1 - v0) * q) / dt : 0;
  const whole = (dt * (v0 + v1)) / 2;
  out.s = tt.s[i] + (whole > 0 ? (len * (q * (v0 + ((v1 - v0) * q) / dt / 2))) / whole : 0);
  return out;
}
