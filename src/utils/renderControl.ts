import { PHONE } from './graphicsSettings';
import { NO_FUEL, type FuelView } from '../fuel/refuel';
import { DrivetrainType } from './driftPhysics';
import { Surface } from './surfaces';

/**
 * Lightweight zero-React-overhead runtime control bus:
 * - Coordinates on-demand shadow map updates (zero shadow renders when scene is static)
 * - Coordinates smart planar floor reflection updates (skips idle reflection passes)
 * - Streams 60 FPS driving telemetry directly to WalkthroughHUD without re-rendering App/Scene/Sidebar
 */

let shadowDirtyFrames = 3; // Render a few initial frames to capture startup + Suspense mounts
let reflectorDirty = true;
// Bumped every time a shadow-map refresh is scheduled, so cached passes (floor reflection)
// can tell their last render used an older shadow map
let shadowMapVersion = 0;

export function getShadowMapVersion(): number {
  return shadowMapVersion;
}

export function requestShadowMapUpdate(frames = 2): void {
  if (frames > shadowDirtyFrames) {
    shadowDirtyFrames = frames;
  }
  reflectorDirty = true;
}

/** ~30 Hz, ~20 Hz on phones: each refresh draws the buildings around once more */
const MOVING_SHADOW_MS = PHONE ? 50 : 33;
let movingPending = false;
let lastShadowAt = 0;

/**
 * For whatever keeps moving (cars, walkers): all of them share one refresh.
 * Each on its own clock would add up to a redraw nearly every frame when driving with friends.
 */
export function requestMovingShadow(): void {
  movingPending = true;
  reflectorDirty = true;
}

export function consumeShadowMapDirty(): boolean {
  const now = performance.now();
  const moving = movingPending && now - lastShadowAt >= MOVING_SHADOW_MS;
  if (shadowDirtyFrames > 0 || moving) {
    if (shadowDirtyFrames > 0) shadowDirtyFrames -= 1;
    movingPending = false;
    lastShadowAt = now;
    shadowMapVersion += 1;
    return true;
  }
  return false;
}

export function markReflectorDirty(): void {
  reflectorDirty = true;
}

export function consumeReflectorDirty(): boolean {
  if (reflectorDirty) {
    reflectorDirty = false;
    return true;
  }
  return false;
}

export interface DrivingTelemetryData {
  speedKmh: number;
  /** -1 reverse, 0 neutral, 1..n forward */
  gear: number;
  /** Close to redline: time to shift up */
  revsHigh: boolean;
  /** Manual gearbox just refused a downshift (too fast for that gear) */
  shiftDenied: boolean;
  steerNorm: number;
  colliding: boolean;
  slipAngleDeg: number;
  isDrifting: boolean;
  handbrake: boolean;
  clutchKick: boolean;
  drivetrain: DrivetrainType;
  driftScore: number;
  bestDriftScore: number;
  /** Surface under most wheels */
  surface: Surface;
  fuel: FuelView;
}

export const INITIAL_DRIVING_TELEMETRY: DrivingTelemetryData = {
  speedKmh: 0,
  gear: 0,
  revsHigh: false,
  shiftDenied: false,
  steerNorm: 0,
  colliding: false,
  slipAngleDeg: 0,
  isDrifting: false,
  handbrake: false,
  clutchKick: false,
  drivetrain: 'RWD',
  driftScore: 0,
  bestDriftScore: 0,
  surface: Surface.HallFloor,
  fuel: NO_FUEL,
};

type TelemetryListener = (data: DrivingTelemetryData) => void;
const telemetryListeners = new Set<TelemetryListener>();
let latestTelemetry: DrivingTelemetryData = INITIAL_DRIVING_TELEMETRY;

export function publishDrivingTelemetry(data: DrivingTelemetryData): void {
  latestTelemetry = data;
  telemetryListeners.forEach((fn) => fn(data));
}

export function getLatestDrivingTelemetry(): DrivingTelemetryData {
  return latestTelemetry;
}

/** Live world-space ground position at the center of the user's current screen (updated by CameraRig) */
const screenCenterGround = { x: 11.0, z: 7.25 };

export function setScreenCenterGround(x: number, z: number): void {
  if (Number.isFinite(x) && Number.isFinite(z)) {
    screenCenterGround.x = x;
    screenCenterGround.z = z;
  }
}

export function getScreenCenterGround(): { x: number; z: number } {
  return screenCenterGround;
}

export function subscribeDrivingTelemetry(listener: TelemetryListener): () => void {
  telemetryListeners.add(listener);
  return () => {
    telemetryListeners.delete(listener);
  };
}
