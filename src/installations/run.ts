import { HALL, type SceneObject } from '../types';
import { getGroundY, HALL_WALL_BOXES } from '../utils/geometry';

/** Ducts, pipes and cables of the hall. A route is one scene object of the kind `installation` with its points inside */
export interface InstallationRun {
  /** Index in RUN_TYPES */
  type: number;
  /** Index in the sizes of that type */
  size: number;
  /** x, height above the floor, z of each point, from the place of the object and in its own axes */
  points: RunPoint[];
}

export type RunPoint = [x: number, y: number, z: number];

export type RunLayer = 'vent' | 'cable' | 'air';

export const LAYER_NAMES: Record<RunLayer, string> = { vent: 'Wentylacja', cable: 'Przewody', air: 'Sprężone powietrze' };

interface RunSize {
  label: string;
  /** Outer width and height (m) */
  w: number;
  h: number;
}

export interface RunType {
  name: string;
  layer: RunLayer;
  shape: 'round' | 'rect';
  color: string;
  metal: boolean;
  /** Height a new route starts at (m) */
  height: number;
  sizes: RunSize[];
}

const round = (label: string, mm: number): RunSize => ({ label, w: mm / 1000, h: mm / 1000 });
const duct = (mm: number): RunSize => round(`Ø${mm}`, mm);
const rect = (w: number, h: number): RunSize => ({ label: `${w}×${h}`, w: w / 1000, h: h / 1000 });

/** Saved by place, as are the sizes: new ones only at the end */
export const RUN_TYPES: readonly RunType[] = [
  { name: 'Kanał okrągły (spiro)', layer: 'vent', shape: 'round', color: '#b9c2cb', metal: true, height: 3.2, sizes: [100, 125, 160, 200, 250, 315, 400].map(duct) },
  { name: 'Kanał prostokątny', layer: 'vent', shape: 'rect', color: '#aab4be', metal: true, height: 3.2, sizes: [rect(200, 100), rect(300, 150), rect(300, 200), rect(400, 200), rect(500, 250), rect(600, 300)] },
  { name: 'Rura elastyczna', layer: 'vent', shape: 'round', color: '#7d858d', metal: true, height: 3, sizes: [100, 125, 160, 200].map(duct) },
  { name: 'Przewód 230 V', layer: 'cable', shape: 'round', color: '#f2c230', metal: false, height: 3.4, sizes: [round('3×1,5', 9), round('3×2,5', 11), round('3×4', 13)] },
  { name: 'Przewód 400 V', layer: 'cable', shape: 'round', color: '#e2532f', metal: false, height: 3.4, sizes: [round('5×2,5', 14), round('5×4', 16), round('5×6', 18), round('5×10', 22)] },
  { name: 'Skrętka (sieć, kamery)', layer: 'cable', shape: 'round', color: '#4fa3e3', metal: false, height: 3.4, sizes: [round('Cat 6', 7)] },
  { name: 'Korytko kablowe', layer: 'cable', shape: 'rect', color: '#8f9aa6', metal: true, height: 3.4, sizes: [rect(100, 60), rect(200, 60), rect(300, 60)] },
  { name: 'Rura sprężonego powietrza', layer: 'air', shape: 'round', color: '#2563eb', metal: false, height: 3.3, sizes: [round('Ø15', 15), round('Ø22', 22), round('Ø28', 28)] },
];

export const MAX_POINTS = 60;
export const MIN_HEIGHT = 0;
/** Above the ceiling, for a chimney through the roof */
export const MAX_HEIGHT = 6;
/** Points lie at most this far from the place of the object (m) */
const MAX_REACH = 60;

const cm = (v: number): number => Math.round(v * 100) / 100;
export const clampHeight = (y: number): number => cm(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, y)));

export const runType = (run: { type: number }): RunType => RUN_TYPES[run.type] ?? RUN_TYPES[0];
export const runSize = (run: { type: number; size: number }): RunSize => runType(run).sizes[run.size] ?? runType(run).sizes[0];
export const runName = (run: { type: number; size: number }): string => `${runType(run).name} ${runSize(run).label}`;

export function sanitizeRun(raw: unknown): InstallationRun | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = RUN_TYPES[r.type as number];
  if (!type || !Array.isArray(r.points)) return null;
  const points: RunPoint[] = [];
  for (const p of r.points.slice(0, MAX_POINTS) as unknown[]) {
    if (!Array.isArray(p) || ![p[0], p[1], p[2]].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
    const reach = (v: number) => cm(Math.max(-MAX_REACH, Math.min(MAX_REACH, v)));
    points.push([reach(p[0]), clampHeight(p[1]), reach(p[2])]);
  }
  if (points.length < 2) return null;
  return { type: r.type as number, size: type.sizes[r.size as number] ? (r.size as number) : 0, points };
}

export const sameRun = (a: InstallationRun | undefined, b: InstallationRun | undefined): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

