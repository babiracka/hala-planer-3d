import { useSyncExternalStore } from 'react';
import { objectSize, type SceneObject } from '../types';
import { isOpening, WALLS } from '../installations/walls';

/** What the planner catches things on while they are moved and turned */
export interface Snap {
  /** Step of the grid (m), 0 = none */
  grid: number;
  walls: boolean;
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

/** Where the middle of an object goes: against a wall, or else with a side on the grid */
export function snapMiddle(obj: Pick<SceneObject, 'kind' | 'rotationY' | 'customWidth' | 'stretch'>, x: number, z: number): { x: number; z: number } {
  const { width, length } = objectSize(obj);
  const [c, s] = [Math.abs(Math.cos(obj.rotationY)), Math.abs(Math.sin(obj.rotationY))];
  const halfX = (width * c + length * s) / 2;
  const halfZ = (width * s + length * c) / 2;
  const wallX = snap.walls ? toWall('x', x, z, halfX, halfZ) : null;
  const wallZ = snap.walls ? toWall('z', x, z, halfX, halfZ) : null;
  const free = (at: number, half: number): number => (snap.grid ? toGrid(at, half, snap.grid) : at);
  return {
    x: round(wallX === null ? free(x, halfX) : x + wallX),
    z: round(wallZ === null ? free(z, halfZ) : z + wallZ),
  };
}
