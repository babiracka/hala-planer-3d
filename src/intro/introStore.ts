import { useSyncExternalStore } from 'react';
import * as THREE from 'three';
import type { Line } from './script';

/** `ask`: may it start? A click there also lets the browser play sound. `load`: dark, on the way to the next place */
export type IntroPhase = 'off' | 'ask' | 'load' | 'play';
export interface IntroView { phase: IntroPhase; act: 0 | 1; line: Line | null; card: 'place' | 'title' | 'passed' | null; dark: boolean }

const OFF: IntroView = { phase: 'off', act: 0, line: null, card: null, dark: false };
let view = OFF;
const listeners = new Set<() => void>();

/** For the frame loop: seconds into the act */
export const clock = { t: 0 };

export const getIntro = (): IntroView => view;
export const isIntroOn = (): boolean => view.phase === 'load' || view.phase === 'play';
export function setIntro(patch: Partial<IntroView>): void {
  const next = { ...view, ...patch };
  if ((Object.keys(next) as Array<keyof IntroView>).every((k) => next[k] === view[k])) return;
  view = next;
  listeners.forEach((fn) => fn());
}
export const resetIntro = (): void => setIntro(OFF);

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const useIntro = (): IntroView => useSyncExternalStore(subscribe, getIntro);
export const useIntroOn = (): boolean => useSyncExternalStore(subscribe, isIntroOn);

/** The player's own camera while ours is at the scene */
export const eye = { applied: false, fov: 60, eye: new THREE.Vector3(), quat: new THREE.Quaternion() };
export const getIntroEye = (): { eye: THREE.Vector3; quat: THREE.Quaternion } | null => (eye.applied ? eye : null);
