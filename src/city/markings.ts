import type { Builder, RGB } from './tileMesh';
import { L_CROSSING, L_KERB, L_MARKED, L_ONEWAY, L_SIGNALS, LINE, PAVE, TILE_SIZE, TURN, type Ring, type TileLine } from './tileFormat.ts';

/**
 * Road markings, made from the tile, the lights and the bus stops: lane, edge and stop lines, zebras, cycle crossings,
 * give-way triangles, turn arrows, bus stops, bicycles on cycleways; and the iron in the road. Patterns follow the
 * Polish ones (P-1, P-4, P-7, P-8, P-10, P-11, P-13, P-14, P-15, P-17, P-23). Lanes and turn
 * arrows are those of the map (`lanes` of a line, scripts/city/lay-lanes.mjs); where it does not know them, arrows show
 * the ways that really leave the junction, shared out over the lanes as usual.
 */
const HALF = TILE_SIZE / 2;
/** Hard shoulder of a motorway, and the strip left of its fast lane (m); `build-tiles.mjs` adds 3 m for them */
export const SHOULDER = 2.5;
export const MARGIN = 0.5;
/** Lane lines turn solid this far before a zebra (m) */
const APPROACH = 20;

export interface PaintedDeck extends TileLine { y: number[]; tilt?: ArrayLike<number> }
interface Mark {
  /** To the right of the middle (m); per point of the line where its lanes change */
  offset: number | number[];
  on: number; gap: number; width: number; edge?: boolean;
  /** Edges of the narrower lane beside it, per point: no line where that one has yet to open */
  room?: number[];
}
type Edges = (p: Ring, width: number, offset: number | number[]) => number[];
interface Tools {
  edges: Edges;
  ribbon: (b: Builder, p: Ring, width: number, c: RGB, caps: boolean, offset?: number | number[]) => void;
  ground: (x: number, z: number) => number;
  paint: RGB;
  iron: RGB;
  rim: RGB;
  /** Stop lines at the lights: x, z, direction of travel */
  stops: readonly number[];
  /** Posts of bus stops: x, z */
  buses: readonly number[];
}
interface Road { ax: number; az: number; dx: number; dz: number; len: number; y0: number; y1: number; /** Width here */ w: number; line: TileLine }
interface Zebra { x: number; z: number; dx: number; dz: number; /** Along the street, across it */ clear: number; half: number }

/** Edges of the part one drives on, and the lanes in it, both directions together; `back`: how many of them come towards us, -1 = nobody knows */
function lanesOf(l: TileLine): { left: number; right: number; lanes: number; back: number; shoulder: boolean } {
  const one = (l.flags & L_ONEWAY) !== 0;
  const side = l.width / 2;
  const shoulder = l.kind === LINE.motorway && one && l.width > 6;
  const [left, right] = shoulder ? [MARGIN - side, side - SHOULDER] : [-side, side];
  if (l.lanes) return { left, right, lanes: l.lanes.back + l.lanes.fwd, back: l.lanes.back, shoulder };
  const lanes = !(l.flags & L_MARKED) || (!one && l.width < 5.4) ? 1 : Math.max(one ? 1 : 2, Math.round((right - left) / (shoulder ? 3.7 : 3.4)));
  return { left, right, lanes, back: one ? 0 : lanes % 2 ? -1 : lanes / 2, shoulder };
}

/** What is painted along a road of this width; offsets to the right of its direction */
function marksOf(l: TileLine): Mark[] {
  const one = (l.flags & L_ONEWAY) !== 0;
  const fast = l.kind >= LINE.trunk;
  const marked = (l.flags & L_MARKED) !== 0 || (l.lanes !== undefined && l.lanes.back + l.lanes.fwd > 1);
  if ((!marked && !fast) || l.pave === PAVE.setts || l.pave === PAVE.gravel) return [];
  const out: Mark[] = [];
  const { left, right, lanes, back, shoulder } = lanesOf(l);
  const bounds = l.bounds && l.bounds.length * 2 === l.pts.length ? l.bounds : null;
  const moved = (v: number | number[], by: number) => (typeof v === 'number' ? v + by : v.map((q) => q + by));
  // Long gaps outside towns
  const [on, gap] = fast || !(l.flags & L_KERB) ? [4, 8] : [2, 4];
  for (let i = 1; i < lanes; i++) {
    const offset = bounds ? bounds.map((q) => q[i]) : left + ((right - left) * i) / lanes;
    const room = bounds?.map((q) => Math.min(q[i] - q[i - 1], q[i + 1] - q[i]));
    // The middle stays where it is, whatever opens beside it
    if (!one && i === back && lanes > 2) for (const s of [-0.14, 0.14]) out.push({ offset: moved(offset, s), on: 1, gap: 0, width: 0.12 });
    else out.push({ offset, on, gap, width: 0.14, room: !one && i === back ? undefined : room });
  }
  if (fast || (l.kind >= LINE.secondary && !(l.flags & L_KERB))) {
    const half = bounds && l.widths ? l.widths.map((w) => w / 2) : null;
    const outer: Array<number | number[]> = bounds && half ? (shoulder ? [bounds.map((q) => q[0]), bounds.map((q) => q[lanes])] : [half.map((h) => 0.3 - h), half.map((h) => h - 0.3)]) : shoulder ? [left, right] : [left + 0.3, right - 0.3];
    for (const offset of outer) out.push({ offset, on: 1, gap: 0, width: fast ? 0.24 : 0.14, edge: true });
  }
  return out;
}

