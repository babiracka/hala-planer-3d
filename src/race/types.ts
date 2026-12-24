export interface RacePoint {
  x: number;
  z: number;
}

export interface RaceRoute {
  name: string;
  /** `rally`: one by one against the clock, along a road in the mountains (rally/stages.ts) */
  mode: 'sprint' | 'drag' | 'circuit' | 'rally';
  points: RacePoint[];
  laps: number;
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
}
