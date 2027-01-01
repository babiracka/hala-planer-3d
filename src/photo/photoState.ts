import { useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { resumePhoneFrom } from '../phone/phoneStore';
import { resetMobileDriveInput } from '../utils/mobileControls';
import { acquireUiModal, isUiModalOpen } from '../utils/uiModal';

/**
 * Photo mode: a free camera near the player, taking PNG pictures. The walkthrough keeps running
 * underneath with the camera as the player's eyes; the photo camera replaces it only for the render
 * (see usePhotoRig). Read `photo` every frame, subscribe with `usePhoto` to re-render.
 */

export type PhotoFilter = 'none' | 'bw' | 'sepia' | 'warm' | 'cold';

/** A tint laid over the picture: CSS `mix-blend-mode` on screen, the same canvas composite in the file */
export interface Tint {
  color: string;
  blend: 'saturation' | 'color' | 'soft-light';
  alpha: number;
}

export const FILTERS: Record<PhotoFilter, { label: string; tint: Tint | null }> = {
  none: { label: 'Bez filtra', tint: null },
  bw: { label: 'Czarno-biały', tint: { color: '#808080', blend: 'saturation', alpha: 1 } },
  sepia: { label: 'Sepia', tint: { color: '#9c7248', blend: 'color', alpha: 0.65 } },
  warm: { label: 'Ciepły', tint: { color: '#ff8a1f', blend: 'soft-light', alpha: 0.45 } },
  cold: { label: 'Zimny', tint: { color: '#1f7dff', blend: 'soft-light', alpha: 0.45 } },
};

export interface PhotoSettings {
  /** Vertical field of view (deg) */
  fov: number;
  /** Camera bank (deg) */
  roll: number;
  filter: PhotoFilter;
  grid: boolean;
  labels: boolean;
  /** Save at twice the screen resolution */
  hiRes: boolean;
  panel: boolean;
}

export interface PhotoSnapshot {
  active: boolean;
  /** The camera has left the cabin: show the car from outside, with its driver */
  outside: boolean;
  settings: PhotoSettings;
}

const DEFAULTS: PhotoSettings = {
  fov: 60, roll: 0, filter: 'none', grid: false, labels: false, hiRes: false, panel: true,
};

export const photo = {
  active: false,
  outside: false,
  /** Nobody else is here: the world may stand still */
  alone: true,
  captureRequested: false,
  /** The camera has moved off the spot the picture was started from */
  away: false,
  settings: DEFAULTS,
  /** Where the player's own camera is while the photo camera renders */
  eye: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
};

/** Input gathered by the overlay, consumed by the camera every frame */
export const photoInput = {
  keys: new Set<string>(),
  /** Turning to apply (rad, + = right / down) */
  lookX: 0,
  lookY: 0,
  /** Metres to move: forward, right, up */
  forward: 0,
  right: 0,
  up: 0,
};

export function clearPhotoInput(): void {
  photoInput.keys.clear();
  photoInput.lookX = photoInput.lookY = photoInput.forward = photoInput.right = photoInput.up = 0;
}

let snapshot: PhotoSnapshot = { active: false, outside: false, settings: DEFAULTS };
const listeners = new Set<() => void>();
let releaseModal: (() => void) | null = null;

function emit(): void {
  snapshot = { active: photo.active, outside: photo.outside, settings: photo.settings };
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function usePhoto(): PhotoSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** Re-renders only on entering and leaving, not on every slider step */
export function usePhotoActive(): boolean {
  return useSyncExternalStore(subscribe, () => photo.active);
}

export function usePhotoOutside(): boolean {
  return useSyncExternalStore(subscribe, () => photo.outside);
}

export function setPhotoSettings(patch: Partial<PhotoSettings>): void {
  photo.settings = { ...photo.settings, ...patch };
  emit();
}

export function setPhotoOutside(outside: boolean): void {
  if (photo.outside === outside) return;
  photo.outside = outside;
  emit();
}

/** Refused while another modal (map, workshop) is open */
export function enterPhoto(alone: boolean): void {
  if (photo.active || isUiModalOpen()) return;
  releaseModal = acquireUiModal();
  resetMobileDriveInput();
  clearPhotoInput();
  photo.active = true;
  photo.alone = alone;
  photo.captureRequested = false;
  photo.away = false;
  photo.settings = { ...photo.settings, roll: 0, panel: true };
  document.exitPointerLock?.();
  emit();
}

export function exitPhoto(): void {
  if (!photo.active) return;
  releaseModal?.();
  releaseModal = null;
  clearPhotoInput();
  photo.active = false;
  photo.outside = false;
  photo.captureRequested = false;
  emit();
  resumePhoneFrom('photo');
}

/** The world stands still while a lone player frames a picture */
export function isWorldFrozen(): boolean {
  return photo.active && photo.alone;
}
