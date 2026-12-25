import type { Plate, Rail, Ring } from '../tileFormat';
import { inside } from './footprints';

/**
 * Car parks one can drive through: floors of any outline, ramps along any line, round ones too. The same description
 * gives what physics feels (`carParkSite`) and the model (`carParkModel.ts`); the real ones are in carParks.ts.
 * Bays are not listed: they fill both sides of the lanes wherever a car fits. No three.js in here.
 *
 * Plan coordinates are those of the hall's map, heights are metres above `ground`.
 */
export interface Gap { x: number; z: number; r: number; /** Floor it belongs to, and how high the opening is */ y: number; h?: number }
export interface Block { ring: Ring; h: number; color: string; glass?: boolean }
export interface Floor {
  y: number;
  ring: Ring;
  /** Where ramps come through */
  holes?: Ring[];
  /** Middle lines of the lanes, in driving direction */
  lanes: Ring[];
  /** Lanes without bays along them */
  ways?: Ring[];
  /** Half of a lane's width */
  half?: number;
  /** What stands on it: stairs, skylights, machines */
  blocks?: Block[];
  /** A railing, a closed wall up to the ceiling, or nothing */
  edge: 'rail' | 'wall' | 'none';
  /** Clear height under the floor above; without it this is an open roof */
  ceil?: number;
  /** Holes in that ceiling */
  above?: Ring[];
  /** Lamps under the ceiling besides those along the lanes: x, z ... */
  lamps?: Ring;
  /** No bays: a driveway, or parts of the floor */
  bare?: boolean;
  clear?: Ring[];
}
export interface Ramp {
  /** x, z, height ... */
  pts: number[];
  half: number;
  /** Closed off at its start or end */
  cap?: 'start' | 'end';
  /** A bridge that needs no parapets of its own */
  open?: boolean;
}
export interface CarPark {
  /** Middle of the model */
  x: number;
  z: number;
  ground: number;
  /** Below the ground: its floors are not known to the tiles, see cellarParks.ts */
  under?: boolean;
  floors: Floor[];
  ramps: Ramp[];
  gaps: Gap[];
  /** Upright skins around the round ramps: slats, or a wall that is seen from inside */
  shells?: Array<{ ring: Ring; y0: number; y1: number; slats: boolean }>;
  /** Roofs over ramps, on posts unless something else carries them */
  roofs?: Array<{ ring: Ring; hole?: Ring; y: number; color: string; posts: boolean }>;
  /** Colours of the parapets and of what stands out */
  /** Letters over an entrance: from, to (the text faces the right of that line), height */
  signs?: Array<{ from: [number, number]; to: [number, number]; y: number; text: string }>;
  parapet: string;
  accent: string;
}

export const RAILING = 1.05;
export const SLAB = 0.3;
export const BAY = 2.6;
export const BAY_DEPTH = 5;
const LANE_HALF = 2.65;
/** Below this one cannot pass under a ramp (m) */
const HEADROOM = 2.2;

type Seg = readonly [ax: number, az: number, bx: number, bz: number];
export const segments = (r: Ring, closed: boolean): Seg[] => {
  const out: Seg[] = [];
  for (let i = closed ? 0 : 2; i < r.length; i += 2) { const j = (i + r.length - 2) % r.length; out.push([r[j], r[j + 1], r[i], r[i + 1]]); }
  return out;
};
function toSegment(x: number, z: number, [ax, az, bx, bz]: Seg): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const opens = (g: Gap, y: number): boolean => Math.abs(g.y - y) < 1.4;
/** What is left of an edge at height `y` once the gaps are taken out */
export function cut([ax, az, bx, bz]: Seg, y: number, gaps: readonly Gap[]): Seg[] {
  const [dx, dz] = [bx - ax, bz - az];
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return [];
  let parts: Array<[number, number]> = [[0, 1]];
  for (const g of gaps) {
    if (!opens(g, y)) continue;
    const m = ((g.x - ax) * dx + (g.z - az) * dz) / (len * len);
    const d = Math.hypot(ax + dx * m - g.x, az + dz * m - g.z);
    if (d >= g.r) continue;
    const w = Math.sqrt(g.r * g.r - d * d) / len;
    parts = parts.flatMap(([a, b]): Array<[number, number]> => [[a, Math.min(b, m - w)], [Math.max(a, m + w), b]]).filter(([a, b]) => (b - a) * len > 0.05);
  }
  return parts.map(([a, b]) => [ax + dx * a, az + dz * a, ax + dx * b, az + dz * b]);
}