/** Turn arrows, metres ahead and to the right; every piece convex. The one to the left is the mirror image */
const AHEAD = [[0, -0.08, 3.2, -0.08, 3.2, 0.08, 0, 0.08], [3.1, -0.36, 4.7, 0, 3.1, 0.36]];
const ASIDE = [[0, -0.08, 1.9, -0.08, 2.1, 0.08, 0, 0.08], [1.9, -0.08, 2.6, 0.64, 2.3, 0.64, 1.75, 0.08], [1.8, 0.6, 3.1, 0.6, 2.75, 1.3]];
/** Bicycle as its rider sees it: strokes from ahead, right to ahead, right */
const FRAME = [[0.3, -0.5, 0.72, -0.2], [0.72, -0.2, 0.78, 0.3], [0.3, -0.5, 0.32, -0.02], [0.32, -0.02, 0.78, 0.3], [0.32, -0.02, 0.9, -0.24], [0.3, 0.5, 1, 0.26], [1, 0.26, 1, 0.42], [0.9, -0.36, 0.9, -0.12]];

/** Distances along a polyline */
class Way {
  readonly at: number[] = [0];
  readonly p: Ring;
  constructor(p: Ring) {
    this.p = p;
    for (let i = 2; i < p.length; i += 2) this.at.push(this.at[i / 2 - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  }
  get length(): number { return this.at[this.at.length - 1]; }
  /** Piece that holds `s`, and how far into it (0..1) */
  find(s: number): [number, number] {
    let i = 0;
    while (i < this.at.length - 2 && this.at[i + 1] < s) i++;
    const len = this.at[i + 1] - this.at[i];
    return [i, len ? Math.max(0, Math.min(1, (s - this.at[i]) / len)) : 0];
  }
  /** x, z, direction */
  point(s: number): [number, number, number, number] {
    const [i, t] = this.find(s);
    const [ax, az, bx, bz] = [this.p[i * 2], this.p[i * 2 + 1], this.p[i * 2 + 2], this.p[i * 2 + 3]];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    return [ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / len, (bz - az) / len];
  }
  /** Distances of both ends and all corners in between */
  corners(from: number, to: number): number[] {
    return [from, ...this.at.filter((s) => s > from + 0.05 && s < to - 0.05), to];
  }
}

/** Paints the ground at once; bridges and embankments are painted by `deck`, once they are drawn */
export function paintMarkings(b: Builder, lines: TileLine[], decks: PaintedDeck[], tools: Tools): { zebras: number[]; deck: (solid: Builder, d: PaintedDeck, lift: number) => void } {
  const { edges, ribbon, ground, paint, stops, buses } = tools;
  const CELL = 25;
  const cells = Math.ceil((TILE_SIZE + 200) / CELL);
  const roads: Road[] = [];
  const grid: number[][] = Array.from({ length: cells * cells }, () => []);
  const cell = (v: number) => Math.max(0, Math.min(cells - 1, Math.floor((v + HALF + 100) / CELL)));
  const add = (l: TileLine, y?: number[]) => {
    if (l.kind < LINE.living) return;
    for (let i = 0; i + 3 < l.pts.length; i += 2) {
      const [ax, az, bx, bz] = [l.pts[i], l.pts[i + 1], l.pts[i + 2], l.pts[i + 3]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const w = l.widths ? (l.widths[i / 2] + l.widths[i / 2 + 1]) / 2 : l.width;
      const pad = w / 2 + 1;
      for (let q = cell(Math.min(ax, bx) - pad); q <= cell(Math.max(ax, bx) + pad); q++) for (let r = cell(Math.min(az, bz) - pad); r <= cell(Math.max(az, bz) + pad); r++) grid[q * cells + r].push(roads.length);
      roads.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len, y0: y ? y[i / 2] : NaN, y1: y ? y[i / 2 + 1] : NaN, w, line: l });
    }
  };
  for (const l of lines) add(l);
  for (const d of decks) add(d, d.y);
  /** `y`: height of the place, NaN = on the ground. A road above or below does not matter */
  const level = (r: Road, t: number, x: number, z: number, y: number): boolean => {
    if (Number.isNaN(r.y0) && Number.isNaN(y)) return true;
    const own = Number.isNaN(y) ? ground(x, z) : y;
    return Math.abs((Number.isNaN(r.y0) ? ground(x, z) : r.y0 + ((r.y1 - r.y0) * t) / r.len) - own) < 1.5;
  };
  /** Distance to the nearest street that crosses the direction dx, dz within `reach` of its edge, and where along dx, dz it lies */
  const crossing = (x: number, z: number, dx: number, dz: number, reach: number, y = NaN): number | null => {
    let [best, where]: [number, number | null] = [reach, null];
    for (let q = cell(x - reach); q <= cell(x + reach); q++) for (let r = cell(z - reach); r <= cell(z + reach); r++) for (const k of grid[q * cells + r]) {
      const o = roads[k];
      if (Math.abs(o.dx * dz - o.dz * dx) < 0.4) continue;
      const t = Math.max(0, Math.min(o.len, (x - o.ax) * o.dx + (z - o.az) * o.dz));
      const [px, pz] = [o.ax + o.dx * t - x, o.az + o.dz * t - z];
      const d = Math.hypot(px, pz) - o.w / 2;
      if (d < best && level(o, t, x, z, y)) { best = d; where = px * dx + pz * dz; }
    }
    return where;
  };
  /** Does another road lie over this place, as where a slip road joins? Lane lines give way to wider roads only, edge lines to all */
  const covered = (x: number, z: number, y: number, l: TileLine, edge: boolean): boolean => {
    for (const k of grid[cell(x) * cells + cell(z)]) {
      const o = roads[k];
      if (o.line === l || (!edge && o.w < l.width + 0.5)) continue;
      const t = (x - o.ax) * o.dx + (z - o.az) * o.dz;
      if (t > 0 && t < o.len && Math.abs((x - o.ax) * o.dz - (z - o.az) * o.dx) < o.w / 2 - 0.5 && level(o, t, x, z, y)) return true;
    }
    return false;
  };

  const zebras: Zebra[] = [];
  /** Cycle crossings, in the same form */
  const cycles: Zebra[] = [];
  /** Stop lines painted so far, as in `stops` */
  const waits: number[] = [];
  /** Of each of them: how far its middle lies to the right of the place in `waits`, and its length. Painted once the cycle crossings are known */
  const bars: Array<[number, number]> = [];
  const waitsNear = (x: number, z: number, dx: number, dz: number, r: number) => {
    for (let i = 0; i < waits.length; i += 4) if (Math.hypot(waits[i] - x, waits[i + 1] - z) < r && waits[i + 2] * dx + waits[i + 3] * dz > 0.7) return true;
    return false;
  };
  const bar = (x: number, z: number, dx: number, dz: number, length: number, width: number) => ribbon(b, [x - (dx * length) / 2, z - (dz * length) / 2, x + (dx * length) / 2, z + (dz * length) / 2], width, paint, false);
  for (const f of lines) {
    if (!(f.flags & L_CROSSING)) continue;
    for (let i = 0; i + 3 < f.pts.length; i += 2) {
      const [px, pz] = [f.pts[i], f.pts[i + 1]];
      const [fx, fz] = [f.pts[i + 2] - px, f.pts[i + 3] - pz];
      for (let q = cell(Math.min(px, px + fx)); q <= cell(Math.max(px, px + fx)); q++) for (let r = cell(Math.min(pz, pz + fz)); r <= cell(Math.max(pz, pz + fz)); r++) for (const k of grid[q * cells + r]) {
        const { ax, az, dx, dz, len, line: l, y0, w: wide } = roads[k];
        if (!Number.isNaN(y0)) continue; // on a bridge
        const det = fx * dz - fz * dx;
        if (Math.abs(det) < 0.5 * Math.hypot(fx, fz)) continue;
        const t = ((ax - px) * dz - (az - pz) * dx) / det; // along the footway
        const s = ((ax - px) * fz - (az - pz) * fx) / det; // along the street
        // Points shared by two pieces belong to one of them; the ends of ways are rounded to 2 cm
        if (t < -0.02 || t > 1.02 || s < -0.05 || s > len + 0.05) continue;
        const [x, z] = [px + fx * t, pz + fz * t];
        // Where a slip road runs into the street, one zebra for both
        if (zebras.some((m) => Math.hypot(m.x - x, m.z - z) < 1.5) || covered(x, z, NaN, l, false)) continue;
        const half = wide / 2;
        const long = l.kind >= LINE.tertiary ? 4 : 3;
        const lights = (f.flags & L_SIGNALS) !== 0 && l.kind >= LINE.tertiary;
        zebras.push({ x, z, dx, dz, clear: long / 2 + (lights ? 1.7 : 0.6), half: half + 1 });
        const skew = (fx * dx + fz * dz) / (fx * -dz + fz * dx); // the footway may cross at an angle
        const n = Math.max(2, Math.floor(wide - 0.7));
        for (let m = 0; m < n; m++) { const o = m - (n - 1) / 2; bar(x - dz * o + dx * o * skew, z + dx * o + dz * o * skew, dx, dz, long, 0.5); }
        if (!lights) continue;
        const back = long / 2 + 1.5;
        // Only the lanes that come towards it
        const { lanes, back: against } = lanesOf(l);
        const mid = against > 0 ? (wide * against) / lanes - half : 0;
        const stop = (side: number, o: number, w: number) => {
          const [sx, sz] = [x - dx * back * side, z - dz * back * side];
          waits.push(sx, sz, dx * side, dz * side);
          bars.push([o * side, w]);
        };
        if (l.flags & L_ONEWAY) { stop(1, 0, wide - 0.4); continue; }
        // One waits before the zebra that lies before the junction
        const junction = crossing(x, z, dx, dz, 22);
        if (junction === null || junction >= 0) stop(1, (mid + half) / 2, half - mid - 0.4);
        if (junction === null || junction < 0) stop(-1, (mid - half) / 2, mid + half - 0.4);
      }
    }
  }
  // Where the cars wait at the lights, also without a zebra the map knows to have them
  for (let i = 0; i < stops.length; i += 4) {
    let [x, z] = [stops[i], stops[i + 1]];
    const [ux, uz] = [stops[i + 2], stops[i + 3]];
    let [road, best]: [Road | null, number] = [null, 1.5];
    for (const k of grid[cell(x) * cells + cell(z)]) {
      const o = roads[k];
      const t = (x - o.ax) * o.dx + (z - o.az) * o.dz;
      const d = Math.abs((x - o.ax) * o.dz - (z - o.az) * o.dx);
      if (Number.isNaN(o.y0) && d < best && t > -0.5 && t < o.len + 0.5 && Math.abs(o.dx * ux + o.dz * uz) > 0.9) { best = d; road = o; }
    }
    if (!road || road.line.pave === PAVE.gravel) continue;
    const side = road.dx * ux + road.dz * uz > 0 ? 1 : -1;
    const [dx, dz] = [road.dx * side, road.dz * side];
    // Never on the zebra itself
    for (const m of zebras) {
      const s = (m.x - x) * dx + (m.z - z) * dz;
      if (Math.abs(s) < 3.5 && Math.abs((m.z - z) * dx - (m.x - x) * dz) < m.half) { x += dx * (s - 3.5); z += dz * (s - 3.5); break; }
    }
    if (waitsNear(x, z, dx, dz, 8)) continue;
    waits.push(x, z, dx, dz);
    const w = road.w;
    const { lanes, back } = lanesOf(road.line);
    const own = back > 0 ? (w * (side > 0 ? lanes - back : back)) / lanes : w / 2;
    bars.push(road.line.flags & L_ONEWAY ? [0, w - 0.4] : [(w - own) / 2, own - 0.4]);
  }
  // Cycle crossings (P-11): two rows of squares where a cycleway runs over a street
  for (const f of lines) {
    if (f.kind !== LINE.cycleway) continue;
    for (let i = 0; i + 3 < f.pts.length; i += 2) {
      const [px, pz] = [f.pts[i], f.pts[i + 1]];
      const long = Math.hypot(f.pts[i + 2] - px, f.pts[i + 3] - pz);
      if (long < 0.05) continue;
      const [ux, uz] = [(f.pts[i + 2] - px) / long, (f.pts[i + 3] - pz) / long];
      const near = new Set<number>();
      for (let q = cell(Math.min(px, px + ux * long)); q <= cell(Math.max(px, px + ux * long)); q++) for (let r = cell(Math.min(pz, pz + uz * long)); r <= cell(Math.max(pz, pz + uz * long)); r++) for (const k of grid[q * cells + r]) near.add(k);
      for (const k of near) {
        const { ax, az, dx, dz, len, line: l, y0 } = roads[k];
        if (!Number.isNaN(y0) || l.kind < LINE.residential || l.kind >= LINE.trunk || l.pave === PAVE.setts || l.pave === PAVE.gravel) continue;
        const det = ux * dz - uz * dx;
        if (Math.abs(det) < 0.6) continue;
        const t = ((ax - px) * dz - (az - pz) * dx) / det;
        const s = ((ax - px) * uz - (az - pz) * ux) / det;
        if (t < -0.02 || t > long + 0.02 || s < -0.05 || s > len + 0.05) continue;
        const [x, z] = [px + ux * t, pz + uz * t];
        const w = Math.max(1.8, Math.min(3, f.width)) / 2;
        const clear = w / Math.abs(det) + 0.5;
        // A zebra the cyclists share, or the same crossing again
        if ([...zebras, ...cycles].some((m) => Math.abs((m.x - x) * dx + (m.z - z) * dz) < m.clear + clear - 0.7 && Math.abs((m.z - z) * dx - (m.x - x) * dz) < m.half) || covered(x, z, NaN, l, false)) continue;
        cycles.push({ x, z, dx, dz, clear, half: l.width / 2 + 1 });
        for (const o of [-w, w]) {
          // Each row from kerb to kerb, also at an angle
          const mid = (o * (ux * dx + uz * dz)) / det;
          const n = Math.floor((l.width / Math.abs(det) - 0.3) / 1);
          for (let m = 0; m < n; m++) { const a = mid + m - (n - 1) / 2; bar(x + ux * a - uz * o, z + uz * a + ux * o, ux, uz, 0.5, 0.5); }
        }
      }
    }
  }
  // Stop lines, moved back where a cycle crossing comes first
  bars.forEach(([o, w], i) => {
    const [dx, dz] = [waits[i * 4 + 2], waits[i * 4 + 3]];
    for (const m of cycles) {
      const [x, z] = [waits[i * 4], waits[i * 4 + 1]];
      const s = (m.x - x) * dx + (m.z - z) * dz;
      if (Math.abs(s) > m.clear + 0.5 || Math.abs((m.z - z) * dx - (m.x - x) * dz) > m.half) continue;
      waits[i * 4] += dx * (s - m.clear - 0.8);
      waits[i * 4 + 1] += dz * (s - m.clear - 0.8);
    }
    bar(waits[i * 4] - dz * o, waits[i * 4 + 1] + dx * o, -dz, dx, w, 0.4);
  });
  /** How far ahead the next zebra or stop line across this street lies, Infinity = none near; behind: negative `dx`, `dz` */
  const ahead = (x: number, z: number, dx: number, dz: number): number => {
    let best = Infinity;
    for (const m of zebras) {
      const s = (m.x - x) * dx + (m.z - z) * dz;
      if (s >= 0 && s < best && s < 60 && Math.abs((m.z - z) * dx - (m.x - x) * dz) < m.half && Math.abs(m.dx * dx + m.dz * dz) > 0.85) best = s;
    }
    for (let i = 0; i < waits.length; i += 4) {
      const s = (waits[i] - x) * dx + (waits[i + 1] - z) * dz;
      if (s >= 0 && s < best && Math.abs((waits[i + 1] - z) * dx - (waits[i] - x) * dz) < 5 && waits[i + 2] * dx + waits[i + 3] * dz > 0.85) best = s;
    }
    return best;
  };
  const free = (x: number, z: number, dx: number, dz: number, y = NaN) => {
    if (Number.isNaN(y)) for (const list of [zebras, cycles]) for (const m of list) if (Math.abs((x - m.x) * m.dx + (z - m.z) * m.dz) < m.clear && Math.abs((z - m.z) * m.dx - (x - m.x) * m.dz) < m.half) return false;
    return crossing(x, z, dx, dz, 1.5, y) === null;
  };

  /** Of a value per point of a line, or one for all of it */
  const along = (way: Way, v: number | number[], s: number): number => { if (typeof v === 'number') return v; const [i, t] = way.find(s); return v[i] + (v[i + 1] - v[i]) * t; };
  /** Calls `put` with every stretch to paint for one mark of a road: from, to in metres along it */
  const stretches = (l: TileLine, way: Way, y: ((s: number) => number) | null, m: Mark, put: (from: number, to: number) => void) => {
    const total = way.length;
    if (total < 0.5) return;
    let [from, to] = [0, -1];
    const flush = () => { if (to - from > 0.3) put(from, to); to = -1; };
    // A whole number of dashes to a way, half a gap at both ends: the pattern runs on into the next way
    const n = m.gap ? Math.max(1, Math.round(total / (m.on + m.gap))) : Math.ceil(total);
    const step = total / n;
    const on = m.gap ? (step * m.on) / (m.on + m.gap) : step;
    const clear = (s: number) => {
      const [cx, cz, dx, dz] = way.point(s);
      const off = along(way, m.offset, s);
      const [x, z] = [cx - dz * off, cz + dx * off];
      if (m.room && along(way, m.room, s) < 1.6) return false;
      const h = y ? y(s) : NaN;
      return Math.abs(cx) <= HALF && Math.abs(cz) <= HALF && free(x, z, dx, dz, h) && !covered(x, z, h, l, !!m.edge);
    };
    const paintOn = (a: number, z: number) => { if (to < 0) from = a; else if (a - to > 0.01) { flush(); from = a; } to = z; };
    for (let i = 0; i < n; i++) {
      const [a, mid] = [i * step, (i + 0.5) * step];
      if (m.gap) {
        const [cx, cz, dx, dz] = way.point(mid);
        const solid = !y && (ahead(cx, cz, dx, dz) < APPROACH || (!(l.flags & L_ONEWAY) && ahead(cx, cz, -dx, -dz) < APPROACH));
        if (solid) {
          const k = Math.ceil(step);
          for (let j = 0; j < k; j++) if (clear(a + ((j + 0.5) * step) / k)) paintOn(a + (j * step) / k, a + ((j + 1) * step) / k);
        } else if (clear(mid) && (on < 1 || (clear(mid - on / 2 + 0.2) && clear(mid + on / 2 - 0.2)))) paintOn(mid - on / 2, mid + on / 2);
      } else if (clear(mid)) paintOn(a, a + step);
    }
    flush();
  };
  for (const l of lines) {
    if (l.kind < LINE.tertiary) continue;
    const marks = marksOf(l);
    if (!marks.length) continue;
    const way = new Way(l.pts);
    for (const m of marks) stretches(l, way, null, m, (from, to) => {
      const at = way.corners(from, to);
      ribbon(b, at.flatMap((s) => way.point(s).slice(0, 2)), m.width, paint, false, at.map((s) => along(way, m.offset, s)));
    });
  }

  // Give way (P-13): where a lesser street meets a main one, or anything meets a roundabout. Teeth point at who has to wait
  const round = new Set(lines.filter((l) => {
    if (!(l.flags & L_ONEWAY) || l.kind < LINE.residential || l.pts.length < 6) return false;
    let [turn, len] = [0, 0];
    for (let i = 2; i < l.pts.length; i += 2) {
      const [ux, uz] = [l.pts[i] - l.pts[i - 2], l.pts[i + 1] - l.pts[i - 1]];
      len += Math.hypot(ux, uz);
      if (i + 3 < l.pts.length) { const [vx, vz] = [l.pts[i + 2] - l.pts[i], l.pts[i + 3] - l.pts[i + 1]]; turn += Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz); }
    }
    return turn < -0.35 && len / -turn < 40; // to the left, as one drives round it
  }));
  const given: number[] = [];
  for (const l of lines) {
    if (l.kind < LINE.residential || l.kind >= LINE.trunk || l.pave === PAVE.setts || l.pave === PAVE.gravel || round.has(l)) continue;
    let way: Way | null = null;
    for (let i = 0; i < l.pts.length; i += 2) {
      const [jx, jz] = [l.pts[i], l.pts[i + 1]];
      if (Math.abs(jx) > HALF + 30 || Math.abs(jz) > HALF + 30) continue;
      let main: Road | null = null;
      for (const k of grid[cell(jx) * cells + cell(jz)]) {
        const o = roads[k];
        if (o.line === l || !Number.isNaN(o.y0) || !(round.has(o.line) || (o.line.kind >= LINE.tertiary && o.line.kind > l.kind))) continue;
        const t = Math.max(0, Math.min(o.len, (jx - o.ax) * o.dx + (jz - o.az) * o.dz));
        if (Math.hypot(o.ax + o.dx * t - jx, o.az + o.dz * t - jz) < 0.15 && (!main || o.line.width > main.line.width)) main = o;
      }
      if (!main) continue;
      way ??= new Way(l.pts);
      for (const dir of [1, -1]) {
        if (dir < 0 && l.flags & L_ONEWAY) continue;
        const s0 = way.at[i / 2];
        const room = dir > 0 ? s0 : way.length - s0;
        // Back from the junction to where the main road ends
        let s = main.line.width / 2;
        const place = (d: number) => way!.point(s0 - dir * d);
        const clearing = () => { while (s < room - 4 && s < main.line.width / 2 + 9) { const [x, z, dx, dz] = place(s); if (crossing(x, z, dx, dz, 0.9) === null) break; s += 0.4; } };
        clearing();
        // Cyclists come first too
        for (const m of cycles) {
          const [x, z, dx, dz] = place(s);
          const back = ((x - m.x) * dx + (z - m.z) * dz) * dir;
          if (Math.abs(back) < m.clear + 0.8 && Math.abs((z - m.z) * m.dx - (x - m.x) * m.dz) < m.half) s += back + m.clear + 0.1;
        }
        clearing();
        // Between two carriageways, or at a junction wider than its map: nothing
        if (s >= room - 4 || s >= main.line.width / 2 + 9) continue;
        const [x, z, ux, uz] = place(s);
        const [dx, dz] = [ux * dir, uz * dir];
        const [bx, bz] = place(s + 4);
        if (Math.abs(x) > HALF || Math.abs(z) > HALF || crossing(bx, bz, dx, dz, 0.5) !== null) continue;
        if (zebras.some((m) => Math.abs((x - m.x) * dx + (z - m.z) * dz) < m.clear + 0.8 && Math.abs((z - m.z) * dx - (x - m.x) * dz) < m.half)) continue;
        // Between the carriageways of a wide junction nobody waits
        if (!round.has(main.line) && [6, 12, 18, 24].some((q) => crossing(x - dx * q, z - dz * q, dx, dz, 0.5) !== null)) continue;
        // Lights decide there
        if (waitsNear(x, z, dx, dz, 25) || lines.some((f) => f.flags & L_SIGNALS && f.pts.some((v, q) => q % 2 === 0 && Math.hypot(v - x, f.pts[q + 1] - z) < 14))) continue;
        let twice = false;
        for (let q = 0; q < given.length; q += 2) if (Math.hypot(given[q] - x, given[q + 1] - z) < 3) twice = true;
        if (twice) continue;
        given.push(x, z);
        const one = (l.flags & L_ONEWAY) !== 0;
        const [from, to] = [one ? 0.35 - l.width / 2 : 0.2, l.width / 2 - 0.35];
        const n = Math.max(2, Math.round((to - from) / 0.75));
        const pitch = (to - from) / n;
        for (let k = 0; k < n; k++) {
          const o = from + (k + 0.5) * pitch;
          const [cx, cz] = [x - dz * o, z + dx * o];
          b.surface();
          b.drape(cx - dz * 0.25, cz + dx * 0.25, cx + dz * 0.25, cz - dx * 0.25, cx - dx * 0.7, cz - dz * 0.7, paint);
        }
        // The triangle that announces them (P-15), and a centre line where the street has none
        if (l.kind >= LINE.tertiary && s + 10 < room) {
          const [tx, tz, vx, vz] = place(s + 5);
          const [ax, az] = [vx * dir, vz * dir];
          const o = one ? 0 : l.width / 4;
          if (free(tx, tz, ax, az) && free(tx - ax * 3, tz - az * 3, ax, az)) for (const [f0, r0, f1, r1] of [[0, -0.6, 0, 0.6], [0, -0.53, -2.6, 0], [0, 0.53, -2.6, 0]]) {
            ribbon(b, [tx + ax * f0 - az * (o + r0), tz + az * f0 + ax * (o + r0), tx + ax * f1 - az * (o + r1), tz + az * f1 + ax * (o + r1)], 0.16, paint, false);
          }
        }
        if (!one && l.width >= 5 && !marksOf(l).length) {
          for (let k = 1; k < 11 && s + k + 1 < room; k++) {
            const [mx, mz, vx, vz] = place(s + k + 0.5);
            if (!free(mx, mz, vx, vz)) break;
            bar(mx, mz, vx, vz, 1.02, 0.12);
          }
        }
      }
    }
  }

