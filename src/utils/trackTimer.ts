import { LapSplits, type SectorTimes, type SplitsView } from './lapSplits';
import {
  KRZYWA_LAP_LENGTH,
  projectKrzywaLap,
  type KrzywaProjection,
  TOR_KRZYWA_ENTRY_CHUTE,
  TOR_KRZYWA_FINISH_LINE,
  TOR_KRZYWA_RONDO,
} from './raceTrack';
import { KRZYWA_ORIGIN } from '../city/krzywaSite';

export type TrackTimerPhase = 'idle' | 'prompt' | 'armed' | 'running';

export interface TrackTimerSnapshot {
  phase: TrackTimerPhase;
  lap: number;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  /** True once the car has reached the far section of the track on this lap */
  farSectorReached: boolean;
  /** Sectors of the lap behind `bestLapMs`; null when it missed a sector line */
  bestLapSectors: SectorTimes | null;
  /** Best since the page was opened: unlike `bestLapMs` it survives getting out of the car */
  recordMs: number | null;
  splits: SplitsView;
  deltaMs: number | null;
}

/**
 * Sector lines, metres from the finish line: on the straight before the far part (z ≈ -110 from the origin) and on the way back
 * (z ≈ -207). No shortcut that still gives a valid lap goes around either of them.
 */
const SECTOR_LINES = [405, 1025] as const;
const splits = new LapSplits('krzywa', KRZYWA_LAP_LENGTH, SECTOR_LINES);
const proj: KrzywaProjection = { s: NaN, d: Infinity };

const INITIAL_SNAPSHOT: TrackTimerSnapshot = {
  phase: 'idle',
  lap: 0,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  farSectorReached: false,
  bestLapSectors: null,
  recordMs: null,
  splits: splits.view,
  deltaMs: null,
};

let snapshot: TrackTimerSnapshot = { ...INITIAL_SNAPSHOT };
let lapStartMs = 0;
let dismissedWhileInChute = false;
let lastUiPublishMs = 0;
const listeners = new Set<(s: TrackTimerSnapshot) => void>();

function emit(): void {
  const copy = { ...snapshot };
  listeners.forEach((fn) => fn(copy));
}

export function getTrackTimerSnapshot(): TrackTimerSnapshot {
  return snapshot;
}

