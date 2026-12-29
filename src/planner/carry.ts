import { useSyncExternalStore } from 'react';
import { CATALOG, type ObjectKind, type SceneObject } from '../types';
import { fittingSize } from '../installations/fitting';
import { startPlacing, setPlacingHeight, cancelDrawing } from '../installations/draw';

/** What an object is before it stands somewhere */
export type Template = Omit<SceneObject, 'id' | 'x' | 'z'>;

/** What hangs on the pointer in the planner until a click puts it down, null = nothing. Nothing here is saved or shared */
let carried: Template | null = null;
let clipboard: SceneObject | null = null;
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
export function copyOf(src: SceneObject): Template {
  const { id: _id, x: _x, z: _z, y: _y, trailer: _trailer, liftHeight: _lift, past: _past, barn: _barn, parts: _parts, bailiff: _bailiff, rent: _rent, ...rest } = src;
  return { ...rest, label: src.label.endsWith('(kopia)') ? src.label : `${src.label} (kopia)` };
}

export const copyToClipboard = (obj: SceneObject): void => {
  clipboard = obj;
};

/** false: nothing was copied yet */
export function paste(): boolean {
  if (!clipboard) return false;
  cancelDrawing();
  if (clipboard.fitting) {
    set(null);
    startPlacing(clipboard.fitting.type, fittingSize(clipboard.fitting));
    setPlacingHeight(clipboard.fitting.y);
  } else set(copyOf(clipboard));
  return true;
}

export function turnCarried(by: number): void {
  if (carried) set({ ...carried, rotationY: carried.rotationY + by });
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
