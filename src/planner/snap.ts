import { useSyncExternalStore } from 'react';
import { isWallKind, objectSize, type SceneObject } from '../types';
import { isOpening, WALLS } from '../installations/walls';
import { getGroup } from './group';

/** What the planner catches things on while they are moved and turned */
export interface Snap {
  /** Step of the grid (m), 0 = none */
  grid: number;
  walls: boolean;
  /** Other objects */
  objects: boolean;
  /** Step of turning with Shift (degrees) */
  angle: number;
}

export const GRIDS = [0, 0.05, 0.1, 0.25, 0.5, 1] as const;
export const ANGLES = [5, 15, 30, 45, 90] as const;

const KEY = 'planer_hali_snap';
/** How near a wall catches the side of an object (m) */
const WALL_REACH = 0.3;

function load(): Snap {
  let saved: Partial<Snap> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch { /* the usual settings */ }
  return {
    grid: GRIDS.find((g) => g === saved.grid) ?? 0.25,
    walls: saved.walls !== false,
    objects: saved.objects !== false,
    angle: ANGLES.find((a) => a === saved.angle) ?? 15,
  };
}

let snap = load();
const listeners = new Set<() => void>();

export const getSnap = (): Snap => snap;
export function setSnap(patch: Partial<Snap>): void {
  snap = { ...snap, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(snap));
  } catch { /* until the page is closed */ }
  listeners.forEach((l) => l());
}
export const useSnap = (): Snap =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, getSnap);

/** Turning with Shift (radians) */
export const snapAngle = (): number => (snap.angle * Math.PI) / 180;

const round = (v: number): number => Math.round(v * 100) / 100;

/** The side of an object nearer to a line of the grid goes onto it */
function toGrid(at: number, half: number, step: number): number {
  const off = (edge: number): number => Math.round(edge / step) * step - edge;
  const [a, b] = [off(at - half), off(at + half)];
  return at + (Math.abs(a) <= Math.abs(b) ? a : b);
}

/** How far to the wall whose face this side can stand against; null: none within reach */
function toWall(axis: 'x' | 'z', x: number, z: number, halfX: number, halfZ: number): number | null {
  const [at, half, along, halfAlong] = axis === 'x' ? [x, halfX, z, halfZ] : [z, halfZ, x, halfX];
  let best: number | null = null;
  for (const w of WALLS) {
    if (w.axis !== axis || w.low > 0 || isOpening(w, along, 1)) continue;
    const [min, max] = axis === 'x' ? [w.xMin, w.xMax] : [w.zMin, w.zMax];
    const [from, to] = axis === 'x' ? [w.zMin, w.zMax] : [w.xMin, w.xMax];
    if (along + halfAlong <= from + 0.05 || along - halfAlong >= to - 0.05) continue;
    const by = at > (min + max) / 2 ? max - (at - half) : min - (at + half);
    if (Math.abs(by) <= WALL_REACH && (best === null || Math.abs(by) < Math.abs(best))) best = by;
  }
  return best;
}

type Placed = Pick<SceneObject, 'kind' | 'rotationY' | 'customWidth' | 'stretch'>;

/** Half of its size along the axes of the hall */
export function halves(obj: Placed): { x: number; z: number } {
  const { width, length } = objectSize(obj);
  const [c, s] = [Math.abs(Math.cos(obj.rotationY)), Math.abs(Math.sin(obj.rotationY))];
  return { x: (width * c + length * s) / 2, z: (width * s + length * c) / 2 };
}

interface Box { id: string; x: number; z: number; halfX: number; halfZ: number }

let neighbours: Box[] = [];
let builtFor: readonly SceneObject[] | null = null;

/** What stands in the hall, for the sides to catch on */
export function setSnapObjects(objects: readonly SceneObject[]): void {
  if (objects === builtFor) return;
  builtFor = objects;
  neighbours = objects
    .filter((o) => o.kind !== 'installation' && o.kind !== 'rent' && o.kind !== 'rubber_mat' && !isWallKind(o.kind))
    .map((o) => {
      const half = halves(o);
      return { id: o.id, x: o.x, z: o.z, halfX: half.x, halfZ: half.z };
    });
}

