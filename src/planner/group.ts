import { useSyncExternalStore } from 'react';
import type { SceneObject } from '../types';

/** Several objects selected at once: two or more ids, or none. A single one is the usual selection of the app */
let group: readonly string[] = [];
const listeners = new Set<() => void>();

export const getGroup = (): readonly string[] => group;
export function setGroup(ids: readonly string[]): void {
  const next = ids.length > 1 ? ids : [];
  if (next.length === 0 && group.length === 0) return;
  group = next;
  listeners.forEach((l) => l());
}
export const useGroup = (): readonly string[] =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, getGroup);

export type Patches = ReadonlyMap<string, Partial<SceneObject>>;

let edit: ((patches: Patches) => void) | null = null;

/** The app carries the changes out, all of them in one step to undo */
export function onGroupEdit(cb: (patches: Patches) => void): () => void {
  edit = cb;
  return () => {
    if (edit === cb) edit = null;
  };
}
export const editGroup = (patches: Patches): void => edit?.(patches);

const cm = (v: number): number => Math.round(v * 100) / 100;

/** Places of the objects moved together */
export const movedBy = (members: readonly SceneObject[], dx: number, dz: number): Patches =>
  new Map(members.map((o) => [o.id, { x: cm(o.x + dx), z: cm(o.z + dz) }]));

/** Places of the objects turned together around their middle */
export function turnedBy(members: readonly SceneObject[], by: number): Patches {
  const xs = members.map((o) => o.x);
  const zs = members.map((o) => o.z);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z = (Math.min(...zs) + Math.max(...zs)) / 2;
  return new Map(members.map((o) => {
    const [dx, dz] = turnOffset(o.x - x, o.z - z, by);
    return [o.id, { x: cm(x + dx), z: cm(z + dz), rotationY: o.rotationY + by }];
  }));
}

export const turnOffset = (dx: number, dz: number, by: number): [number, number] => [
  dx * Math.cos(by) + dz * Math.sin(by),
  dz * Math.cos(by) - dx * Math.sin(by),
];

/** Something else than the frame is being dragged, e.g. the ring that turns an object */
let busy = false;
export const setGizmoBusy = (on: boolean): void => { busy = on; };
export const isGizmoBusy = (): boolean => busy;
