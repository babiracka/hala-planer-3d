import { KRZYWA_ORIGIN } from '../city/krzywaSite';
import { COURSES } from '../tandem/courses';
import { avgText, ZONES } from '../speedzone/zones';
import { KART_COURSES, type KartTrackId } from '../utils/kartTimer';
import { KART_SITES } from '../utils/kartTracks';
import { POZNAN_START } from '../utils/poznanTrack';
import { TOR_KRZYWA_ENTRY_CHUTE, TOR_KRZYWA_RONDO } from '../utils/raceTrack';

/**
 * Where a run can be timed. The ids travel in links: never change or reuse one. A new kind of run (a rally stage)
 * needs an entry here and somebody to call `beginRun` / `finishRun` (recorder.ts).
 */
export interface GhostPlace {
  id: string;
  name: string;
  /** Around the start line, to tell a drive from before the road was moved */
  x: number;
  z: number;
  /** How far before the line the challenger is put (m): the ghost crosses it at speed */
  runUp: number;
  /** Fixed place to set off from, instead of where the ghost came from */
  start?: { x: number; z: number; rotY: number };
  /** By how much the place was moved since the first links: older runs move along */
  moved?: { x: number; z: number };
  /** Length, where the average speed says more than the time (m) */
  length?: number;
}

const RONDO = TOR_KRZYWA_RONDO;
const kartStart = (id: KartTrackId) => {
  const { lap, start } = KART_COURSES[id];
  const [x, z] = lap.offset(Math.round(start / lap.step), 0);
  return { x, z };
};

const PLACES = new Map<string, GhostPlace>([
  {
    id: 'krzywa', name: 'Tor Krzywa', x: RONDO.cx, z: RONDO.cz + RONDO.meanR, runUp: 0, moved: KRZYWA_ORIGIN,
    // In the cone lane before the roundabout, where the clock is armed
    start: { x: TOR_KRZYWA_ENTRY_CHUTE.xCenter, z: TOR_KRZYWA_ENTRY_CHUTE.zPaddock - 6, rotY: Math.PI },
  },
  { id: 'poznan', name: 'Tor Poznań', ...POZNAN_START, runUp: 250 },
  { id: 'poznan-kart', name: KART_COURSES['poznan-kart'].name, ...kartStart('poznan-kart'), runUp: 60 },
  ...KART_SITES.map((s): GhostPlace => ({ id: s.id, name: s.name, ...kartStart(s.id), runUp: Math.min(60, s.road.line.length / 4) })),
  ...ZONES.map((zone): GhostPlace => ({
    id: `zone-${zone.id}`, name: `${zone.road} · ${zone.name}`, x: zone.x[0], z: zone.z[0], runUp: 250, length: zone.length,
  })),
  // Runs of the leader in drift in a pair, saved in this browser (tandem/records.ts)
  ...COURSES.map((c): GhostPlace => ({ id: c.id, name: `Drift w parze · ${c.name}`, x: c.slots[0].x, z: c.slots[0].z, runUp: 0, start: c.slots[0], moved: c.id === 'tandem-krzywa' ? KRZYWA_ORIGIN : undefined })),
].map((p) => [p.id, p]));

export const getPlace = (id: string): GhostPlace | undefined => PLACES.get(id);

/** 83450 -> "1:23,45" */
export function timeText(ms: number): string {
  const c = Math.floor(Math.max(0, ms) / 10);
  const s = Math.floor(c / 100);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')},${String(c % 100).padStart(2, '0')}`;
}
export const gapText = (ms: number): string => `${ms < 0 ? '−' : '+'}${(Math.abs(ms) / 1000).toFixed(2).replace('.', ',')} s`;

/** "1:23,45", and the average where it matters */
export function resultText(id: string, ms: number): string {
  const length = getPlace(id)?.length;
  return length ? `${timeText(ms)} (${avgText(Math.round((length / ms) * 36000) / 10)} km/h)` : timeText(ms);
}