  /** Convex shape on the road at x, z: pairs of metres ahead (dx, dz) and to the right, `turn` -1 = mirrored */
  const shape = (x: number, z: number, dx: number, dz: number, p: readonly number[], turn = 1) => {
    const at: number[] = [];
    for (let k = 0; k < p.length; k += 2) at.push(x + dx * p[k] - dz * p[k + 1] * turn, z + dz * p[k] + dx * p[k + 1] * turn);
    b.surface();
    b.drapePolygon(at, p.length / 2, paint);
  };

  // Turn arrows (P-8) before the lights, where there is more than one lane to choose from
  const under = (x: number, z: number, dx: number, dz: number): { road: Road; off: number } | null => {
    let found: { road: Road; off: number } | null = null;
    for (const k of grid[cell(x) * cells + cell(z)]) {
      const o = roads[k];
      const t = (x - o.ax) * o.dx + (z - o.az) * o.dz;
      const along = o.dx * dx + o.dz * dz;
      if (!Number.isNaN(o.y0) || t < -0.1 || t > o.len + 0.1 || Math.abs(along) < 0.95 || (along < 0 && o.line.flags & L_ONEWAY)) continue;
      // Of its middle, seen in the direction of travel
      const off = ((z - o.az) * o.dx - (x - o.ax) * o.dz) * Math.sign(along);
      if (Math.abs(off) < o.w / 2 && (!found || Math.abs(off) < Math.abs(found.off))) found = { road: o, off };
    }
    return found;
  };
  /** Ways out of the junction ahead: left, straight on, right */
  const exits = (x: number, z: number, dx: number, dz: number): [boolean, boolean, boolean] => {
    const SIDE = 14;
    const out: [boolean, boolean, boolean] = [false, false, false];
    let far = 0;
    const local = roads.filter((o) => Number.isNaN(o.y0) && o.line.kind >= LINE.residential).map((o) => {
      const [f0, r0] = [(o.ax - x) * dx + (o.az - z) * dz, (o.az - z) * dx - (o.ax - x) * dz];
      const [f, r] = [o.dx * dx + o.dz * dz, o.dz * dx - o.dx * dz];
      return { f0, r0, f, r, len: o.len, one: (o.line.flags & L_ONEWAY) !== 0 };
    });
    for (const o of local) for (const side of [-1, 1]) {
      if (Math.abs(o.r) < 0.5 || (o.one && o.r * side < 0)) continue;
      const t = (SIDE * side - o.r0) / o.r;
      const f = o.f0 + o.f * t;
      if (t < 0 || t > o.len || f < 0 || f > 38) continue;
      out[side + 1] = true;
      far = Math.max(far, f);
    }
    for (const o of local) {
      if (Math.abs(o.f) < 0.8 || (o.one && o.f < 0)) continue;
      const t = (far + 14 - o.f0) / o.f;
      if (t >= 0 && t <= o.len && Math.abs(o.r0 + o.r * t) < 9) out[1] = true;
    }
    return out;
  };
  for (let i = 0; i < waits.length; i += 4) {
    const [x, z, dx, dz] = [waits[i], waits[i + 1], waits[i + 2], waits[i + 3]];
    const own = under(x, z, dx, dz);
    if (!own || own.road.line.pave === PAVE.setts || own.road.line.pave === PAVE.gravel) continue;
    /** Lanes in the direction of travel; 0 = nobody can tell whose the middle one is */
    const mine = (l: TileLine, sign: number) => { const { lanes, back } = lanesOf(l); return l.flags & L_ONEWAY ? lanes : back < 0 ? 0 : sign > 0 ? lanes - back : back; };
    const n = mine(own.road.line, Math.sign(own.road.dx * dx + own.road.dz * dz));
    /** Left to right as the driver sees them */
    const signs = (l: TileLine, sign: number) => { const t = l.lanes?.turns; if (!t) return null; const q = sign > 0 ? t.slice(l.lanes!.back) : t.slice(0, l.lanes!.back).reverse(); return q.some(Boolean) ? q : null; };
    if (n < 2 && !(n === 1 && signs(own.road.line, Math.sign(own.road.dx * dx + own.road.dz * dz)))) continue;
    const [left, on, right] = exits(x, z, dx, dz);
    if (!left && !right && !own.road.line.lanes?.turns) continue;
    for (const back of [7.5, 24]) {
      const [px, pz] = [x - dx * back, z - dz * back];
      const at = under(px, pz, dx, dz);
      const sign = at ? Math.sign(at.road.dx * dx + at.road.dz * dz) : 1;
      if (!at || mine(at.road.line, sign) !== n) break;
      const known = signs(at.road.line, sign);
      if (!known && !left && !right) break;
      const [vx, vz] = [at.road.dx * sign, at.road.dz * sign];
      if (!free(px, pz, vx, vz) || !free(px + vx * 4.7, pz + vz * 4.7, vx, vz)) break;
      const whole = lanesOf(at.road.line);
      const pitch = (whole.right - whole.left) / whole.lanes;
      for (let k = 0; k < n; k++) {
        // Counted from the right edge: the lanes of the other direction may be more or fewer
        const o = (sign > 0 ? whole.right : -whole.left) - (n - k - 0.5) * pitch - at.off;
        // Not where the lane is only opening
        if (at.road.w < at.road.line.width - 1) continue;
        const [ex, ez] = [px - vz * o, pz + vx * o];
        if (covered(ex, ez, NaN, at.road.line, false)) continue;
        // Without a way straight on the lanes are split between the sides
        const goLeft = left && (on ? k === 0 : !right || k < n / 2);
        const goRight = right && (on ? k === n - 1 : !left || k >= (n - 1) / 2);
        const goOn = on && !(k === 0 && left && n > 2);
        if (known) {
          for (const [bit, p, turn] of [[TURN.on, AHEAD, 1], [TURN.left, ASIDE, -1], [TURN.right, ASIDE, 1]] as const) if (known[k] & bit) for (const q of p) shape(ex, ez, vx, vz, q, turn);
          continue;
        }
        if (goOn) for (const p of AHEAD) shape(ex, ez, vx, vz, p);
        if (goLeft) for (const p of ASIDE) shape(ex, ez, vx, vz, p, -1);
        if (goRight) for (const p of ASIDE) shape(ex, ez, vx, vz, p);
      }
    }
  }

