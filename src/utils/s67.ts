/**
 * The S67: the drive between the estate and Tor Poznań. A dual carriageway of about ten minutes at 140 km/h, from
 * the west end of ul. Mikołaja Reja, round in a wide bend to the north, over Wrocław along its green eastern side
 * and up to the exit for the circuit. Past the exit the road is closed ("w budowie"), which is what lets the way
 * back cross it on the level.
 *
 * One centreline (`S67`) carries both carriageways; the slip roads are plain polylines. Line and heights come from
 * `s67Route.ts`, made by scripts/city (it clears every street, river and building in the way). Its far end has to
 * match POZNAN_ORIGIN.
 *
 * This module also answers for "away" = on the road (at its level, see city/level.ts) or at the circuit: what the
 * ground is, what one bumps into. The rest is the city's. No imports from geometry / surfaces, which call into it.
 */
import {
  clampPoznanWalker,
  isInPoznan,
  POZNAN_ACCESS_HALF_WIDTH,
  POZNAN_ACCESS_X,
  POZNAN_BOUNDS,
  POZNAN_COLLIDERS,
  POZNAN_ORIGIN,
  poznanGroundAt,
  type PoznanGround,
} from './poznanTrack';
import {
  barrierAlong,
  LineIndex,
  makeBarrierSet,
  pushOutOfBarriers,
  resample,
  resolveSegmentBarriers,
  SegmentGrid,
  type BarrierCar,
  type SegmentBarrier,
} from './segmentBarriers';
import { levelAt, STEP_UP } from '../city/level';
import { S67_ROUTE } from './s67Route';

type P2 = readonly [number, number];

// ---------------------------------------------------------------------------
// Centreline and cross-section
// ---------------------------------------------------------------------------

/** The long leg north ends at this Z, beyond the woods of the circuit */
const FAR_Z = POZNAN_ORIGIN.z + 950;
/** The access road of the circuit meets the S67 here */
const AX = POZNAN_ACCESS_X;

/** Centreline samples every ~8 m, from Reja (index 0) northwards */
export const S67: ReadonlyArray<P2> = resample(Array.from({ length: S67_ROUTE.length / 4 }, (_, i): P2 => [S67_ROUTE[i * 4], S67_ROUTE[i * 4 + 1]]), 8);
export const S67_STEP = Math.hypot(S67[1][0] - S67[0][0], S67[1][1] - S67[0][1]);
const N = S67.length;

/** Height of the road, and of the ground below it, at every sample (m above the yard of the hall) */
export const S67_Y = new Float32Array(N);
export const S67_GROUND = new Float32Array(N);
{
  let k = 0;
  let way = 0;
  const seg = (n: number) => Math.hypot(S67_ROUTE[n * 4 + 4] - S67_ROUTE[n * 4], S67_ROUTE[n * 4 + 5] - S67_ROUTE[n * 4 + 1]);
  let total = 0;
  for (let n = 0; n < S67_ROUTE.length / 4 - 1; n++) total += seg(n);
  for (let i = 0; i < N; i++) {
    const s = (total * i) / (N - 1);
    while (k < S67_ROUTE.length / 4 - 2 && way + seg(k) < s) way += seg(k++);
    const t = Math.min(1, (s - way) / seg(k));
    S67_Y[i] = S67_ROUTE[k * 4 + 2] + (S67_ROUTE[k * 4 + 6] - S67_ROUTE[k * 4 + 2]) * t;
    S67_GROUND[i] = S67_ROUTE[k * 4 + 3] + (S67_ROUTE[k * 4 + 7] - S67_ROUTE[k * 4 + 3]) * t;
  }
}

const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
/** Each carriageway covers this span of |d|: an ordinary two-way road at Reja, splitting within 150 m */
export function s67Section(i: number): { inner: number; outer: number } {
  const t = smooth((i * S67_STEP - 55) / 110);
  return { inner: 2 * t, outer: 3.5 + 8.5 * t };
}
/** Full cross-section: median edge, 0.5 m strip, two 3.5 m lanes, 2.5 m hard shoulder */
export const S67_LANES = { inner: 2.5, middle: 6, outer: 9.5 } as const;

/** Unit direction of the centreline at sample i (northbound) */
export function s67Direction(i: number): [number, number] {
  const a = S67[Math.max(0, i - 1)];
  const b = S67[Math.min(N - 1, i + 1)];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
/** World point `d` metres right of sample i (right = northbound carriageway) */
export function s67Offset(i: number, d: number): [number, number] {
  const j = Math.max(0, Math.min(N - 1, i));
  const [tx, tz] = s67Direction(j);
  return [S67[j][0] - tz * d, S67[j][1] + tx * d];
}
/** Sample nearest to `x` on the long leg north */
export function s67SampleAtX(x: number): number {
  let best = 0;
  for (let i = 0; i < N; i++) if (Math.abs(S67[i][0] - x) < Math.abs(S67[best][0] - x)) best = i;
  return best;
}
export const S67_JUNCTION_I = s67SampleAtX(AX);

// ---------------------------------------------------------------------------
// Slip roads
// ---------------------------------------------------------------------------

export interface S67Link {
  pts: ReadonlyArray<P2>;
  half: number;
  name: 'access' | 'exit' | 'entry';
}

const bezier = (a: P2, b: P2, c: P2, d: P2): [number, number][] =>
  Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    const u = 1 - t;
    const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    return [at(0), at(1)];
  });
