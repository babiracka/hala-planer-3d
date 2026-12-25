import { useSyncExternalStore } from 'react';
import * as THREE from 'three';
import type { Sight } from './sights';

/** The short film of a sight. A leaf module: the driving loop asks it whether to hold the car */
export interface Visit { sight: Sight; first: boolean; from: number }

/** Seconds: a look at the top from close up, then the whole of it */
export const CLOSE = 2.8;
export const LENGTH = 7.8;

let visit: Visit | null = null;
const listeners = new Set<() => void>();
/** Seconds into the film, for the frame loop */
export const clock = { t: 0 };

export const getVisit = (): Visit | null => visit;
export const isVisiting = (): boolean => visit !== null;
export function setVisit(next: Visit | null): void {
  if (next === visit) return;
  visit = next;
  clock.t = 0;
  listeners.forEach((fn) => fn());
}
const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useVisit = (): Visit | null => useSyncExternalStore(subscribe, getVisit);
export const useVisiting = (): boolean => useSyncExternalStore(subscribe, isVisiting);

/** The player's own camera while ours is at the sight */
export const eye = { applied: false, fov: 60, eye: new THREE.Vector3(), quat: new THREE.Quaternion() };
export const getVisitEye = (): { eye: THREE.Vector3; quat: THREE.Quaternion } | null => (eye.applied ? eye : null);
