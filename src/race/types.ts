export interface RacePoint {
  x: number;
  z: number;
}

export interface RaceRoute {
  name: string;
  /** `rally`: one by one against the clock, along a road in the mountains (rally/stages.ts).
   * `pilot`: the same for crews: the driver has no map and no notes, a friend in the passenger seat reads them */
  mode: 'sprint' | 'drag' | 'circuit' | 'rally' | 'pilot';
  points: RacePoint[];
  laps: number;
  /** Rally: time of day it is driven at, set by the host's game. Missing: whatever it is now */
  hour?: number;
}

export interface RaceDriver {
  peerId: string;
  nickname: string;
  carId: string;
  status: 'joined' | 'racing' | 'finished' | 'falseStart' | 'dnf';
  passed: number;
  timeMs: number | null;
  ready: boolean;
  distance: number;
  /** A quarter mile from this car on the grid, parallel to the drawn route. */
  dragFinish?: RacePoint;
  /** Rally: own start, counted from the start of the race. Missing in the lobby */
  startMs?: number;
  /** Rally: added to the time so far, and included in `timeMs` and `splits` */
  penaltyMs?: number;
  /** Rally: times at the split points passed so far */
  splits?: number[];
  /** Pilot: who reads the notes. In the lobby whoever sits there now; later the same person to the end */
  coDriver?: { peerId: string; nickname: string };
}

export interface RaceState {
  id: string;
  phase: 'lobby' | 'countdown' | 'running' | 'finished';
  route: RaceRoute;
  drivers: RaceDriver[];
  /** Local monotonic clock of the recipient, zero in the lobby. */
  startAt: number;
}

export type RaceAction =
  | { type: 'create'; route: RaceRoute }
  | { type: 'join' | 'leave' | 'start' | 'cancel' | 'rematch'; id: string };

export interface RacePlayer {
  peerId: string;
  nickname: string;
  carId: string | null;
  /** Place as a passenger */
  ride?: { carId: string; seat: number } | null;
}