/** Turning radius of the way back onto the southbound carriageway */
const ENTRY_R = 47;

/** Where the exit leaves the northbound carriageway */
export const S67_EXIT_X = AX + 330;
export const S67_LINKS: readonly S67Link[] = [
  // Two-way road from the edge of the circuit's region
  { name: 'access', half: POZNAN_ACCESS_HALF_WIDTH, pts: resample([[AX, POZNAN_BOUNDS.Z_MAX - 12], [AX, FAR_Z - ENTRY_R + 7]], 8) },
  // Northbound off to the circuit
  { name: 'exit', half: 3.6, pts: resample(bezier([S67_EXIT_X, FAR_Z - 9], [AX + 120, FAR_Z - 9], [AX + 0.4, FAR_Z - 50], [AX + 0.4, FAR_Z - 200]), 8) },
  // From the circuit across the closed carriageway, southbound
  {
    name: 'entry', half: 4.6,
    pts: [
      ...Array.from({ length: 13 }, (_, i): P2 => {
        const a = Math.PI - (i / 12) * (Math.PI / 2);
        return [AX + ENTRY_R + Math.cos(a) * ENTRY_R, FAR_Z + 7 - ENTRY_R + Math.sin(a) * ENTRY_R];
      }),
      [AX + ENTRY_R + 20, FAR_Z + 7], [AX + ENTRY_R + 40, FAR_Z + 7],
    ],
  },
];

// ---------------------------------------------------------------------------
// Projection, ground
// ---------------------------------------------------------------------------

const REACH = 24;
const mainGrid = new SegmentGrid(N - 1, (i) => [S67[i][0], S67[i][1], S67[i + 1][0], S67[i + 1][1]], REACH);
const linkIndex = S67_LINKS.map((l) => new LineIndex(l.pts));

const proj = { i: -1, d: Infinity, t: 0 };
/** Nearest sample of the centreline and the signed distance from it (right positive), Infinity when out of reach */
export function projectS67(x: number, z: number): Readonly<typeof proj> {
  let best = Infinity;
  proj.i = -1;
  proj.d = Infinity;
  const items = mainGrid.at(x, z);
  for (let n = 0; n < items.length; n++) {
    const i = items[n];
    const dx = S67[i + 1][0] - S67[i][0];
    const dz = S67[i + 1][1] - S67[i][1];
    const px = x - S67[i][0];
    const pz = z - S67[i][1];
    const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz)));
    const d = (px - dx * t) ** 2 + (pz - dz * t) ** 2;
    if (d < best) {
      best = d;
      proj.i = i;
      proj.t = t;
      proj.d = Math.sqrt(d) * (dx * pz - dz * px >= 0 ? 1 : -1);
    }
  }
  return proj;
}

/** Distance beyond the asphalt edge of the nearest slip road (negative = on it, Infinity = nowhere near) */
export function s67LinkDistance(x: number, z: number, except?: S67Link['name']): number {
  let best = Infinity;
  for (let n = 0; n < S67_LINKS.length; n++) {
    if (S67_LINKS[n].name === except) continue;
    best = Math.min(best, linkIndex[n].distance(x, z) - S67_LINKS[n].half);
  }
  return best;
}

/** On one of the two carriageways (within `pad` of their asphalt)? */
function onMain(x: number, z: number, pad = 0): boolean {
  const p = projectS67(x, z);
  if (p.i < 0) return false;
  const s = s67Section(p.i);
  const a = Math.abs(p.d);
  return a >= s.inner - pad && a <= s.outer + pad;
}

// ---------------------------------------------------------------------------
// Barriers
// ---------------------------------------------------------------------------

/** Rails begin this far from the start (m) */
const RAILS_FROM = 75;

/** Tyre wall and boards across the northbound carriageway past the exit */
export const S67_CLOSURE = { x: AX + 130, z0: FAR_Z - 12.6, z1: FAR_Z - 1.4 } as const;

