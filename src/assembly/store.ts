import { useSyncExternalStore } from 'react';
import type { SceneObject } from '../types';
import type { CarPart } from './partList';
import { isEngineApart, isWheelOff } from './state';

/** The car driven here has come apart. The driving loop reads it every frame */
export const drivenApart = { engine: false, wheel: false };
export function noteDriven(car: SceneObject | null): void {
  drivenApart.engine = !!car && isEngineApart(car);
  drivenApart.wheel = !!car && isWheelOff(car);
}

export interface PartRef { carId: string; part: CarPart }
export const samePart = (a: PartRef | null | undefined, b: PartRef | null | undefined): boolean => a === b || (!!a && !!b && a.carId === b.carId && a.part === b.part);

/** Where that part is in the world */
export const aimPlace = { x: 0, y: 0, z: 0 };

interface Bench {
  /** Spanner in hand */
  wrench: boolean;
  /** In our hands */
  held: PartRef | null;
  /** The car next to us that can be worked on */
  carId: string | null;
  /** Looked at: a part on the car or on the floor. With something in hand: its place, once near enough */
  aim: (PartRef & { floor: boolean }) | null;
  /** Parts the car next to us has: not every model has all panels. Null: not loaded yet */
  fitted: ReadonlySet<CarPart> | null;
  /** Bolts being turned: 1 = tightened, -1 = undone */
  job: (PartRef & { dir: 1 | -1 }) | null;
  /** We are taking things off: no hints about what goes on next */
  taking: boolean;
}
let bench: Bench = { wrench: false, held: null, carId: null, aim: null, fitted: null, job: null, taking: false };
const listeners = new Set<() => void>();
export const getBench = (): Bench => bench;
export function setBench(next: Partial<Bench>): void {
  const keys = Object.keys(next) as Array<keyof Bench>;
  if (keys.every((k) => bench[k] === next[k])) return;
  bench = { ...bench, ...next };
  listeners.forEach((fn) => fn());
}
export const useBench = (): Bench => useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getBench);