/** Heights between which a shell is closed at a point */
export function closedAt(x: number, z: number, y0: number, y1: number, gaps: readonly Gap[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let from = y0;
  for (const g of gaps.filter((o) => Math.hypot(o.x - x, o.z - z) < o.r).sort((a, b) => a.y - b.y)) {
    if (g.y - 0.3 > from + 0.1) out.push([from, g.y - 0.3]);
    from = Math.max(from, g.y + (g.h ?? 3.2));
  }
  if (y1 > from + 0.1) out.push([from, y1]);
  return out;
}

/** Points along a line, climbing evenly by its length between the two flat ends */
export function graded(line: Ring, y0: number, y1: number, flat0 = 0, flat1 = 0): number[] {
  const at = [0];
  for (const [ax, az, bx, bz] of segments(line, false)) at.push(at[at.length - 1] + Math.hypot(bx - ax, bz - az));
  const total = at[at.length - 1];
  return at.flatMap((s, i) => [line[i * 2], line[i * 2 + 1], y0 + (y1 - y0) * Math.max(0, Math.min(1, (s - flat0) / (total - flat0 - flat1)))]);
}

/** Round ramp through the given [angle in degrees, height] */
export function helix(x: number, z: number, r: number, stops: ReadonlyArray<readonly [number, number]>, step = 15): number[] {
  const out: number[] = [];
  const add = (a: number, y: number) => out.push(x + r * Math.cos((a * Math.PI) / 180), z + r * Math.sin((a * Math.PI) / 180), y);
  add(...stops[0]);
  for (let i = 1; i < stops.length; i++) {
    const [[a, y], [b, w]] = [stops[i - 1], stops[i]];
    const n = Math.max(1, Math.round(Math.abs(b - a) / step));
    for (let k = 1; k <= n; k++) add(a + ((b - a) * k) / n, y + ((w - y) * k) / n);
  }
  return out;
}

export const arc = (x: number, z: number, r: number, a0: number, a1: number, n: number): Ring => Array.from({ length: n + 1 }, (_, i) => {
  const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
  return [x + r * Math.cos(a), z + r * Math.sin(a)];
}).flat();

/** Left and right side of a ramp, mitred at its corners: `out` metres off the middle */
export function side(pts: readonly number[], out: number): Ring {
  const n = pts.length / 3;
  const r: Ring = [];
  for (let i = 0; i < n; i++) {
    const [p, q] = [Math.max(0, i - 1) * 3, Math.min(n - 1, i + 1) * 3];
    const norm = (a: number, b: number): [number, number] => { const [dx, dz] = [pts[b] - pts[a], pts[b + 1] - pts[a + 1]]; const l = Math.hypot(dx, dz) || 1; return [dz / l, -dx / l]; };
    const [a, b] = [i ? norm(p, i * 3) : norm(i * 3, q), i < n - 1 ? norm(i * 3, q) : norm(p, i * 3)];
    const [mx, mz] = [a[0] + b[0], a[1] + b[1]];
    const f = out / Math.max(0.5, (mx * a[0] + mz * a[1]) / Math.hypot(mx, mz)) / Math.hypot(mx, mz);
    r.push(pts[i * 3] + mx * f, pts[i * 3 + 1] + mz * f);
  }
  return r;
}

export interface Bay { x: number; z: number; /** Where the nose points: forward is (sin, cos) */ yaw: number }
const BODY = [-1.2, 0, 1.2].flatMap((a) => [-2.45, 0, 2.45].map((b) => [a, b] as const));

/** Bays on both sides of the lanes, wherever one fits */
export function baysOf(f: Floor): Bay[] {
  if (f.bare) return [];
  const half = f.half ?? LANE_HALF;
  const rows = f.lanes.flatMap((l) => segments(l, false));
  const lanes = [...rows, ...(f.ways ?? []).flatMap((l) => segments(l, false))];
  const solid = [...(f.holes ?? []), ...(f.clear ?? []), ...(f.blocks ?? []).map((b) => b.ring)];
  const out: Bay[] = [];
  const fits = (b: Bay): boolean => {
    const [s, c] = [Math.sin(b.yaw), Math.cos(b.yaw)];
    for (const [u, v] of BODY) {
      const [x, z] = [b.x + u * c + v * s, b.z - u * s + v * c];
      if (!inside(x, z, f.ring) || solid.some((r) => inside(x, z, r)) || lanes.some((l) => toSegment(x, z, l) < half)) return false;
    }
    return !out.some((o) => {
      const [dx, dz] = [b.x - o.x, b.z - o.z];
      if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return false;
      const across = Math.abs(Math.sin(b.yaw - o.yaw)) > 0.2;
      const [os, oc] = [Math.sin(o.yaw), Math.cos(o.yaw)];
      return Math.abs(dx * oc - dz * os) < (across ? 3.8 : BAY - 0.05) && Math.abs(dx * os + dz * oc) < (across ? 3.8 : BAY_DEPTH - 0.1);
    });
  };
  for (const [ax, az, bx, bz] of rows.sort((p, q) => Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))) {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 6) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const off = half + 0.05 + BAY_DEPTH / 2;
    for (const e of [-1, 1]) {
      // Rows start wherever there is room, then go on bay by bay
      for (let d = BAY / 2; d <= len - BAY / 2;) {
        const b = { x: ax + ux * d - uz * off * e, z: az + uz * d + ux * off * e, yaw: Math.atan2(-uz * e, ux * e) };
        if (fits(b)) { out.push(b); d += BAY; } else d += 0.4;
      }
    }
  }
  return out;
}

