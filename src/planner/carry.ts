import { useSyncExternalStore } from 'react';
import { CATALOG, isWallKind, type ObjectKind, type SceneObject } from '../types';
import { fittingSize } from '../installations/fitting';
import { turnOffset } from './group';
import { startPlacing, setPlacingHeight, cancelDrawing } from '../installations/draw';

/** What an object is before it stands somewhere */
export type Template = Omit<SceneObject, 'id' | 'x' | 'z'> & {
  /** What was copied with it, and how far from it that stands (m) */
  others?: Array<{ what: Omit<SceneObject, 'id' | 'x' | 'z'>; dx: number; dz: number }>;
};

/** What hangs on the pointer in the planner until a click puts it down, null = nothing. Nothing here is saved or shared */
let carried: Template | null = null;
let clipboard: readonly SceneObject[] = [];
const listeners = new Set<() => void>();

function set(next: Template | null): void {
  if (next === carried) return;
  carried = next;
  listeners.forEach((l) => l());
}

export const getCarried = (): Template | null => carried;
export const useCarried = (): Template | null =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, getCarried);

export const cancelCarry = (): void => set(null);

export function carryNew(kind: ObjectKind): void {
  cancelDrawing();
  set({ kind, label: CATALOG[kind].shortName, rotationY: Math.PI / 2, color: CATALOG[kind].defaultColor });
}

/** The same thing once more, without what there is only one of */
export function copyOf(src: SceneObject, sameName = false): Template {
  const { id: _id, x: _x, z: _z, y: _y, trailer: _trailer, liftHeight: _lift, past: _past, barn: _barn, parts: _parts, bailiff: _bailiff, rent: _rent, locked: _locked, circuits: _circuits, plate: _plate, ...rest } = src;
  return { ...rest, label: sameName || src.label.endsWith('(kopia)') ? src.label : `${src.label} (kopia)` };
}

export const copyToClipboard = (...objs: readonly SceneObject[]): void => {
  clipboard = objs;
};

/** false: nothing was copied yet */
export function paste(): boolean {
  if (clipboard.length === 0) return false;
  carryObjects(clipboard);
  return true;
}

export function carryObjects(objs: readonly SceneObject[], sameName = false): void {
  cancelDrawing();
  const [first, ...rest] = objs;
  if (rest.length > 0) {
    // By its sides the whole group catches walls and the grid
    const main = objs.find((o) => o.kind !== 'installation' && !isWallKind(o.kind)) ?? first;
    set({ ...copyOf(main, sameName), others: objs.filter((o) => o !== main).map((o) => ({ what: copyOf(o, sameName), dx: o.x - main.x, dz: o.z - main.z })) });
  } else if (first.fitting) {
    set(null);
    startPlacing(first.fitting.type, fittingSize(first.fitting));
    setPlacingHeight(first.fitting.y);
  } else set(copyOf(first, sameName));
}

export function turnCarried(by: number): void {
  if (!carried) return;
  const others = carried.others?.map((o) => {
    const [dx, dz] = turnOffset(o.dx, o.dz, by);
    return { what: { ...o.what, rotationY: o.what.rotationY + by }, dx, dz };
  });
  set({ ...carried, rotationY: carried.rotationY + by, ...(others && { others }) });
}

export interface Spot { x: number; z: number; rotationY: number }

let onPlaced: ((what: Template, at: Spot) => void) | null = null;

/** The planner takes over what is put down */
export function onCarriedPlaced(cb: (what: Template, at: Spot) => void): () => void {
  onPlaced = cb;
  return () => {
    if (onPlaced === cb) onPlaced = null;
  };
}

/** `more`: another one stays on the pointer */
export function putDown(at: Spot, more: boolean): void {
  const what = carried;
  if (!what) return;
  if (!more) set(null);
  onPlaced?.(what, at);
}