  // Bus stops (P-17): a zigzag along the kerb, on the side where the post stands
  const served: number[] = [];
  for (let i = 0; i < buses.length; i += 2) {
    const [x, z] = [buses[i], buses[i + 1]];
    let [road, best]: [Road | null, number] = [null, 5];
    for (let q = cell(x - 12); q <= cell(x + 12); q++) for (let r = cell(z - 12); r <= cell(z + 12); r++) for (const k of grid[q * cells + r]) {
      const o = roads[k];
      const t = (x - o.ax) * o.dx + (z - o.az) * o.dz;
      const off = (z - o.az) * o.dx - (x - o.ax) * o.dz;
      const d = Math.abs(off) - o.w / 2;
      if (!Number.isNaN(o.y0) || t < -0.5 || t > o.len + 0.5 || d < -0.5 || d >= best) continue;
      best = d;
      road = o;
    }
    if (!road) continue;
    const l = road.line;
    const t = Math.max(0, Math.min(road.len, (x - road.ax) * road.dx + (z - road.az) * road.dz));
    const side = (z - road.az) * road.dx - (x - road.ax) * road.dz > 0 ? 1 : -1;
    if (l.kind < LINE.residential || l.kind >= LINE.trunk || l.width < 5 || l.pave === PAVE.setts || l.pave === PAVE.gravel || (side < 0 && l.flags & L_ONEWAY)) continue;
    const [hx, hz] = [road.ax + road.dx * t - road.dz * side * (l.width / 2), road.az + road.dz * t + road.dx * side * (l.width / 2)];
    if (served.some((v, q) => q % 2 === 0 && Math.hypot(v - hx, served[q + 1] - hz) < 30)) continue;
    served.push(hx, hz);
    const way = new Way(l.pts);
    let s0 = t;
    for (let k = 0; k + 3 < l.pts.length && !(l.pts[k] === road.ax && l.pts[k + 1] === road.az); k += 2) s0 = way.at[k / 2 + 1] + t;
    /** `a` metres past the post; near the kerb or a bus's width away */
    const turn = (a: number, k: number) => {
      const [cx, cz, dx, dz] = way.point(s0 + a * side);
      const o = side * (l.width / 2 - (k % 2 ? 2.2 : 0.3));
      return [cx - dz * o, cz + dx * o, dx, dz];
    };
    // From the post both ways, as far as the street is free
    for (const dir of [1, -1]) for (let k = 0; k < (dir > 0 ? 3 : 10); k++) {
      const [a, c] = [k * 2 * dir, (k + 1) * 2 * dir];
      if (Math.min(s0 + a * side, s0 + c * side) < 0 || Math.max(s0 + a * side, s0 + c * side) > way.length) break;
      const [p, q] = [turn(a, k), turn(c, k + 1)];
      if (!free(q[0], q[1], q[2], q[3]) || !free(p[0], p[1], p[2], p[3])) break;
      ribbon(b, [p[0], p[1], q[0], q[1]], 0.14, paint, false);
    }
  }