/** Pillars under a floor: at every third bay, beside its open end */
export function pillarsOf(f: Floor, bays: readonly Bay[]): Array<readonly [number, number]> {
  if (f.ceil === undefined) return [];
  const out: Array<readonly [number, number]> = [];
  for (const b of bays) {
    const [s, c] = [Math.sin(b.yaw), Math.cos(b.yaw)];
    const p = [b.x + (BAY / 2) * c - 1.7 * s, b.z - (BAY / 2) * s - 1.7 * c] as const;
    if (inside(p[0], p[1], f.ring) && !out.some((o) => Math.hypot(o[0] - p[0], o[1] - p[1]) < 7)) out.push(p);
  }
  return out;
}

/** Covers a floor with strips; they may run out over its slanted edges, where a railing stands anyway, never over a hole */
function strips(f: Floor): Array<readonly [Seg, number]> {
  const long = [...segments(f.holes?.[0] ?? f.ring, true)].sort((p, q) => Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))[0];
  const l = Math.hypot(long[2] - long[0], long[3] - long[1]);
  const [ux, uz] = [(long[2] - long[0]) / l, (long[3] - long[1]) / l];
  const flat = (r: Ring): Ring => { const o: Ring = []; for (let i = 0; i < r.length; i += 2) o.push(r[i] * ux + r[i + 1] * uz, r[i + 1] * ux - r[i] * uz); return o; };
  const ring = flat(f.ring);
  const holes = (f.holes ?? []).map(flat);
  const vs = (r: Ring) => r.filter((_, i) => i % 2);
  const ends = [Math.min(...vs(ring)), Math.max(...vs(ring))];
  const marks = [...ends, ...holes.flatMap(vs)].sort((a, b) => a - b);
  const spans = (r: Ring, v: number): number[] => segments(r, true).filter((s) => s[1] > v !== s[3] > v).map((s) => s[0] + ((s[2] - s[0]) * (v - s[1])) / (s[3] - s[1])).sort((a, b) => a - b);
  const out: Array<readonly [Seg, number]> = [];
  for (let m = 1; m < marks.length; m++) {
    const w = marks[m] - marks[m - 1];
    if (w < 0.05) continue;
    const n = Math.ceil(w / 2.8);
    const r = w / n / 2;
    for (let i = 0; i < n; i++) {
      const v = marks[m - 1] + r * (2 * i + 1);
      // Joined over the width of the strip
      const all = [-0.98, -0.5, 0, 0.5, 0.98].flatMap((k) => { const s = spans(ring, v + r * k); return s.flatMap((a, j) => (j % 2 ? [] : [[a, s[j + 1]] as [number, number]])); }).sort((a, b) => a[0] - b[0]);
      let parts: Array<[number, number]> = [];
      for (const [a, b] of all) { const p = parts[parts.length - 1]; if (p && a <= p[1]) p[1] = Math.max(p[1], b); else parts.push([a, b]); }
      for (const h of holes) { const s = spans(h, v); if (s.length === 2) parts = parts.flatMap(([a, b]): Array<[number, number]> => [[a, Math.min(b, s[0])], [Math.max(a, s[1]), b]]).filter(([a, b]) => b > a); }
      for (const [a, b] of parts) {
        const [p, q] = [a + Math.min(0.3, (b - a) / 3), b - Math.min(0.3, (b - a) / 3)];
        out.push([[p * ux - v * uz, p * uz + v * ux, q * ux - v * uz, q * uz + v * ux], r]);
      }
    }
  }
  return out;
}