/** How near the side of another object catches (m), and how far away that object may stand */
const OBJECT_REACH = 0.15;
const NEAR = 2;

interface Match { by: number; line: number; box: Box }

/** Ways to stand in line with the neighbours along one axis: side to side, or the same side, or the middles */
function matches(axis: 'x' | 'z', x: number, z: number, half: { x: number; z: number }, skip: (id: string) => boolean): Match[] {
  const out: Match[] = [];
  const other = axis === 'x' ? 'z' : 'x';
  const [at, across] = axis === 'x' ? [x, z] : [z, x];
  for (const box of neighbours) {
    if (skip(box.id)) continue;
    const [boxHalf, boxAcross] = axis === 'x' ? [box.halfX, box.halfZ] : [box.halfZ, box.halfX];
    const gapAcross = Math.abs(across - box[other]) - half[other] - boxAcross;
    if (gapAcross > NEAR || Math.abs(at - box[axis]) - half[axis] - boxHalf > NEAR) continue;
    const add = (mine: number, theirs: number) => out.push({ by: theirs - mine, line: theirs, box });
    const [min, max] = [box[axis] - boxHalf, box[axis] + boxHalf];
    if (gapAcross < -0.02) {
      add(at - half[axis], max);
      add(at + half[axis], min);
    } else {
      add(at - half[axis], min);
      add(at + half[axis], max);
      add(at, box[axis]);
    }
  }
  return out;
}

function toObject(axis: 'x' | 'z', x: number, z: number, half: { x: number; z: number }, skip: (id: string) => boolean): number | null {
  let best: number | null = null;
  for (const { by } of matches(axis, x, z, half, skip)) {
    if (Math.abs(by) <= OBJECT_REACH && (best === null || Math.abs(by) < Math.abs(best))) best = by;
  }
  return best;
}

const nobody = (): boolean => false;

/** Where the middle of an object goes: against a wall, in line with a neighbour, or else with a side on the grid. `skip`: what moves along */
export function snapMiddle(obj: Placed, x: number, z: number, skip: (id: string) => boolean = nobody): { x: number; z: number } {
  const half = halves(obj);
  const along = (axis: 'x' | 'z', at: number): number => {
    const by = (snap.walls ? toWall(axis, x, z, half.x, half.z) : null) ?? (snap.objects ? toObject(axis, x, z, half, skip) : null);
    if (by !== null) return at + by;
    return snap.grid ? toGrid(at, half[axis], snap.grid) : at;
  };
  return { x: round(along('x', x)), z: round(along('z', z)) };
}

/** Lines to show for an object where it stands now: one per axis, to the nearest neighbour it is in line with */
export function guidesOf(obj: SceneObject): Array<[x1: number, z1: number, x2: number, z2: number]> {
  if (!snap.objects || isWallKind(obj.kind) || obj.kind === 'installation') return [];
  const half = halves(obj);
  const moving = new Set([obj.id, ...getGroup()]);
  const out: Array<[number, number, number, number]> = [];
  for (const axis of ['x', 'z'] as const) {
    const other = axis === 'x' ? 'z' : 'x';
    let best: Match | null = null;
    for (const m of matches(axis, obj.x, obj.z, half, (id) => moving.has(id))) {
      if (Math.abs(m.by) < 0.011 && (!best || Math.abs(m.box[other] - obj[other]) < Math.abs(best.box[other] - obj[other]))) best = m;
    }
    if (!best) continue;
    const boxHalf = axis === 'x' ? best.box.halfZ : best.box.halfX;
    const from = Math.min(obj[other] - half[other], best.box[other] - boxHalf) - 0.2;
    const to = Math.max(obj[other] + half[other], best.box[other] + boxHalf) + 0.2;
    out.push(axis === 'x' ? [best.line, from, best.line, to] : [from, best.line, to, best.line]);
  }
  return out;
}

let dragged: string | null = null;
export function setDragged(id: string | null): void {
  if (id === dragged) return;
  dragged = id;
  listeners.forEach((l) => l());
}
export const useDragged = (): string | null =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, () => dragged);