function buildBarriers(): SegmentBarrier[] {
  const out: SegmentBarrier[] = [];
  const nearLink = (x: number, z: number) => s67LinkDistance(x, z) < 0.5;
  for (const side of [1, -1] as const) {
    let prev: [number, number] | null = null;
    for (let i = 0; i < N; i++) {
      const p = s67Offset(i, side * (s67Section(i).outer + 1.2));
      // None along the first metres, where the street to the city forks off
      const cur = i * S67_STEP < RAILS_FROM || nearLink(p[0], p[1]) ? null : p;
      if (prev && cur) out.push({ x0: prev[0], z0: prev[1], x1: cur[0], z1: cur[1], r: 0.2, kind: 'rail', i, side });
      prev = cur;
    }
  }
  // Concrete in the median, from where the carriageways are apart
  for (let i = 0; i < N - 1; i++) {
    const [a, b] = [S67[i], S67[i + 1]];
    if (s67Section(i).inner < 1 || nearLink(a[0], a[1]) || nearLink(b[0], b[1])) continue;
    out.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], r: 0.3, kind: 'wall', i });
  }
  for (const link of S67_LINKS) {
    for (const d of [1, -1]) {
      // Both sides of the way back run on across the closed carriageway and shut it off
      const skip = link.name === 'entry'
        ? (x: number, z: number) => s67LinkDistance(x, z, 'entry') < 0.8 || (d < 0 ? x > AX + ENTRY_R : x > AX + ENTRY_R + 6)
        : (x: number, z: number) => onMain(x, z, 0.8) || linkIndex[link.name === 'access' ? 1 : 0].distance(x, z) - S67_LINKS[link.name === 'access' ? 1 : 0].half < 0.5;
      out.push(...barrierAlong(link.pts, d * (link.half + 1.2), link.name === 'entry' ? 0.3 : 0.2, link.name === 'entry' ? 'wall' : 'rail', S67_JUNCTION_I, skip));
    }
  }
  const c = S67_CLOSURE;
  out.push({ x0: c.x, z0: c.z0, x1: c.x, z1: c.z1, r: 0.55, kind: 'tire', i: s67SampleAtX(c.x) });
  return out;
}
export const S67_BARRIERS: readonly SegmentBarrier[] = buildBarriers();
const S67_COLLIDERS = makeBarrierSet(S67_BARRIERS);

// ---------------------------------------------------------------------------
// Everything outside the estate
// ---------------------------------------------------------------------------

/** The road reaches this far past its asphalt: rail and the edge of the bridge (m) */
export const S67_VERGE = 2;

/** Height of the road (m above the yard of the hall) at a point on it or on its junction, else NaN */
export function s67DeckY(x: number, z: number): number {
  const p = projectS67(x, z);
  if (p.i >= 0 && (p.i > 0 || p.t > 0) && Math.abs(p.d) < s67Section(p.i).outer + (p.i * S67_STEP < RAILS_FROM ? 0 : S67_VERGE)) return S67_Y[p.i] + (S67_Y[p.i + 1] - S67_Y[p.i]) * p.t;
  // The slip roads lie on level ground
  return Math.abs(x - AX) < 700 && s67LinkDistance(x, z) < 6 ? 0 : NaN;
}

function isOnS67(x: number, z: number): boolean {
  const y = s67DeckY(x, z);
  return y === y && !(y > levelAt(x, z) + STEP_UP);
}

/** The road is too low here to pass under it from the player's level: its embankment */
export function s67Blocks(x: number, z: number): boolean {
  const over = s67DeckY(x, z) - levelAt(x, z);
  return over > STEP_UP && over < 3;
}

/** On the S67 or at the circuit, up to a little beyond the edge of its region (so a car pressed against it counts) */
export function isAway(x: number, z: number): boolean {
  const B = POZNAN_BOUNDS;
  return (x > B.X_MIN - 4 && x < B.X_MAX + 4 && z > B.Z_MIN - 4 && z < B.Z_MAX + 4) || isOnS67(x, z);
}

/** The same without that margin: one may be here */
export function isAwayOpen(x: number, z: number): boolean {
  return isInPoznan(x, z) || isOnS67(x, z);
}

export function awayGroundAt(x: number, z: number): PoznanGround {
  if (isInPoznan(x, z)) return poznanGroundAt(x, z);
  return onMain(x, z) || s67LinkDistance(x, z) <= 0 ? 'asphalt' : 'grass';
}

/** Rails, tyres and walls outside the estate, for a driven car; the way since the last call is swept */
export function resolveAwayBarriers(car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean {
  const road = resolveSegmentBarriers(S67_COLLIDERS, car, prevX, prevZ, width, length);
  return resolveSegmentBarriers(POZNAN_COLLIDERS, car, prevX, prevZ, width, length) || road;
}

/** The same for somebody on foot */
export function clampAwayWalker(x: number, z: number, radius: number, out: [number, number]): [number, number] {
  clampPoznanWalker(x, z, radius, out);
  pushOutOfBarriers(S67_COLLIDERS, radius, out);
  return out;
}