export function subscribeTrackTimer(listener: (s: TrackTimerSnapshot) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function formatLapTime(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const minutes = Math.floor(clamped / 60000);
  const seconds = Math.floor((clamped % 60000) / 1000);
  const centis = Math.floor((clamped % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function isInEntryChute(x: number, z: number): boolean {
  const c = TOR_KRZYWA_ENTRY_CHUTE;
  return (
    Math.abs(x - c.xCenter) <= c.halfWidth + 0.9 &&
    z >= c.zNearRondo - 1.2 &&
    z <= c.zPaddock + 1.2
  );
}

export function isOnRondo(x: number, z: number): boolean {
  const r = Math.hypot(x - TOR_KRZYWA_RONDO.cx, z - TOR_KRZYWA_RONDO.cz);
  return r >= TOR_KRZYWA_RONDO.innerR - 2.0 && r <= TOR_KRZYWA_RONDO.outerR + 2.0;
}

/** 2D segment intersection test with small radial extension on the finish line */
function crossedFinishLine(px: number, pz: number, x: number, z: number): boolean {
  const fl = TOR_KRZYWA_FINISH_LINE;
  const dx = fl.x2 - fl.x1;
  const dz = fl.z2 - fl.z1;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  // Extend finish line 2.5 m past inner kerb and outer edge so kerb cuts still count
  const ax = fl.x1 - ux * 2.5;
  const az = fl.z1 - uz * 2.5;
  const bx = fl.x2 + ux * 2.5;
  const bz = fl.z2 + uz * 2.5;

  const rX = x - px;
  const rZ = z - pz;
  const sX = bx - ax;
  const sZ = bz - az;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-6) return false;
  const qpx = ax - px;
  const qpz = az - pz;
  const t = (qpx * sZ - qpz * sX) / denom;
  const u = (qpx * rZ - qpz * rX) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

/** Player clicked "Tak" (or pressed Enter) on the entry-chute timing prompt */
export function acceptTrackTimer(): void {
  if (snapshot.phase !== 'prompt') return;
  snapshot = {
    ...snapshot,
    phase: 'armed',
    lap: 0,
    currentLapMs: 0,
    lastLapMs: snapshot.lastLapMs,
    bestLapMs: snapshot.bestLapMs,
    farSectorReached: false,
  };
  emit();
}

/** Player clicked "Nie" (or pressed N) on the entry-chute prompt */
export function dismissTrackTimerPrompt(): void {
  if (snapshot.phase !== 'prompt') return;
  dismissedWhileInChute = true;
  snapshot = { ...snapshot, phase: 'idle' };
  emit();
}

/** Stop & reset lap timing completely (e.g. exiting car or clicking Stop) */
export function resetTrackTimer(): void {
  dismissedWhileInChute = false;
  lapStartMs = 0;
  lastUiPublishMs = 0;
  splits.stop();
  if (
    snapshot.phase === 'idle' &&
    snapshot.lap === 0 &&
    snapshot.lastLapMs === null &&
    snapshot.bestLapMs === null
  ) {
    return;
  }
  snapshot = { ...INITIAL_SNAPSHOT, recordMs: splits.recordMs };
  emit();
}

/**
 * Called at 60 FPS from WalkthroughController while driving a car.
 * Handles entry-chute prompt, rondo start trigger, far-sector checkpoint, and finish-line lap split.
 */
export function stepTrackTimer(
  prevX: number,
  prevZ: number,
  x: number,
  z: number,
  nowMs: number
): void {
  const inChute = isInEntryChute(x, z);
  if (!inChute) {
    dismissedWhileInChute = false;
  }

  if (snapshot.phase === 'idle') {
    if (inChute && !dismissedWhileInChute) {
      snapshot = { ...snapshot, phase: 'prompt' };
      emit();
    }
    return;
  }

  if (snapshot.phase === 'prompt') {
    // If player drives far away from the paddock/chute without answering, auto-dismiss
    if (!inChute && Math.hypot(x - TOR_KRZYWA_ENTRY_CHUTE.xCenter, z - TOR_KRZYWA_ENTRY_CHUTE.zPaddock) > 22) {
      snapshot = { ...snapshot, phase: 'idle' };
      emit();
    }
    return;
  }

  if (snapshot.phase === 'armed') {
    // Start counting as soon as the car enters the roundabout!
    if (isOnRondo(x, z)) {
      lapStartMs = nowMs;
      lastUiPublishMs = nowMs;
      splits.start();
      snapshot = {
        ...snapshot,
        phase: 'running',
        lap: 1,
        currentLapMs: 0,
        farSectorReached: false,
      };
      emit();
    }
    return;
  }

  // phase === 'running'
  const elapsedMs = Math.max(0, nowMs - lapStartMs);

  // Far-sector checkpoint: must drive down the circuit (past the first long straight) before a lap can finish
  if (!snapshot.farSectorReached && z < KRZYWA_ORIGIN.z - 90) {
    snapshot = { ...snapshot, farSectorReached: true, currentLapMs: elapsedMs };
    emit();
  }

  // Check crossing the red Start/Finish line on the roundabout
  if (snapshot.farSectorReached && elapsedMs > 12000 && crossedFinishLine(prevX, prevZ, x, z)) {
    const finishedMs = elapsedMs;
    const isBest = snapshot.bestLapMs === null || finishedMs < snapshot.bestLapMs;
    const sectors = splits.finish(finishedMs);
    splits.start();
    lapStartMs = nowMs;
    lastUiPublishMs = nowMs;
    snapshot = {
      phase: 'running',
      lap: snapshot.lap + 1,
      currentLapMs: 0,
      lastLapMs: finishedMs,
      bestLapMs: isBest ? finishedMs : snapshot.bestLapMs,
      farSectorReached: false,
      bestLapSectors: isBest ? sectors : snapshot.bestLapSectors,
      recordMs: splits.recordMs,
      splits: splits.view,
      deltaMs: null,
    };
    emit();
    return;
  }

  projectKrzywaLap(x, z, proj);
  splits.step(proj.s, proj.d, elapsedMs);

  // Throttled UI tick (~20 Hz) for smooth live stopwatch without React thrashing
  if (nowMs - lastUiPublishMs >= 50) {
    lastUiPublishMs = nowMs;
    snapshot = { ...snapshot, currentLapMs: elapsedMs, splits: splits.view, deltaMs: splits.deltaMs };
    emit();
  }
}
