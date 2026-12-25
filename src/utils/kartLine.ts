/**
 * Kart tracks, 1:1 from OpenStreetMap (© OpenStreetMap contributors): the centreline, kerbs and tyre walls of a track
 * given by its mapped points. Leaf module: raceTrack.ts and poznanTrack.ts build on it.
 */
import { POZNAN_ORIGIN } from '../city/poznanSite.ts';
import { makeBarrierSet, pushOutOfBarriers, resample, resolveSegmentBarriers, SegmentGrid, type BarrierCar, type SegmentBarrier } from './segmentBarriers.ts';

type P2 = readonly [number, number];

export interface KartProjection {
  /** Distance along the line (m) */
  s: number;
  /** Signed distance from it (m, right positive); Infinity when out of reach */
  d: number;
  i: number;
}

/** Projection reach (m) */
const REACH = 30;

/** Catmull-Rom through the mapped points, sampled evenly */
function smooth(pts: readonly P2[], closed: boolean, step: number): [number, number][] {
  const m = pts.length;
  const at = (i: number) => (closed ? pts[(i + m) % m] : pts[Math.max(0, Math.min(m - 1, i))]);
  const dense: [number, number][] = [];
  for (let i = 0; i < (closed ? m : m - 1); i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let j = 0; j < 8; j++) {
      const t = j / 8;
      const f = (a: 0 | 1) =>
        0.5 * (2 * p[1][a] + (p[2][a] - p[0][a]) * t + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * t * t +
          (3 * p[1][a] - p[0][a] - 3 * p[2][a] + p[3][a]) * t * t * t);
      dense.push([f(0), f(1)]);
    }
  }
  dense.push([...at(closed ? 0 : m - 1)]);
  return resample(dense, step);
}

export class KartLine {
  /** Samples; a closed line repeats the first one at the end */
  readonly pts: [number, number][];
  readonly n: number;
  readonly step: number;
  readonly length: number;
  /** Unit driving direction and curvature (1/m, positive = right-hand corner) per sample */
  readonly tx: number[] = [];
  readonly tz: number[] = [];
  readonly k: number[] = [];
  private readonly grid: SegmentGrid;

  constructor(points: readonly P2[], readonly closed: boolean, step: number) {
    this.pts = smooth(points, closed, step);
    this.n = this.pts.length;
    const { pts, n } = this;
    this.length = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
    this.step = this.length / (n - 1);
    for (let i = 0; i < n; i++) {
      const a = this.at(i - 1);
      const b = this.at(i + 1);
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      this.tx.push((b[0] - a[0]) / l);
      this.tz.push((b[1] - a[1]) / l);
    }
    for (let i = 0; i < n; i++) {
      const a = this.index(i - 1);
      const b = this.index(i + 1);
      this.k.push((this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b]) / (2 * this.step));
    }
    this.grid = new SegmentGrid(n - 1, (i) => [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]], REACH);
  }

  /** Sample number, round the lap or stopped at the ends */
  index(i: number): number {
    const laps = this.n - 1;
    return this.closed ? ((i % laps) + laps) % laps : Math.max(0, Math.min(laps, i));
  }

  private at(i: number): readonly [number, number] {
    return this.pts[this.index(i)];
  }

  /** World point `d` metres to the right (negative: left) of sample i */
  offset(i: number, d: number): [number, number] {
    const j = this.index(i);
    return [this.pts[j][0] - this.tz[j] * d, this.pts[j][1] + this.tx[j] * d];
  }

  /** Nearest point of the line, written into `out` (no allocation) */
  project(x: number, z: number, out: KartProjection): KartProjection {
    let best = REACH * REACH;
    out.d = Infinity;
    out.i = -1;
    const items = this.grid.at(x, z);
    for (let n = 0; n < items.length; n++) {
      const i = items[n];
      const [ax, az] = this.pts[i];
      const dx = this.pts[i + 1][0] - ax;
      const dz = this.pts[i + 1][1] - az;
      const px = x - ax;
      const pz = z - az;
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
      const ex = px - dx * t;
      const ez = pz - dz * t;
      const dsq = ex * ex + ez * ez;
      if (dsq >= best) continue;
      best = dsq;
      out.i = i;
      out.s = (i + t) * this.step;
      out.d = Math.sqrt(dsq) * (dx * pz - dz * px >= 0 ? 1 : -1);
    }
    return out;
  }
}

export interface KartRoad {
  line: KartLine;
  half: number;
  kerb: number;
  /** Bit 1: kerb on the right edge, bit 2: on the left edge (per sample) */
  kerbs: Uint8Array;
}

/** Kerbs inside every corner tighter than `radius` */
function makeRoad(line: KartLine, half: number, kerb: number, radius: number): KartRoad {
  const kerbs = Uint8Array.from(line.k, (k) => (Math.abs(k) < 1 / radius ? 0 : k > 0 ? 1 : 2));
  return { line, half, kerb, kerbs };
}

export type KartGround = 'asphalt' | 'kerb' | null;
const groundProj: KartProjection = { s: 0, d: 0, i: -1 };

