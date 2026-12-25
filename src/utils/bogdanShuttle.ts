/**
 * Autonomous shuttle controller for Bogdan's black BMW F11 + Car Trailer ("laweta").
 *
 * Flow:
 *  - Player drives any other car up to Bogdan's trailer near the hall -> 'prompt' ("Jedź na Krzywą")
 *  - Player accepts -> 'loading' (car glides onto the trailer deck)
 *  - 'driving_to_track' (Bogdan drives the rig + loaded car out of the yard and off along Mikołaja Reja)
 *  - 'departing' (the 100 km along the A4 are skipped: a fade, the player's car is put down in the entry chute of
 *    Tor Krzywa and Bogdan is back by the hall)
 */

import { DECK_Y } from './trailer';

export type BogdanShuttlePhase =
  | 'idle'
  | 'prompt'
  | 'loading'
  | 'driving_to_track'
  | 'departing';

export interface BogdanShuttleSnapshot {
  phase: BogdanShuttlePhase;
  /** 0..1 progress along the part of the way one sees */
  progress: number;
}

export const BOGDAN_HOME = {
  x: -9.8,
  z: 16.5,
  rotY: 0,
} as const;

/** Local offset of a carried car resting on Bogdan's articulated trailer deck */
export const TRAILER_DECK_LOCAL_Z = -6.72;
export const TRAILER_DECK_LOCAL_Y = DECK_Y;

/** Verified obstacle-free route from the hall entrance through the estate gate and a little way along Mikołaja Reja */
export const BOGDAN_TO_TRACK_WAYPOINTS: ReadonlyArray<[number, number]> = [
  [-9.8, 16.5],
  [-9.8, 48.0],
  [-9.8, 86.0],
  [8.0, 99.5],
  [24.0, 99.5],
  [34.0, 104.0],
  [38.4, 118.0],
  [36.0, 150.0],
  [34.4, 172.0],
  [33.2, 215.0],
];

export interface BogdanShuttleRuntime {
  phase: BogdanShuttlePhase;
  bogdanId: string | null;
  playerCarId: string | null;
  /** Live world pose of Bogdan's BMW F11 during autonomous movement */
  bx: number;
  bz: number;
  bRotY: number;
  /** Live world pose of the articulated trailer deck (updated every frame by TrailerRig) */
  trailerDeckX: number;
  trailerDeckZ: number;
  trailerWorldYaw: number;
  /** Saved player car start pose during loading / unloading interpolation */
  loadStartX: number;
  loadStartZ: number;
  loadStartY: number;
  loadStartRotY: number;
  phaseTime: number;
  wpIdx: number;
  dismissedNearTrailer: boolean;
}

export const bogdanRuntime: BogdanShuttleRuntime = {
  phase: 'idle',
  bogdanId: null,
  playerCarId: null,
  bx: BOGDAN_HOME.x,
  bz: BOGDAN_HOME.z,
  bRotY: BOGDAN_HOME.rotY,
  trailerDeckX: BOGDAN_HOME.x,
  trailerDeckZ: BOGDAN_HOME.z - 6.72,
  trailerWorldYaw: BOGDAN_HOME.rotY,
  loadStartX: 0,
  loadStartZ: 0,
  loadStartY: 0,
  loadStartRotY: 0,
  phaseTime: 0,
  wpIdx: 0,
  dismissedNearTrailer: false,
};

let snapshot: BogdanShuttleSnapshot = { phase: 'idle', progress: 0 };
const listeners = new Set<(s: BogdanShuttleSnapshot) => void>();

function emit(): void {
  const copy = { ...snapshot };
  listeners.forEach((fn) => fn(copy));
}

export function getBogdanShuttleSnapshot(): BogdanShuttleSnapshot {
  return snapshot;
}

export function subscribeBogdanShuttle(listener: (s: BogdanShuttleSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isBogdanCarryingPlayer(): boolean {
  const p = bogdanRuntime.phase;
  return p === 'loading' || p === 'driving_to_track' || p === 'departing';
}

export function updateBogdanSnapshot(phase: BogdanShuttlePhase, progress = 0): void {
  const rounded = Math.round(progress * 100) / 100;
  if (snapshot.phase === phase && Math.abs(snapshot.progress - rounded) < 0.02) return;
  snapshot = { phase, progress: rounded };
  emit();
}

/** User clicked "Jedź na Krzywą" (or pressed G) */
export function startBogdanShuttle(): void {
  if (bogdanRuntime.phase !== 'prompt') return;
  bogdanRuntime.phase = 'loading';
  bogdanRuntime.phaseTime = 0;
  bogdanRuntime.wpIdx = 1;
  updateBogdanSnapshot('loading', 0);
}

/** User declined the prompt */
export function dismissBogdanPrompt(): void {
  if (bogdanRuntime.phase !== 'prompt') return;
  bogdanRuntime.dismissedNearTrailer = true;
  bogdanRuntime.phase = 'idle';
  updateBogdanSnapshot('idle', 0);
}

/** Off to the track, from wherever Bogdan has got to: his ride is over, or the user clicked "Pomiń" */
export function skipBogdanDriveToTrack(): void {
  if (bogdanRuntime.phase !== 'driving_to_track') return;
  bogdanRuntime.phase = 'departing';
  bogdanRuntime.phaseTime = 0;
  updateBogdanSnapshot('departing', 1);
}

/** Cancel shuttle cleanly if player exits car or leaves walkthrough */
export function cancelBogdanShuttle(): void {
  bogdanRuntime.phase = 'idle';
  bogdanRuntime.playerCarId = null;
  bogdanRuntime.dismissedNearTrailer = false;
  updateBogdanSnapshot('idle', 0);
}

/** Smoothly advances Bogdan along a waypoint polyline. Returns true when final waypoint is reached. */
export function stepBogdanAlongWaypoints(
  waypoints: ReadonlyArray<[number, number]>,
  speedMps: number,
  dt: number
): boolean {
  const rt = bogdanRuntime;
  if (rt.wpIdx >= waypoints.length) return true;
  const [tx, tz] = waypoints[rt.wpIdx];
  const dx = tx - rt.bx;
  const dz = tz - rt.bz;
  const dist = Math.hypot(dx, dz);

  if (dist < 1.2) {
    rt.wpIdx += 1;
    return rt.wpIdx >= waypoints.length;
  }

  // Slow down smoothly on the final approach
  const isLast = rt.wpIdx === waypoints.length - 1;
  const effSpeed = isLast && dist < 12 ? Math.max(4.5, speedMps * (dist / 12)) : speedMps;
  const step = Math.min(dist, effSpeed * dt);
  rt.bx += (dx / dist) * step;
  rt.bz += (dz / dist) * step;

  const targetYaw = Math.atan2(dx, dz);
  const diff = Math.atan2(Math.sin(targetYaw - rt.bRotY), Math.cos(targetYaw - rt.bRotY));
  rt.bRotY += diff * Math.min(1, dt * 4.5);
  return false;
}