export const samePoint = (a: RunPoint, b: RunPoint): boolean =>
  Math.abs(a[0] - b[0]) < 0.005 && Math.abs(a[1] - b[1]) < 0.005 && Math.abs(a[2] - b[2]) < 0.005;

/**
 * Points to add to get from the last one to `to`: first straight up or down, then level, with `square` along one axis
 * after the other. Empty: already there.
 */
export function pathTo(from: RunPoint, to: RunPoint, square: boolean): RunPoint[] {
  const out: RunPoint[] = [];
  const add = (p: RunPoint) => {
    if (!samePoint(out[out.length - 1] ?? from, p)) out.push(p);
  };
  add([from[0], to[1], from[2]]);
  if (square) add([to[0], to[1], from[2]]);
  add(to);
  return out;
}

/** First and last of the points straight above or below this one: a riser moves as a whole and stays upright */
export function riserOf(points: readonly RunPoint[], index: number): [number, number] {
  const above = (i: number) => i >= 0 && i < points.length && Math.hypot(points[i][0] - points[index][0], points[i][2] - points[index][2]) < 0.005;
  let from = index;
  let to = index;
  while (above(from - 1)) from--;
  while (above(to + 1)) to++;
  return [from, to];
}

export function runLength(points: readonly RunPoint[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    sum += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1], points[i][2] - points[i - 1][2]);
  }
  return sum;
}

/** Points where the route really turns */
export function countBends(points: readonly RunPoint[]): number {
  let n = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
    if (cos < 0.999) n++;
  }
  return n;
}

/** Points in the world, heights still above the floor the object stands on */
export function worldPoints(obj: SceneObject): RunPoint[] {
  const c = Math.cos(obj.rotationY);
  const s = Math.sin(obj.rotationY);
  return (obj.run?.points ?? []).map(([x, y, z]) => [cm(obj.x + x * c + z * s), y, cm(obj.z - x * s + z * c)]);
}

/** Place and points of a route drawn in the world. The place is its middle, where the gizmo stays clear of the ends */
export function placeRun(points: readonly RunPoint[]): { x: number; z: number; rotationY: number; points: RunPoint[] } {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[2]);
  let x = cm((Math.min(...xs) + Math.max(...xs)) / 2);
  let z = cm((Math.min(...zs) + Math.max(...zs)) / 2);
  // The heights count from the floor at the first point: the yard is lower than the hall
  if (Math.abs(getGroundY(x, z) - getGroundY(xs[0], zs[0])) > 0.01) [x, z] = [xs[0], zs[0]];
  return { x, z, rotationY: 0, points: points.map((p) => [cm(p[0] - x), p[1], cm(p[2] - z)]) };
}

/** Walls of the hall the route goes through: holes to drill. Running along a wall does not count */
export function countWallPasses(points: readonly RunPoint[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const crosses = (axis: 0 | 2, at: number, from: number, to: number, free?: (across: number, y: number) => boolean) => {
      if ((a[axis] - at) * (b[axis] - at) >= 0) return;
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      const other = axis === 0 ? 2 : 0;
      const across = a[other] + (b[other] - a[other]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      if (across > from && across < to && y < HALL.HEIGHT && !free?.(across, y)) n++;
    };
    for (const w of HALL_WALL_BOXES) {
      // The partitions are counted below, with what is above the corridor
      if (w.name.startsWith('Ścianka')) continue;
      const alongZ = w.xMax - w.xMin < w.zMax - w.zMin;
      const gate = w.xMax === 0 && alongZ
        ? (z: number, y: number) => z > HALL.GATE_Z_MIN && z < HALL.GATE_Z_MAX && y < HALL.GATE_HEIGHT
        : undefined;
      if (alongZ) crosses(0, (w.xMin + w.xMax) / 2, w.zMin, w.zMax, gate);
      else crosses(2, (w.zMin + w.zMax) / 2, w.xMin, w.xMax);
    }
    for (const p of HALL.PARTITIONS) {
      crosses(0, (p.xMin + p.xMax) / 2, 0, HALL.WIDTH, (z, y) => z > HALL.CORRIDOR_Z_MIN && z < HALL.CORRIDOR_Z_MAX && y < HALL.LINTEL_Y_MIN);
    }
  }
  return n;
}

export interface BillRow {
  key: string;
  name: string;
  color: string;
  routes: number;
  length: number;
  bends: number;
}

/** What to buy: metres and bends by kind and size */
export function billOf(objects: readonly SceneObject[]): BillRow[] {
  const rows = new Map<string, BillRow & { order: number }>();
  for (const { run } of objects) {
    if (!run) continue;
    const key = `${run.type}:${run.size}`;
    const row = rows.get(key) ?? { key, name: runName(run), color: runType(run).color, routes: 0, length: 0, bends: 0, order: run.type * 100 + run.size };
    row.routes++;
    row.length += runLength(run.points);
    row.bends += countBends(run.points);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.order - b.order);
}