/** What of the track lies under a point; null = nothing of it */
export function kartGroundAt({ line, half, kerb, kerbs }: KartRoad, x: number, z: number): KartGround {
  const { d, i } = line.project(x, z, groundProj);
  const a = Math.abs(d);
  if (a <= half) return 'asphalt';
  return a <= half + kerb && kerbs[i] & (d > 0 ? 1 : 2) ? 'kerb' : null;
}

/**
 * Tyre walls `off` metres from the centreline, where `wanted` says so. Left out where another part of the track is
 * closer than that (less `slack`), and where one stands already: two lanes side by side share a wall.
 */
export function kartTyres(
  line: KartLine, off: number, slack: number, every: number, wanted: (x: number, z: number, i: number, side: 1 | -1) => boolean
): SegmentBarrier[] {
  const out: SegmentBarrier[] = [];
  const proj: KartProjection = { s: 0, d: 0, i: -1 };
  for (const side of [1, -1] as const) {
    const earlier = out.length;
    let prev: [number, number] | null = null;
    for (let i = 0; i < line.n; i += every) {
      const p = line.offset(i, side * off);
      const free = wanted(p[0], p[1], i, side) && Math.abs(line.project(p[0], p[1], proj).d) >= off - slack &&
        !out.some((b, n) => (n < earlier || n < out.length - 12) && Math.hypot((b.x0 + b.x1) / 2 - p[0], (b.z0 + b.z1) / 2 - p[1]) < 1.3);
      if (free && prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.3) {
        out.push({ x0: prev[0], z0: prev[1], x1: p[0], z1: p[1], r: 0.3, kind: 'tire', i, side });
      }
      prev = free ? p : null;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// GoKart Poznań (way 1341655198), once a cinema's car park. The real one is at 52.3748 N, 16.9813 E, off our map, so
// it stands on the field across the road from the hall. Its own metres: z along the longer side
// ---------------------------------------------------------------------------

const GOKART_LOCAL: readonly P2[] = [
  [-3.7, -34.8], [-3.9, -31.4], [-5.1, -27.6], [-8.9, -23.1], [-11.8, -17.8], [-13.1, -13], [-13.7, -8.1], [-12.6, 7.3], [-11.3, 8.7],
  [-9.3, 8.6], [-7.9, 7.9], [-7.3, 6.5], [-7.9, -8.1], [-7, -10.4], [-5.2, -11.5], [-3.7, -11.5], [-1.9, -10.2], [-1.3, -8.7],
  [-1.1, 2.2], [-2.4, 19.2], [-3.9, 27.4], [-4, 32], [-3.3, 33], [-1.8, 33.7], [0.8, 33.2], [2.7, 32], [3.8, 30.2], [4.4, 26.1],
  [6.2, 24.4], [8.1, 24.3], [9.1, 25.2], [10.8, 29.9], [11.4, 31.6], [12.9, 32.1], [14.9, 31.2], [16.5, 29.6], [17.7, 27.1],
  [18.5, 14.4], [18.3, 11], [17.5, 9.6], [16.4, 9.4], [15.3, 9.2], [13.8, 9.8], [11.4, 12.3], [10.5, 13.3], [7.8, 13.9], [6.1, 13.5],
  [4.9, 12.2], [4.3, 11.3], [4.7, 9], [5.9, 7], [8.4, 6], [11.4, 4.3], [14.1, 1.5], [16, -1.3], [17.8, -5.6], [18.3, -7.8],
  [18.8, -10.7], [18.8, -15.4], [18.3, -17.6], [17.5, -18.8], [15.2, -20.4], [13.3, -20.6], [11.3, -20.3], [10.1, -19.4],
  [8.9, -16.9], [8.8, -15.7], [9, -13.5], [9.8, -10.8], [10.6, -6.5], [10.1, -3.4], [8.2, -2.3], [5.4, -2.8], [4.8, -3.5],
  [4.1, -10.9], [3.9, -13.7], [3.1, -16.1], [-1.5, -20.2], [-2.1, -21], [-1.9, -23.6], [-1, -25.3], [0.6, -25.9], [8.2, -26.2],
  [10.9, -26.8], [13.7, -28.5], [16.3, -31], [17.7, -33.5], [18.2, -36.4], [19.1, -46.8], [18.2, -50], [16.4, -50.6],
  [13.9, -50.8], [12.1, -49.5], [10.7, -46.6], [10.3, -44.2], [11, -35.6], [10.4, -33.8], [7.8, -32.5], [5.2, -32.4], [3.6, -33],
  [2.8, -34.2], [3.7, -45.8], [2.6, -46.8], [-0.8, -47], [-2.3, -46.1], [-3.2, -44.7],
];
export const GOKART_TURN = 0.1214;
const GOKART_AT = { x: 177, z: 146 };
const toWorld = ([x, z]: P2): [number, number] => {
  const [s, c] = [Math.sin(GOKART_TURN), Math.cos(GOKART_TURN)];
  return [GOKART_AT.x + x * c - z * s, GOKART_AT.z + x * s + z * c];
};

/** The asphalt it is laid out on */
export const GOKART_PLAZA: [number, number][] = ([[-21, -56], [23.5, -56], [23.5, 39], [-8, 39], [-21, 27]] as const).map(toWorld);
export const GOKART = makeRoad(new KartLine(GOKART_LOCAL.map(toWorld), true, 1), 2.2, 0.5, 14);
/** Karts wait here on both sides of the way in, noses towards the track */
export const GOKART_PARKING = ([[-14.5, -46], [-14.5, -43], [-14.5, -28], [-14.5, -25]] as const).map((p) => {
  const [x, z] = toWorld(p);
  return { x, z, rotY: Math.PI / 2 - GOKART_TURN };
});
export const GOKART_CENTER = toWorld([0, -8]);
/** Board at the way in, facing the runway */
export const GOKART_SIGN = { at: toWorld([-17.5, -50]), rotY: -Math.PI / 2 - GOKART_TURN };
/** From Mikołaja Reja, straight across from the estate gate, to the edge of the plaza */
export const GOKART_ACCESS: [number, number][] = [[42.2, 100.5], [104.2, 108.2], [161.6, 109]];
export const GOKART_ACCESS_WIDTH = 6;
const wayIn = [toWorld([-6.5, -44]), toWorld([-6.5, -32])];
export const GOKART_BARRIERS = kartTyres(GOKART.line, 2.75, 0.45, 1, (x, z) => {
  const [a, b] = wayIn;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / 144));
  return Math.hypot(x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t) > 2;
});

/** On the asphalt of GoKart Poznań or right beside it */
export function isAtGokart(x: number, z: number): boolean {
  const [s, c] = [Math.sin(GOKART_TURN), Math.cos(GOKART_TURN)];
  const [dx, dz] = [x - GOKART_AT.x, z - GOKART_AT.z];
  const lx = dx * c + dz * s;
  const lz = dz * c - dx * s;
  return lx > -21 && lx < 24 && lz > -56 && lz < 40;
}

const gokartSet = makeBarrierSet(GOKART_BARRIERS);

/** Tyre walls of GoKart Poznań against a car; false = not there or no contact */
export const resolveGokartBarriers = (car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean =>
  isAtGokart(car.x, car.z) && resolveSegmentBarriers(gokartSet, car, prevX, prevZ, width, length);

/** ...and against somebody on foot */
export function clampGokartWalker(radius: number, out: [number, number]): void {
  if (isAtGokart(out[0], out[1])) pushOutOfBarriers(gokartSet, radius, out);
}

// ---------------------------------------------------------------------------
// Kart track of Tor Poznań (way 172189233): leaves the car circuit and joins it again 650 m before that
// ---------------------------------------------------------------------------

const STRAND_OFFSETS: readonly P2[] = [
  [615, -163.3], [608.4, -145.7], [596.8, -116.7], [588.5, -100.1], [582, -92.3], [575.7, -89.3], [569.4, -86.8], [562.8, -86.1],
  [556.3, -86.4], [551.2, -87.8], [542.9, -91.8], [525.8, -106.1], [520.9, -113.7], [518.5, -119.4], [518.5, -126], [520.2, -133.2],
  [519.3, -140.7], [514.4, -145.3], [509.4, -146.5], [503.7, -146.1], [497.1, -146.7], [490.8, -149.3], [485.7, -154.5],
  [481.7, -161.2], [481.2, -169.4], [483.7, -176.8], [487.8, -182.8], [494.3, -186], [502, -187.4], [510, -188.1], [519.4, -191.6],
  [528.3, -197.2], [536.1, -203.5], [540.8, -210.8], [543.3, -218.8], [545, -227], [545.2, -235.6], [543.5, -243.7], [540.2, -252],
  [535.3, -258.6], [529.5, -265.1], [522.7, -270], [514.8, -272.9], [504.7, -274.8], [494.6, -274.5], [487.1, -273.1],
  [480.6, -270.7], [473.4, -265.4], [453.3, -249.2], [447.5, -244.5], [442.7, -242.3], [436.5, -241.6], [430.7, -244],
  [426.9, -248.9], [426.1, -256.7], [424.5, -263.7], [420.4, -269.2], [415, -272.6], [403.7, -278.2], [397.5, -282.1],
  [392.9, -286.9], [388.8, -294.9], [376.1, -328.3], [372.5, -336.8], [367.6, -342.8], [362, -345.4], [355.7, -345.3],
  [351.2, -343.6], [347.8, -340], [345.7, -335.7], [345.3, -324.7], [360.6, -252.4], [361.9, -245.9], [361.1, -237.9],
  [358.3, -232.4], [353.2, -228.9], [348.5, -228], [343.7, -228.6], [339, -230.3], [332.8, -235.7], [315.4, -271.3],
  [304.3, -292.3], [298.2, -304],
];
export const POZNAN_KART_POINTS: [number, number][] = STRAND_OFFSETS.map(([x, z]) => [POZNAN_ORIGIN.x + x, POZNAN_ORIGIN.z + z]);
export const POZNAN_KART = makeRoad(new KartLine(POZNAN_KART_POINTS, false, 2), 6, 1, 45);