/** What physics needs of a car park, to be spread into its `Site` */
export function carParkSite(p: CarPark): { plates: Plate[]; rails: Rail[]; bays: number[] } {
  const G = p.ground;
  const plates: Plate[] = [];
  const rails: Rail[] = [];
  const bays: number[] = [];
  const rail = ([ax, az, bx, bz]: Seg, lo: number, hi: number) => rails.push({ ax, az, bx, bz, lo: lo <= -900 ? -1000 : G + lo, hi: G + hi });
  for (const f of p.floors) {
    if (f.y > 0) for (const [[ax, az, bx, bz], half] of strips(f)) plates.push({ ax, az, bx, bz, ya: G + f.y, yb: G + f.y, half });
    const lo = f.y > 0 || p.under ? f.y - 0.4 : -1000;
    const hi = f.edge === 'wall' ? f.y + (f.ceil ?? 3) : f.y + RAILING;
    if (f.edge !== 'none') for (const s of segments(f.ring, true)) for (const c of cut(s, f.y, p.gaps)) rail(c, lo, hi);
    for (const h of f.holes ?? []) for (const s of segments(h, true)) for (const c of cut(s, f.y, p.gaps)) rail(c, lo, f.y + RAILING);
    for (const b of f.blocks ?? []) for (const s of segments(b.ring, true)) rail(s, lo, f.y + Math.max(1.2, b.h));
    const list = baysOf(f);
    for (const b of list) bays.push(b.x, b.z, b.yaw, G + f.y);
    for (const [x, z] of pillarsOf(f, list)) { rail([x - 0.22, z, x + 0.22, z], lo, f.y + f.ceil!); rail([x, z - 0.22, x, z + 0.22], lo, f.y + f.ceil!); }
  }
  for (const r of p.ramps) {
    const n = r.pts.length / 3;
    const y = (i: number) => r.pts[i * 3 + 2];
    const base = Math.min(y(0), y(n - 1));
    for (let i = 1; i < n; i++) {
      const [a, b] = [(i - 1) * 3, i * 3];
      if (!p.under) plates.push({ ax: r.pts[a], az: r.pts[a + 1], bx: r.pts[b], bz: r.pts[b + 1], ya: G + y(i - 1), yb: G + y(i), half: r.half });
    }
    const foot = (h: number) => (h - base > HEADROOM ? h - SLAB : base < 1 && !p.under ? -1000 : base - 0.4);
    if (!r.open) for (const e of [-1, 1]) segments(side(r.pts, e * r.half), false).forEach((s, i) => {
      const [h, w] = [y(i), y(i + 1)];
      for (const c of cut(s, (h + w) / 2, p.gaps)) rail(c, foot(Math.min(h, w)), Math.max(h, w) + RAILING);
    });
    if (r.cap) {
      const i = r.cap === 'end' ? n - 1 : 0;
      const [a, b] = [side(r.pts, r.half), side(r.pts, -r.half)];
      rail([a[i * 2], a[i * 2 + 1], b[i * 2], b[i * 2 + 1]], foot(y(i)), y(i) + RAILING);
    }
  }
  for (const s of p.shells ?? []) for (const e of segments(s.ring, true)) for (const [lo, hi] of closedAt((e[0] + e[2]) / 2, (e[1] + e[3]) / 2, s.y0, s.y1, p.gaps)) rail(e, lo <= 0 ? -1000 : lo, hi);
  return { plates, rails, bays };
}

/** An outline of any shape made `d` metres wider all round */
export function widened(r: Ring, d: number): Ring {
  const n = r.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
  const s = Math.sign(area) * d;
  const normal = (i: number): [number, number] => {
    const [a, b] = [(i + n) % n, (i + 1) % n];
    const [dx, dz] = [r[b * 2] - r[a * 2], r[b * 2 + 1] - r[a * 2 + 1]];
    const l = Math.hypot(dx, dz) || 1;
    return [dz / l, -dx / l];
  };
  return Array.from({ length: n }, (_, i) => {
    const [[ax, az], [bx, bz]] = [normal(i - 1), normal(i)];
    const f = s / Math.max(0.4, 1 + ax * bx + az * bz);
    return [r[i * 2] + (ax + bx) * f, r[i * 2 + 1] + (az + bz) * f];
  }).flat();
}
