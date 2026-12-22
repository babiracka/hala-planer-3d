import type { ObjectKind } from '../types';
import type { DriftCarState } from './driftPhysics';
import type { EngineState } from './engineModel';

/**
 * Per-frame channel from the driving loop (Scene's CameraRig) to <CarAudio>.
 * Scene calls `publishLocalDriveAudio()` once per frame while driving; CarAudio reads it.
 * Holds references to the live DriftCarState and EngineState, so nothing is copied or allocated.
 */
export interface LocalDriveAudioFrame {
  carId: string | null;
  kind: ObjectKind | null;
  ds: DriftCarState | null;
  /** Stepped by the driving loop (localDrivetrain.ts), CarAudio only plays it */
  engine: EngineState | null;
  /** Incremented on every publish: CarAudio notices a stalled loop */
  frame: number;
}

export const localDriveAudio: LocalDriveAudioFrame = {
  carId: null,
  kind: null,
  ds: null,
  engine: null,
  frame: 0,
};

export function publishLocalDriveAudio(ds: DriftCarState, kind: ObjectKind, engine: EngineState): void {
  const f = localDriveAudio;
  f.carId = ds.carId;
  f.kind = kind;
  f.ds = ds;
  f.engine = engine;
  f.frame++;
}
