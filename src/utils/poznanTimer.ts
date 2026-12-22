import { POZNAN_LAP_LENGTH, POZNAN_START_S, projectPoznan, type PoznanProjection } from './poznanTrack';

/**
 * Lap timing for Tor Poznań, separate from Tor Krzywa's trackTimer. The clock starts by itself when the car
 * crosses the start line in the driving direction. Checkpoints every 80 m have to be passed in order and on
 * the asphalt, so neither cutting across the infield nor turning round at the line gives a lap.
 */

export interface PoznanTimerSnapshot {
  phase: 'idle' | 'running' | 'invalid';
  lap: number;
  currentLapMs: number;
  lastLapMs: number | null;
  /** Best of this session */
  bestLapMs: number | null;
  /** Best ever on this device */
  recordMs: number | null;
}

const RECORD_KEY = 'planer_hali_poznan_record_v1';
const GATE = 80;
const GATES = Math.floor((POZNAN_LAP_LENGTH - 60) / GATE);
/** Half asphalt + room for a car hanging over the kerb */
const GATE_HALF_WIDTH = 10;
/** How far past a missed checkpoint one may still come back to it */
const GATE_GRACE = 45;

function loadRecord(): number | null {
  try {
    const v = Number(localStorage.getItem(RECORD_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

let snapshot: PoznanTimerSnapshot = {
  phase: 'idle', lap: 0, currentLapMs: 0, lastLapMs: null, bestLapMs: null, recordMs: loadRecord(),
};
const listeners = new Set<(s: PoznanTimerSnapshot) => void>();
const proj: PoznanProjection = { s: 0, d: 0, i: -1 };
/** Lap distance from the start line on the previous frame, -1 = unknown */
let prevLap = -1;
let prevMs = 0;
let lapStartMs = 0;
let nextGate = 1;
let lastPublishMs = 0;

function publish(p: Partial<PoznanTimerSnapshot>, nowMs: number): void {
  snapshot = { ...snapshot, ...p };
  lastPublishMs = nowMs;
  listeners.forEach((fn) => fn(snapshot));
}

export function getPoznanTimer(): PoznanTimerSnapshot {
  return snapshot;
}

export function subscribePoznanTimer(fn: (s: PoznanTimerSnapshot) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Stop the running lap (getting out, leaving the track); finished times stay */
export function stopPoznanTimer(): void {
  prevLap = -1;
  if (snapshot.phase !== 'idle') publish({ phase: 'idle', lap: 0, currentLapMs: 0 }, 0);
}

/** Every frame while driving at Tor Poznań */
export function stepPoznanTimer(x: number, z: number, nowMs: number): void {
  projectPoznan(x, z, proj);
  const onTrack = Math.abs(proj.d) <= GATE_HALF_WIDTH;
  const lap = proj.i < 0 ? -1 : (proj.s - POZNAN_START_S + POZNAN_LAP_LENGTH) % POZNAN_LAP_LENGTH;
  const before = prevLap;
  const beforeMs = prevMs;
  prevLap = lap;
  prevMs = nowMs;

  // Start / finish line, crossed forwards: exact moment interpolated between the two frames
  if (onTrack && before > POZNAN_LAP_LENGTH - 60 && lap >= 0 && lap < 60) {
    const toLine = POZNAN_LAP_LENGTH - before;
    const crossMs = beforeMs + (nowMs - beforeMs) * (toLine / Math.max(1e-6, toLine + lap));
    const finished = snapshot.phase === 'running' && nextGate > GATES ? crossMs - lapStartMs : null;
    lapStartMs = crossMs;
    nextGate = 1;
    const p: Partial<PoznanTimerSnapshot> = { phase: 'running', lap: snapshot.lap + (finished === null ? 0 : 1), currentLapMs: 0 };
    if (snapshot.lap === 0) p.lap = 1;
    if (finished !== null) {
      p.lastLapMs = finished;
      p.bestLapMs = Math.min(finished, snapshot.bestLapMs ?? Infinity);
      if (snapshot.recordMs === null || finished < snapshot.recordMs) {
        p.recordMs = finished;
        try {
          localStorage.setItem(RECORD_KEY, String(Math.round(finished)));
        } catch {
          // Private mode: the record lives until the page is closed
        }
      }
    }
    publish(p, nowMs);
    return;
  }

  if (snapshot.phase === 'idle') return;
  if (snapshot.phase === 'running' && lap >= 0) {
    // Fast cars may pass one checkpoint per frame at most (80 m), so no loop is needed
    const ahead = lap - nextGate * GATE;
    if (nextGate <= GATES && ahead >= 0) {
      if (onTrack && ahead < GATE_GRACE) nextGate++;
      else if (ahead >= GATE_GRACE) publish({ phase: 'invalid' }, nowMs);
    }
  }
  if (nowMs - lastPublishMs >= 50) publish({ currentLapMs: nowMs - lapStartMs }, nowMs);
}
