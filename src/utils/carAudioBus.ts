import type { ObjectKind } from '../types';
import type { DriftCarState } from './driftPhysics';

/**
 * Per-frame channel from the driving loop (Scene's CameraRig) to <CarAudio>.
 * Scene calls `publishLocalDriveAudio()` once per frame while driving; CarAudio reads it.
 * Holds a reference to the live DriftCarState, so nothing is copied or allocated.
 */
export interface LocalDriveAudioFrame {
  carId: string | null;
  kind: ObjectKind | null;
  ds: DriftCarState | null;
  throttle: number;
  brake: number;
  handbrake: number;
  clutchKick: number;
  /** Broken car (Trabant): engine only cranks while W / S is held */
  broken: boolean;
  /** Incremented on every publish: CarAudio notices a stalled loop */
  frame: number;
}

export const localDriveAudio: LocalDriveAudioFrame = {
  carId: null,
  kind: null,
  ds: null,
  throttle: 0,
  brake: 0,
  handbrake: 0,
  clutchKick: 0,
  broken: false,
  frame: 0,
};

export function publishLocalDriveAudio(
  ds: DriftCarState,
  kind: ObjectKind,
  throttle: number,
  brake: number,
  handbrake: number,
  clutchKick: number,
  broken: boolean
): void {
  const f = localDriveAudio;
  f.carId = ds.carId;
  f.kind = kind;
  f.ds = ds;
  f.throttle = throttle;
  f.brake = brake;
  f.handbrake = handbrake;
  f.clutchKick = clutchKick;
  f.broken = broken;
  f.frame++;
}