  // Bicycles on the cycleways (P-23), for those who ride on the right
  for (const l of lines) {
    if (l.kind !== LINE.cycleway || l.width < 1.4 || l.pave === PAVE.gravel || l.pave === PAVE.setts) continue;
    const way = new Way(l.pts);
    for (let s = Math.min(12, way.length / 2); way.length > 10 && s < way.length - 2; s += 70) for (const dir of l.flags & L_ONEWAY || l.width < 2 ? [1] : [1, -1]) {
      const [cx, cz, ux, uz] = way.point(s + dir * 2);
      const [dx, dz] = [ux * dir, uz * dir];
      const o = l.flags & L_ONEWAY || l.width < 2 ? 0 : l.width / 4;
      const size = Math.min(1, (o ? l.width / 2 : l.width) / 1.5);
      const [x, z] = [cx - dz * o, cz + dx * o];
      if (Math.abs(x) > HALF || Math.abs(z) > HALF || crossing(x, z, dx, dz, 1) !== null || crossing(x, z, -dz, dx, 1) !== null) continue;
      const put = (f: number, r: number) => [x + (dx * f - dz * r) * size, z + (dz * f + dx * r) * size];
      for (const [f0, r0, f1, r1] of FRAME) ribbon(b, [...put(f0, r0), ...put(f1, r1)], 0.07, paint, false);
      for (const r of [-0.5, 0.5]) {
        const ring = Array.from({ length: 9 }, (_, k) => put(0.3 + 0.27 * Math.sin((k * Math.PI) / 4), r + 0.27 * Math.cos((k * Math.PI) / 4))).flat();
        ribbon(b, ring, 0.07, paint, false);
      }
    }
  }

