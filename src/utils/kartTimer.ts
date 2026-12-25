import { KartLine, POZNAN_KART, POZNAN_KART_POINTS, type KartProjection } from './kartLine';
import { KART_SITES, kartSiteAt, type KartSiteId } from './kartTracks';
import { isInPoznan, POZNAN_LINE } from './poznanTrack';

/**
 * Lap clock of the kart tracks, like the one of Tor Poznań (poznanTimer.ts): it starts on the line, and checkpoints
 * have to be passed in order and on the track. No sectors.
 */

export type KartTrackId = KartSiteId | 'poznan-kart';

export interface KartTimerSnapshot {
  /** The track we are on, null = none */
  track: KartTrackId | null;
  phase: 'idle' | 'running' | 'invalid';
  lap: number;
  currentLapMs: number;
  lastLapMs: number | null;
  recordMs: number | null;
}

interface KartCourse {
  id: KartTrackId;
  name: string;
  lap: KartLine;
  /** Start line, metres along the lap */
  start: number;
  /** Half the width a checkpoint is counted in */
  reach: number;
  gate: number;
  /** Is a car here on this track, whatever it did before? */
  enters: (x: number, z: number) => boolean;
}

/** The kart lap of Tor Poznań is closed by the car circuit, between the two places where the kart track meets it */
const JOINS = 300;
const LEAVES = 409;
const poznanLap = new KartLine([
  ...POZNAN_KART_POINTS,
  ...Array.from({ length: 27 }, (_, i): [number, number] => [POZNAN_LINE.x[JOINS + 3 + i * 4], POZNAN_LINE.z[JOINS + 3 + i * 4]])
    .filter((_, i) => JOINS + 3 + i * 4 < LEAVES - 2),
], true, 2);

const proj: KartProjection = { s: 0, d: 0, i: -1 };
const along = (line: KartLine, x: number, z: number) => line.project(x, z, proj).s;
/** Middle of the long straight of the kart track at Tor Poznań */
const [sx, sz] = POZNAN_KART.line.offset(Math.round(along(POZNAN_KART.line, POZNAN_KART_POINTS[70][0], POZNAN_KART_POINTS[70][1]) / POZNAN_KART.line.step) + 18, 0);

export const KART_COURSES: Readonly<Record<KartTrackId, KartCourse>> = {
  ...Object.fromEntries(KART_SITES.map((s) => [s.id, { id: s.id, name: s.name, lap: s.road.line, start: s.start, reach: s.road.half + 1, gate: 12, enters: s.isAt }])) as Record<KartSiteId, KartCourse>,
  'poznan-kart': {
    id: 'poznan-kart', name: 'Tor Poznań, karting', lap: poznanLap, start: along(poznanLap, sx, sz), reach: 10, gate: 40,
    enters: (x, z) => Math.abs(POZNAN_KART.line.project(x, z, proj).d) < POZNAN_KART.half + 3 && proj.s > 25 && proj.s < POZNAN_KART.line.length - 25,
  },
};

const recordKey = (id: KartTrackId) => `planer_hali_kart_${id}_v1`;
function loadRecord(id: KartTrackId): number | null {
  try {
    const v = Number(localStorage.getItem(recordKey(id)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

const OFF: KartTimerSnapshot = { track: null, phase: 'idle', lap: 0, currentLapMs: 0, lastLapMs: null, recordMs: null };
let snapshot = OFF;
const records = new Map<KartTrackId, number | null>();
const listeners = new Set<() => void>();
let prevLap = -1;
let prevMs = 0;
let lapStartMs = 0;
let nextGate = 1;
let lastPublishMs = 0;

function publish(p: Partial<KartTimerSnapshot>, nowMs: number): void {
  snapshot = { ...snapshot, ...p };
  lastPublishMs = nowMs;
  listeners.forEach((fn) => fn());
}

export const getKartTimer = (): KartTimerSnapshot => snapshot;

export function subscribeKartTimer(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function stopKartTimer(): void {
  prevLap = -1;
  if (snapshot !== OFF) {
    snapshot = OFF;
    listeners.forEach((fn) => fn());
  }
}

/** Every frame while driving. True while the car is on a kart track */
export function stepKartTimer(x: number, z: number, nowMs: number): boolean {
  const here: KartTrackId | undefined = isInPoznan(x, z) ? 'poznan-kart' : kartSiteAt(x, z)?.id;
  if (!here) {
    stopKartTimer();
    return false;
  }
  const { lap: line, start, reach, gate, enters } = KART_COURSES[here];
  if (snapshot.track !== here) {
    if (!enters(x, z)) {
      stopKartTimer();
      return false;
    }
    if (!records.has(here)) records.set(here, loadRecord(here));
    prevLap = -1;
    publish({ ...OFF, track: here, recordMs: records.get(here) ?? null }, nowMs);
  }
  const { s, d } = line.project(x, z, proj);
  // Gone: off the plaza, or on along the car circuit
  if (Math.abs(d) > 20 && !enters(x, z)) {
    stopKartTimer();
    return false;
  }
  const length = line.length;
  const gates = Math.floor((length - gate / 2) / gate);
  const onTrack = Math.abs(d) <= reach;
  // Off the track the nearest lane can be any: keep the last place
  if (!onTrack) {
    if (snapshot.phase === 'running' && nowMs - lastPublishMs >= 50) publish({ currentLapMs: nowMs - lapStartMs }, nowMs);
    return true;
  }
  const lap = (s - start + length) % length;
  const before = prevLap;
  const beforeMs = prevMs;
  prevLap = lap;
  prevMs = nowMs;

  // Over the line forwards: the moment is interpolated between the two frames
  if (before > length - gate && lap < gate) {
    const toLine = length - before;
    const crossMs = beforeMs + (nowMs - beforeMs) * (toLine / Math.max(1e-6, toLine + lap));
    const finished = snapshot.phase === 'running' && nextGate > gates ? crossMs - lapStartMs : null;
    lapStartMs = crossMs;
    nextGate = 1;
    const p: Partial<KartTimerSnapshot> = { phase: 'running', lap: Math.max(1, snapshot.lap + (finished === null ? 0 : 1)), currentLapMs: 0 };
    if (finished !== null) {
      p.lastLapMs = finished;
      if (snapshot.recordMs === null || finished < snapshot.recordMs) {
        p.recordMs = finished;
        records.set(here, finished);
        try {
          localStorage.setItem(recordKey(here), String(Math.round(finished)));
        } catch {
          // Private mode: the record lives until the page is closed
        }
      }
    }
    publish(p, nowMs);
    return true;
  }
  if (snapshot.phase === 'running') {
    const ahead = lap - nextGate * gate;
    if (nextGate <= gates && ahead >= 0) {
      if (ahead < gate) nextGate++;
      else publish({ phase: 'invalid' }, nowMs);
    }
  }
  if (nowMs - lastPublishMs >= 50 && snapshot.phase !== 'idle') publish({ currentLapMs: nowMs - lapStartMs }, nowMs);
  return true;
}
