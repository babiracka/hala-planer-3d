export interface RacePoint {
  x: number;
  z: number;
}

export interface RaceRoute {
  name: string;
  mode: 'sprint' | 'drag' | 'circuit';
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