  // Manholes in the lane, drains at the kerb
  for (const l of lines) {
    if (l.kind < LINE.residential || l.kind > LINE.primary || l.pave === PAVE.gravel) continue;
    let left = 14;
    for (let i = 0; i + 3 < l.pts.length; i += 2) {
      const len = Math.hypot(l.pts[i + 2] - l.pts[i], l.pts[i + 3] - l.pts[i + 1]);
      if (len < 0.05) continue;
      const [dx, dz] = [(l.pts[i + 2] - l.pts[i]) / len, (l.pts[i + 3] - l.pts[i + 1]) / len];
      for (; left < len; left += 31) {
        const [x, z] = [l.pts[i] + dx * left, l.pts[i + 1] + dz * left];
        if (Math.abs(x) > HALF - 5 || Math.abs(z) > HALF - 5 || !free(x, z, dx, dz)) continue;
        const o = l.width * (Math.abs(Math.round(x * 3 + z)) % 2 ? 0.22 : -0.27);
        for (const [r, c] of [[0.38, tools.rim], [0.31, tools.iron]] as const) {
          const ring = Array.from({ length: 16 }, (_, k) => (k % 2 ? z + dx * o : x - dz * o) + r * (k % 2 ? Math.sin : Math.cos)(((k >> 1) * Math.PI) / 4));
          b.surface();
          b.drapePolygon(ring, 8, c);
        }
        if (!(l.flags & L_KERB)) continue;
        for (const s of [-1, 1]) {
          const [gx, gz] = [x + dx * 7 - dz * s * (l.width / 2 - 0.24), z + dz * 7 + dx * s * (l.width / 2 - 0.24)];
          if (left + 7 < len && free(gx, gz, dx, dz)) ribbon(b, [gx - dx * 0.25, gz - dz * 0.25, gx + dx * 0.25, gz + dz * 0.25], 0.34, tools.iron, false);
        }
      }
      left -= len;
    }
  }

