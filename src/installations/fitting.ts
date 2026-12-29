import { HALL, type SceneObject } from '../types';
import { HALL_WALL_BOXES } from '../utils/geometry';
import { clampHeight, runSize, runType, worldPoints, type RunLayer } from './run';

/** Vents, fans, sockets and fuse boxes. Scene objects of the kind `installation`, as the routes are */
export interface Fitting {
  /** Index in FITTINGS */
  type: number;
  /** Height above the floor (m): of the middle, or of the top for what hangs from the ceiling */
  y: number;
  /** Duct fan only: width of the duct it sits on (m) */
  duct?: number;
}

export type FittingShape = 'diffuser' | 'grille' | 'louvre' | 'ductFan' | 'wallFan' | 'ceilingFan' | 'socket' | 'socket400' | 'fuses';

interface FittingType {
  name: string;
  layer: RunLayer;
  /** wall: its back is at the place of the object and it faces +Z of the object. duct: along Z */
  mount: 'ceiling' | 'wall' | 'duct';
  shape: FittingShape;
  /** Height a new one starts at (m) */
  height: number;
  w: number;
  h: number;
  /** How far it sticks out of the wall (m) */
  d: number;
  /** Sockets side by side, or places for fuses */
  count?: number;
}

/** Saved by place: new ones only at the end */
export const FITTINGS: readonly FittingType[] = [
  { name: 'Nawiewnik sufitowy', layer: 'vent', mount: 'ceiling', shape: 'diffuser', height: HALL.HEIGHT, w: 0.3, h: 0.08, d: 0.3 },
  { name: 'Kratka nawiewna', layer: 'vent', mount: 'wall', shape: 'grille', height: 3, w: 0.4, h: 0.2, d: 0.03 },
  { name: 'Czerpnia / wyrzutnia', layer: 'vent', mount: 'wall', shape: 'louvre', height: 3, w: 0.45, h: 0.45, d: 0.08 },
  { name: 'Wentylator kanałowy', layer: 'vent', mount: 'duct', shape: 'ductFan', height: 3.2, w: 0.16, h: 0.16, d: 0.4 },
  { name: 'Wentylator ścienny', layer: 'vent', mount: 'wall', shape: 'wallFan', height: 3, w: 0.5, h: 0.5, d: 0.16 },
  { name: 'Wentylator sufitowy', layer: 'vent', mount: 'ceiling', shape: 'ceilingFan', height: HALL.HEIGHT, w: 1.2, h: 0.35, d: 1.2 },
  { name: 'Gniazdko 230 V', layer: 'cable', mount: 'wall', shape: 'socket', height: 1.1, w: 0.085, h: 0.085, d: 0.045, count: 1 },
  { name: 'Gniazdko 230 V podwójne', layer: 'cable', mount: 'wall', shape: 'socket', height: 1.1, w: 0.16, h: 0.085, d: 0.045, count: 2 },
  { name: 'Gniazdo siłowe 400 V', layer: 'cable', mount: 'wall', shape: 'socket400', height: 1.1, w: 0.11, h: 0.16, d: 0.07 },
  { name: 'Skrzynka na bezpieczniki, 12 miejsc', layer: 'cable', mount: 'wall', shape: 'fuses', height: 1.6, w: 0.3, h: 0.25, d: 0.1, count: 12 },
  { name: 'Skrzynka na bezpieczniki, 24 miejsca', layer: 'cable', mount: 'wall', shape: 'fuses', height: 1.6, w: 0.3, h: 0.4, d: 0.1, count: 24 },
  { name: 'Skrzynka na bezpieczniki, 36 miejsc', layer: 'cable', mount: 'wall', shape: 'fuses', height: 1.6, w: 0.3, h: 0.55, d: 0.1, count: 36 },
];

export const FITTING_GROUPS: ReadonlyArray<{ title: string; types: number[] }> = [
  { title: 'Nawiewy', types: [0, 1, 2] },
  { title: 'Wentylatory', types: [3, 4, 5] },
  { title: 'Gniazdka', types: [6, 7, 8] },
  { title: 'Skrzynki na bezpieczniki', types: [9, 10, 11] },
];

export const fittingType = (f: { type: number }): FittingType => FITTINGS[f.type] ?? FITTINGS[0];

export function sanitizeFitting(raw: unknown): Fitting | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  if (!FITTINGS[f.type as number] || typeof f.y !== 'number' || !Number.isFinite(f.y)) return null;
  const duct = typeof f.duct === 'number' && Number.isFinite(f.duct) ? Math.max(0.1, Math.min(0.7, f.duct)) : undefined;
  return { type: f.type as number, y: clampHeight(f.y), ...(duct ? { duct } : {}) };
}

/** Where a fitting goes in the world */
export interface FittingPose {
  x: number;
  z: number;
  rotationY: number;
  y: number;
  duct?: number;
}

const cm = (v: number): number => Math.round(v * 100) / 100;

/** A side of a wall of our hall: at `at` on its axis, from..to along the other one, looking towards `out` */
interface Face { axis: 'x' | 'z'; at: number; from: number; to: number; out: 1 | -1 }

const FACES: readonly Face[] = HALL_WALL_BOXES.flatMap((w): Face[] => [
  { axis: 'x', at: w.xMin, from: w.zMin, to: w.zMax, out: -1 },
  { axis: 'x', at: w.xMax, from: w.zMin, to: w.zMax, out: 1 },
  { axis: 'z', at: w.zMin, from: w.xMin, to: w.xMax, out: -1 },
  { axis: 'z', at: w.zMax, from: w.xMin, to: w.xMax, out: 1 },
]);