  const deck = (solid: Builder, d: PaintedDeck, lift: number) => {
    const marks = marksOf(d);
    if (!marks.length) return;
    const way = new Way(d.pts);
    /** Of a value per point */
    const mix = (s: number, v: (k: number) => number) => { const [i, t] = way.find(s); return v(i) + (v(i + 1) - v(i)) * t; };
    for (const m of marks) stretches(d, way, (s) => mix(s, (k) => d.y[k]), m, (from, to) => {
      const at = way.corners(from, to);
      const pts = at.flatMap((s) => way.point(s).slice(0, 2));
      const e = edges(pts, m.width, at.map((s) => along(way, m.offset, s)));
      at.forEach((s, k) => {
        const y = mix(s, (q) => d.y[q]) + lift + 0.02;
        for (const side of [0, 2]) {
          const [x, z] = [e[k * 6 + side], e[k * 6 + side + 1]];
          const lean = d.tilt ? mix(s, (q) => d.tilt![q * 2]) * (x - pts[k * 2]) + mix(s, (q) => d.tilt![q * 2 + 1]) * (z - pts[k * 2 + 1]) : 0;
          solid.vert(x, y + lean, z, 0, 1, 0, paint, 1);
        }
        const n = solid.n;
        if (k) solid.quad(n - 4, n - 3, n - 1, n - 2);
      });
    });
  };
  return { zebras: zebras.flatMap((m) => [m.x, m.z]), deck };
}