/** Something can hang there: neither inside another wall nor in the open gate or a doorway */
function isFree(f: Face, along: number, y: number): boolean {
  const x = f.axis === 'x' ? f.at + f.out * 0.05 : along;
  const z = f.axis === 'x' ? along : f.at + f.out * 0.05;
  if (HALL_WALL_BOXES.some((w) => x > w.xMin && x < w.xMax && z > w.zMin && z < w.zMax)) return false;
  if (x < 0.4 && f.axis === 'x' && y < HALL.GATE_HEIGHT && z > HALL.GATE_Z_MIN && z < HALL.GATE_Z_MAX) return false;
  if (f.axis !== 'z' || y > 2.1) return true;
  const inDoor = (start: number, door: { xMin: number; xMax: number }) =>
    z > start - 0.1 && z < start + HALL.OFFICE_WALL + 0.1 && x > door.xMin && x < door.xMax;
  return !inDoor(HALL.OFFICE_Z_MIN, HALL.OFFICE_DOOR) && !inDoor(HALL.WC_Z_MIN, HALL.WC_DOOR);
}

function poseOn(f: Face, along: number, y: number, width: number): FittingPose {
  const half = Math.min(width / 2, (f.to - f.from) / 2);
  const a = cm(Math.max(f.from + half, Math.min(f.to - half, Math.round(along * 20) / 20)));
  return f.axis === 'x'
    ? { x: cm(f.at), z: a, y, rotationY: (f.out * Math.PI) / 2 }
    : { x: a, z: cm(f.at), y, rotationY: f.out === 1 ? 0 : Math.PI };
}

/** The nearest wall of our hall; null: none within `reach` */
export function nearestWall(x: number, z: number, y: number, width: number, reach = 4): FittingPose | null {
  let best: FittingPose | null = null;
  let near = reach;
  for (const f of FACES) {
    const pose = poseOn(f, f.axis === 'x' ? z : x, y, width);
    const d = Math.hypot(pose.x - x, pose.z - z);
    if (d < near && isFree(f, f.axis === 'x' ? pose.z : pose.x, y)) {
      near = d;
      best = pose;
    }
  }
  return best;
}

type Vec = { x: number; y: number; z: number };

/** The wall a ray of the pointer meets first. For the 3D view, where a wall is pointed at from its side */
export function wallAlongRay(from: Vec, dir: Vec, y: number, width: number): FittingPose | null {
  let best: FittingPose | null = null;
  let near = Infinity;
  for (const f of FACES) {
    const speed = dir[f.axis];
    if (speed * f.out >= -1e-6) continue; // seen from behind, or edge on
    const t = (f.at - from[f.axis]) / speed;
    if (t <= 0 || t >= near) continue;
    const other = f.axis === 'x' ? 'z' : 'x';
    const along = from[other] + dir[other] * t;
    const at = from.y + dir.y * t;
    if (at < 0 || at > HALL.HEIGHT || along < f.from || along > f.to || !isFree(f, along, at)) continue;
    near = t;
    best = isFree(f, along, y) ? poseOn(f, along, y, width) : null;
  }
  return best;
}

/** On the nearest level duct */
export function onDuct(x: number, z: number, objects: readonly SceneObject[], reach = 0.8): FittingPose | null {
  let best: FittingPose | null = null;
  let near = reach;
  for (const o of objects) {
    if (!o.run || runType(o.run).layer !== 'vent') continue;
    const points = worldPoints(o);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const flat = Math.hypot(dx, dz);
      if (flat < 0.4 || Math.abs(b[1] - a[1]) > 0.01) continue;
      const t = Math.max(0.2 / flat, Math.min(1 - 0.2 / flat, ((x - a[0]) * dx + (z - a[2]) * dz) / (flat * flat)));
      const px = a[0] + dx * t;
      const pz = a[2] + dz * t;
      const d = Math.hypot(px - x, pz - z);
      if (d >= near) continue;
      near = d;
      const size = runSize(o.run);
      best = { x: cm(px), z: cm(pz), y: a[1], rotationY: Math.atan2(dx, dz), duct: Math.max(size.w, size.h) };
    }
  }
  return best;
}

/** Under a point of a duct: below its end when it comes down there, else against its underside */
export function underDuct(x: number, z: number, objects: readonly SceneObject[], reach = 0.4): FittingPose | null {
  let best: FittingPose | null = null;
  let near = reach;
  for (const o of objects) {
    if (!o.run || runType(o.run).layer !== 'vent') continue;
    const points = worldPoints(o);
    points.forEach((p, i) => {
      const d = Math.hypot(p[0] - x, p[2] - z);
      const riser = [points[i - 1], points[i + 1]].filter((q) => q && Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.01);
      if (d >= near || riser.some((q) => q[1] < p[1])) return; // the lower end counts
      near = d;
      best = { x: p[0], z: p[2], y: clampHeight(riser.length ? p[1] : p[1] - runSize(o.run!).h / 2), rotationY: 0 };
    });
  }
  return best;
}

export interface FittingCount { type: number; name: string; count: number }

export function countFittings(objects: readonly SceneObject[]): FittingCount[] {
  return FITTINGS
    .map((f, type) => ({ type, name: f.name, count: objects.filter((o) => o.fitting?.type === type).length }))
    .filter((r) => r.count > 0);
}
